import { equal } from '@wry/equality';
import { makeObservable, observable, action, autorun } from 'mobx';
import {
    addDisposer,
    clone,
    getEnv,
    getIdentifier,
    getRoot,
    getSnapshot,
    getType,
    Instance,
    IPatchRecorder,
    isReferenceType,
    isStateTreeNode,
    protect,
    recordPatches,
    unprotect,
} from 'mobx-state-tree';
import { MutationReturnType, MutationScope } from './create';
import { merge } from './merge';
import { QueryClient, EndpointType } from './QueryClient';

export const EmptyRequest = Symbol('EmptyRequest');
export const EmptyPagination = Symbol('EmptyPagination');

type QueryHookOptions = {
    request?: any;
    staleTime?: number;
    pagination?: any;
    enabled?: boolean;
    isMounted?: any;
    isRequestEqual?: boolean;
    isReenabled?: boolean;
    refetchOnMount?: 'always' | 'never' | 'if-stale';
    refetchOnChanged?: 'all' | 'request' | 'pagination' | 'none';
};

type NotifyOptions = {
    onMutate?: boolean;
};

export type CacheOptions = {
    cacheTime?: number;
    cacheKey?: string;
};

export type OptimisticRevertMode = 'revert-all' | 'revert-on-error' | 'revert-none';

type OnResponseOptions = {
    shouldUpdate?: boolean;
    updateRecorder?: IPatchRecorder;
    revert?: OptimisticRevertMode;
    abortController?: AbortController;
    isQueryMore?: boolean;
    request?: any;
    pagination?: any;
    requestVersion?: number;
} & CacheOptions;

export class DisposedError extends Error {}

type QueryIdentity = {
    request: any;
    pagination: any;
    meta: any;
    endpoint: any;
};

export type QueryResponse = {
    status: 'pending' | 'success' | 'error';
    promise: Promise<any>;
    identity: QueryIdentity;
    needsMetadata?: boolean;
    data?: any;
    result?: any;
    cachedAt?: number;
};

export class QueryObserver {
    query: any;
    readonly handler: MstQueryHandler;
    options: any = {};
    isQuery: boolean;
    isMounted = false;
    isFetchedAfterMount = false;
    private pollingDisposer?: () => void;
    private refetchTimer?: ReturnType<typeof setInterval>;
    private refetchInterval?: number;

    constructor(query: any, isQuery: boolean) {
        this.query = query;
        // Cleanup may run after the query's owner has destroyed the MST node.
        this.handler = query.__MstQueryHandler;
        this.isQuery = isQuery;

        makeObservable(this, {
            isFetchedAfterMount: observable,
        });
    }

    get queryStore() {
        return this.handler.queryClient.queryStore;
    }

    subscribe() {
        if (this.query) {
            this.handler.addQueryObserver(this);
        }
    }

    unsubscribe() {
        this.pollingDisposer?.();
        this.pollingDisposer = undefined;
        this.clearRefetchInterval();
        if (this.query) {
            this.handler.removeQueryObserver(this);
        }
    }

    // React can unmount effects and later remount them with the same observer instance,
    // e.g. when <Activity> hides and shows a tree. Resetting isMounted makes the next
    // setOptions apply the mount rules (staleTime, refetchOnMount) again.
    unmount() {
        this.unsubscribe();
        this.isMounted = false;
    }

    setOptions(options: any, requestChanged?: boolean) {
        this.subscribe();

        if (this.isQuery) {
            // Fresh hydrated queries may skip fetching, but imperative refetches still need hook metadata.
            this.handler.registerMetadata(options);
            options.isMounted = this.isMounted;

            if (!this.options.enabled && options.enabled) {
                options.isReenabled = true;
            }

            options.isRequestEqual = !(
                requestChanged ?? shouldRefetchRequest(this.query.variables, options)
            );

            const cacheEntry = options.cacheKey
                ? this.queryStore.getQueryData(this.handler.type, options.cacheKey)
                : undefined;

            // Initial data seeds an empty query; remounting must not overwrite cached results.
            if (options.initialData && !options.isMounted && !this.handler.cachedAt && !cacheEntry) {
                this.handler.hydrate(options.initialData, options);

                const isStale = isDataStale(options.initialDataUpdatedAt, options.staleTime);
                if (isStale) {
                    this.handler.queryWhenChanged(options);
                }
            } else if (options.cacheKey) {
                // Apply cached data when entering the cache key, not on every render.
                // Reapplying it after a failed refetch would erase the new error.
                if (cacheEntry && (!this.isMounted || this.options.cacheKey !== options.cacheKey)) {
                    this.handler.hydrate(cacheEntry.data, options);
                }                
                
                const isStale = !cacheEntry || isDataStale(cacheEntry.cachedAt, options.staleTime);
                if (isStale || this.handler.notInitialized) {
                    if (cacheEntry) {
                        this.handler.queryWhenChanged(options);
                    } else {
                        this.queryWithPlaceholder(options, false);
                    }
                }                
            } else {
                this.queryWithPlaceholder(options, true);
            }
        }

        if (!this.isMounted) {
            this.isMounted = true;
        }

        this.options = options;
        this.updatePolling();
    }

    private clearRefetchInterval() {
        clearInterval(this.refetchTimer);
        this.refetchTimer = undefined;
        this.refetchInterval = undefined;
    }

    private updatePolling() {
        this.pollingDisposer?.();
        this.pollingDisposer = undefined;

        if (
            !this.isQuery ||
            this.query.isInfinite ||
            this.handler.isDisposed ||
            !this.options.enabled ||
            this.options.refetchInterval == null ||
            this.options.refetchInterval === false
        ) {
            this.clearRefetchInterval();
            return;
        }

        this.pollingDisposer = autorun(() => {
            const interval =
                typeof this.options.refetchInterval === 'function'
                    ? this.options.refetchInterval(this.query)
                    : this.options.refetchInterval;

            if (
                this.handler.isLoading ||
                typeof interval !== 'number' ||
                !Number.isFinite(interval) ||
                interval <= 0
            ) {
                this.clearRefetchInterval();
                return;
            }

            if (interval === this.refetchInterval) {
                return;
            }

            this.clearRefetchInterval();
            this.refetchInterval = interval;
            this.refetchTimer = setInterval(() => {
                if (this.handler.isDisposed) {
                    this.unsubscribe();
                    return;
                }
                if (
                    this.handler.isLoading ||
                    (!this.options.refetchIntervalInBackground &&
                        typeof document !== 'undefined' &&
                        document.visibilityState === 'hidden')
                ) {
                    return;
                }

                this.query.refetch({ meta: this.options.meta });
            }, interval);
        });
    }

    private queryWithPlaceholder(options: any, clearOnRequestChange: boolean) {
        if (options.placeholderData === undefined) {
            if (clearOnRequestChange && !options.isRequestEqual) {
                this.query.setData(null);
            }
            this.handler.queryWhenChanged(options);
            return;
        }

        const previousData = this.query.data;
        this.handler.queryWhenChanged(options);

        if (
            options.enabled &&
            this.query.isLoading &&
            (!options.isRequestEqual || this.query.data == null)
        ) {
            const data =
                typeof options.placeholderData === 'function'
                    ? options.placeholderData(previousData)
                    : options.placeholderData;
            // Use normal model conversion, without caching this as a fetched response.
            if (data !== previousData) {
                this.query.setData(data ?? null);
            }
        } else if (clearOnRequestChange && !options.isRequestEqual) {
            this.query.setData(null);
        }
    }
}

export function shouldRefetchRequest(variables: any, options: any): boolean {
    if (!options.enabled) return false;
    if (typeof options.refetchOnChanged === 'function' && variables.request) {
        const previous = variables.pagination
            ? { prevRequest: variables.request, prevPagination: variables.pagination }
            : { prevRequest: variables.request };
        return !!options.refetchOnChanged(previous);
    }
    return (
        (options.refetchOnChanged === 'all' || options.refetchOnChanged === 'request') &&
        !isVariableEqual(variables.request, options.request)
    );
}

function subscribe(target: any, options: any) {
    const observer = new QueryObserver(target, false);
    observer.setOptions(options);
    observer.subscribe();
    addDisposer(target, () => {
        observer.unsubscribe();
    });
}

export function onMutate<T extends Instance<MutationReturnType>>(
    target: T,
    callback: (data: T['data'], self: T) => void,
) {
    subscribe(target, {
        onMutate: (data: any, self: any) => {
            const root = getRoot(self);
            unprotect(root);
            callback(data, self);
            protect(root);
        },
    });
}

export class MstQueryHandler {
    isLoading = false;
    // An imperative request change can leave the previous request's data on the model.
    dataMatchesRequest = true;
    // isFetchingMore counts all pending pages; isPageRun describes only the latest run.
    isPageRun = false;
    isRefetching = false;
    isFetchingMore = false;
    pendingQueryMoreCount = 0;
    isFetched = false;
    error: any = null;
    queryObservers = [] as any[];

    options: {
        endpoint: EndpointType;
        getRefetchPagination?: (options: { data: any }) => any;
        onQueryMore?: (options: any) => void;
        meta?: { [key: string]: any };
        scope?: MutationScope;
    };

    previousVariables: any;
    model: any;
    type: any;
    queryClient!: QueryClient<any>;

    abortController?: AbortController;
    requestVersion = 0;
    private pendingPages = new Set<
        QueryIdentity & {
            requestVersion: number;
            signal: AbortSignal;
            promise: Promise<any>;
        }
    >();
    private variablesInitialized = false;

    cachedAt?: Date;
    markedAsStale = false;

    // Settles after the latest query run has applied its result
    promise?: Promise<void>;
    response?: QueryResponse;
    dehydrateEnabled = false;
    private runIdentity?: QueryIdentity;

    isDisposed = false;

    constructor(model: any, options?: any) {
        this.model = model;
        this.type = getType(model) as any;

        this.options = options ?? {};
        this.queryClient = getEnv(this.model).queryClient;

        this.model.$treenode.registerHook('afterCreate', () => this.onAfterCreate());
        this.model.$treenode.registerHook('beforeDestroy', () => this.onBeforeDestroy());

        makeObservable(this, {
            isLoading: observable,
            requestVersion: observable,
            dataMatchesRequest: observable,
            isPageRun: observable,
            isRefetching: observable,
            isFetchingMore: observable,
            isFetched: observable,
            error: observable,
            hydrate: action,
            setData: action,
            setError: action,
            run: action,
            query: action,
            fetch: action,
            adopt: action,
            mutate: action,
            queryMore: action,
            refetch: action,
            abort: action,
            onAfterCreate: action,
            onBeforeDestroy: action,
        });
    }

    get notInitialized() {
        // Disabled hydration seeds data before request variables are ready.
        // A cached result alone must not prevent that query from initializing on enable.
        return !this.isFetched && !this.isLoading && (!this.cachedAt || !this.variablesInitialized);
    }

    run = (options: any = {}, fetch?: (options: any) => Promise<any>) => {
        const endpoint =
            fetch ?? this.options.endpoint ?? this.queryClient.config.queryOptions?.endpoint;

        if (!endpoint) {
            throw new Error('No query endpoint or global endpoint configured');
        }

        // A query only replaces an in-flight request with identical variables, mutations always run
        const isVariablesEqual =
            isVariableEqual(this.model.variables.request, options.request) &&
            isVariableEqual(this.model.variables.pagination, options.pagination);

        this.setVariables({ request: options.request, pagination: options.pagination });
        // Streamed hydration adopts a response without supplying client-only metadata.
        if (options.meta !== undefined) {
            this.options.meta = options.meta;
        }

        if (this.isLoading && this.abortController && !this.model.isMutation && isVariablesEqual) {
            this.abortController.abort();
        }

        const abortController = new AbortController();
        this.abortController = abortController;

        this.isLoading = true;
        this.error = null;

        const opts = {
            ...options,
            request: this.model.variables.request,
            pagination: this.model.variables.pagination,
            meta: this.options.meta ?? {},
            signal: this.abortController.signal,
            setData: this.model.setData,
            query: this.model,
        };
        this.runIdentity = this.getIdentity();

        // Synchronous endpoint failures follow the same state/error path as rejections.
        let response: Promise<any>;
        try {
            response = Promise.resolve(endpoint(opts));
        } catch (error) {
            response = Promise.reject(error);
        }
        return response.then((result: any) => {
            if (abortController?.signal.aborted || this.isDisposed) {
                throw new DisposedError();
            }
            return result;
        });
    };

    async queryWhenChanged(options: QueryHookOptions) {
        if (this.isDisposed) {
            return;
        }

        if (!options.enabled) {
            return;
        }

        const notInitialized = this.notInitialized;
        if (!options.isMounted) {
            if (notInitialized) {
                return this.model.query(options);
            }

            // A new observer can mount for an existing query with a different request. The
            // request change takes precedence over refetchOnMount and staleTime; otherwise fresh
            // data prevents the new request from starting and is subsequently cleared.
            if (!options.isRequestEqual) {
                return this.model.query(options);
            }

            // A fetch for this request is already in flight, e.g. when StrictMode or <Activity>
            // remounts right after the first mount started it. Restarting it would only abort it.
            if (this.isLoading && !this.isFetchingMore) {
                return;
            }

            if (options.refetchOnMount === 'never') {
                return;
            }

            if (options.refetchOnMount === 'always') {
                return this.model.refetch(options);
            }

            if (!this.isStale(options)) {
                return;
            }

            return this.model.refetch(options);
        }

        if (!options.isRequestEqual) {
            return this.model.query(options);
        }

        if (notInitialized && options.isReenabled) {
            return this.model.query(options);
        }

        const refetchPaginationOnChanged =
            options.refetchOnChanged === 'all' || options.refetchOnChanged === 'pagination';
        if (
            refetchPaginationOnChanged &&
            options.pagination !== EmptyPagination &&
            this.isFetched
        ) {
            const isPaginationEqual = equal(options.pagination, this.model.variables.pagination);
            if (!isPaginationEqual) {
                return this.model.queryMore(options);
            }
        }
    }

    query = (options: any = {}): Promise<() => any> => {
        return this.handleResponse(this.run(options), options);
    };

    private getIdentity(): QueryIdentity {
        return {
            request: snapshotIdentity(this.model.variables.request),
            pagination: snapshotIdentity(this.model.variables.pagination),
            meta: snapshotIdentity(this.options.meta ?? {}),
            endpoint: this.options.endpoint ?? this.queryClient.config.queryOptions?.endpoint,
        };
    }

    private matchesVariablesAndEndpoint(options: any) {
        const identity = this.response?.identity;
        return (
            !!identity &&
            isVariableEqual(this.model.variables.request, options.request) &&
            isVariableEqual(this.model.variables.pagination, options.pagination) &&
            equal(identity.request, snapshotIdentity(this.model.variables.request)) &&
            equal(identity.pagination, snapshotIdentity(this.model.variables.pagination)) &&
            identity.endpoint ===
                (this.options.endpoint ?? this.queryClient.config.queryOptions?.endpoint)
        );
    }

    registerMetadata(options: any) {
        if (options.meta === undefined) return;

        // SSR matches a query by path/type and variables, but deliberately omits metadata.
        // Its first matching client use supplies that missing identity exactly once.
        if (this.response?.needsMetadata && this.matchesVariablesAndEndpoint(options)) {
            this.response.identity.meta = snapshotIdentity(options.meta);
            this.response.needsMetadata = false;
        }
        this.options.meta = options.meta;
    }

    private matchesResponse(options: any) {
        return (
            this.matchesVariablesAndEndpoint(options) &&
            equal(
                this.response!.identity.meta,
                snapshotIdentity(options.meta ?? this.options.meta ?? {}),
            )
        );
    }

    fetch = async (options: any = {}) => {
        if (this.isDisposed) {
            throw new DisposedError();
        }
        this.registerMetadata(options);
        this.dehydrateEnabled = true;
        if (this.matchesResponse(options) && !this.abortController?.signal.aborted) {
            const response = this.response!;
            if (response.status === 'pending') {
                await response.promise;
                return response.data;
            }
            if (response.status === 'success' && !this.isStale(options)) {
                return this.model.data;
            }
        }

        const applied = this.applyResponse(this.handleResponse(this.run(options), options));
        const response = this.response!;
        await applied;
        await response.promise;
        return response.data;
    };

    // Treats an externally started request, such as a streamed server response, as a query run
    adopt = (promise: PromiseLike<any>, options: any = {}) => {
        // React's deserialized promises are thenables whose then() doesn't return a promise
        const response = Promise.resolve(promise);
        const handled = this.handleResponse(this.run(options, () => response), options);
        this.response!.needsMetadata = this.options.meta === undefined;
        // Errors are exposed through query state and the tracked response promise.
        return this.applyResponse(handled).catch(() => {});
    };

    private applyResponse(response: Promise<() => any>) {
        return response.then((next) =>
            this.isDisposed ? next() : this.model.__MstQueryHandlerAction(next),
        );
    }

    // `run` must be called before this, since it assigns the abort controller of the current run
    handleResponse(promise: Promise<any>, options: OnResponseOptions = {}) {
        this.isPageRun = !!options.isQueryMore;
        const abortController = this.abortController;
        const requestVersion = this.requestVersion;
        let settle: (() => void) | undefined;
        let response: QueryResponse | undefined;
        let resolveResponse: ((result: any) => void) | undefined;
        let rejectResponse: ((error: any) => void) | undefined;
        if (!this.model.isMutation && !options.isQueryMore) {
            this.promise = new Promise<void>((resolve) => (settle = resolve));
            response = {
                status: 'pending',
                identity: this.runIdentity!,
                promise: new Promise((resolve, reject) => {
                    resolveResponse = resolve;
                    rejectResponse = reject;
                }),
            };
            // Hooks use the error state; imperative callers and hydration use this promise.
            response.promise.catch(() => {});
            this.response = response;
        } else if (options.isQueryMore) {
            // A page changes the aggregate result; it is not a reusable full-query response.
            this.response = undefined;
        }
        const settleAfter = (next: () => any, failed: boolean, value: any) => () => {
            try {
                const result = next();
                if (response) {
                    if (failed || abortController?.signal.aborted || this.isDisposed) {
                        response.status = 'error';
                        rejectResponse!(failed ? value : new DisposedError());
                    } else {
                        response.status = 'success';
                        response.result = value;
                        response.data = result.data;
                        response.cachedAt = this.cachedAt?.getTime() ?? Date.now();
                        resolveResponse!(value);
                    }
                }
                return result;
            } catch (error) {
                if (response) {
                    response.status = 'error';
                    rejectResponse!(error);
                    this.onError(error, { ...options, abortController, requestVersion })();
                }
                throw error;
            } finally {
                settle?.();
            }
        };
        return promise.then(
            (result) =>
                settleAfter(
                    this.onSuccess(result, { ...options, abortController, requestVersion }),
                    false,
                    result,
                ),
            (err) =>
                settleAfter(
                    this.onError(err, { ...options, abortController, requestVersion }),
                    true,
                    err,
                ),
        );
    }

    isSuperseded(abortController?: AbortController) {
        return (
            !this.model.isMutation && !!abortController && this.abortController !== abortController
        );
    }

    mutate = (options: any = {}): Promise<() => any> => {
        const { optimisticUpdate, scope, revert = 'revert-all' } = options;
        let updateRecorder: IPatchRecorder;
        let result: any;
        if (optimisticUpdate) {
            updateRecorder = recordPatches(getRoot(this.model));
            result = optimisticUpdate();
            updateRecorder.stop();
        }
        if (result) {
            const data = this.prepareData(result);
            this.notify({ onMutate: true }, data, this.model);
        }

        const executeMutation = () => {
            return this.handleResponse(this.run(options), { updateRecorder, revert });
        };

        // Scope precedence: mutate options > handler options (from useMutation or createMutation)
        const effectiveScope = scope ?? this.options.scope;

        if (effectiveScope?.id) {
            const scopeId = effectiveScope.id;
            const mutationScopes = this.queryClient.getMutationScopes();
            
            const previousMutation = mutationScopes.get(scopeId) ?? Promise.resolve();
            
            const currentMutation = previousMutation.then(
                () => executeMutation(),
                () => executeMutation() // Execute even if previous mutation failed
            );
            
            mutationScopes.set(scopeId, currentMutation);
            
            currentMutation.finally(() => {
                // Only delete if this is still the current mutation for this scope
                if (mutationScopes.get(scopeId) === currentMutation) {
                    mutationScopes.delete(scopeId);
                }
            });
            
            return currentMutation;
        }

        return executeMutation();
    };

    queryMore = async (options: any = {}) => {
        const request = options.request ?? this.model.variables.request;
        const pagination = options.pagination ?? this.model.variables.pagination;
        const meta = options.meta ?? this.options.meta;
        const endpoint = this.options.endpoint ?? this.queryClient.config.queryOptions?.endpoint;

        for (const page of this.pendingPages) {
            if (
                page.requestVersion === this.requestVersion &&
                !page.signal.aborted &&
                page.endpoint === endpoint &&
                equal(page.meta, meta ?? {}) &&
                isVariableEqual(page.request, request) &&
                isVariableEqual(page.pagination, pagination)
            ) {
                return page.promise;
            }
        }

        this.pendingQueryMoreCount += 1;
        this.isFetchingMore = true;
        try {
            const response = this.run({ ...options, request, pagination, meta });
            // MST reconciles variables in place. Keep this page's defaults and offset
            // stable even when another page starts before this response is merged.
            const variables = clone(this.model.variables);
            const handled = this.handleResponse(response, {
                shouldUpdate: false,
                isQueryMore: true,
                request: variables.request,
                pagination: variables.pagination,
            });
            // Share the applied result, not the callback that performs the merge.
            const page = {
                requestVersion: this.requestVersion,
                request: variables.request,
                pagination: variables.pagination,
                meta: this.runIdentity!.meta,
                endpoint,
                signal: this.abortController!.signal,
                promise: this.applyResponse(handled),
            };
            this.pendingPages.add(page);
            const release = () => this.pendingPages.delete(page);
            page.promise.then(release, release);
            return page.promise;
        } catch (error) {
            this.finishQueryMore();
            throw error;
        }
    };

    refetch = (options: any = {}): Promise<() => any> => {
        if (
            this.options.getRefetchPagination &&
            (options.pagination === undefined || options.pagination === EmptyPagination)
        ) {
            const sameRequest = isVariableEqual(this.model.variables.request, options.request);
            options = {
                ...options,
                pagination: this.options.getRefetchPagination({
                    data: sameRequest ? this.model.data : null,
                }),
            };
        }
        this.isRefetching = true;

        options.request = options.request ?? this.model.variables.request;
        options.pagination = options.pagination ?? this.model.variables.pagination;
        options.meta = options.meta ?? this.options.meta;

        try {
            return this.handleResponse(this.run(options));
        } catch (error) {
            this.isRefetching = false;
            throw error;
        }
    };

    invalidate() {
        this.markedAsStale = true;

        if (this.queryObservers.length > 0) {
            this.model.refetch();
        }
    }

    onSuccess(result: any, options: OnResponseOptions = {}) {
        const { shouldUpdate = true, updateRecorder, revert = 'revert-all' } = options;
        return (): { data: any; error: any; result: any } => {
            if (updateRecorder && revert === 'revert-all') {
                updateRecorder.undo();
            }

            if (options.isQueryMore) {
                this.finishQueryMore();
            }

            if (this.isDisposed) {
                return { data: null, error: null, result: null };
            }

            // Pages may finish out of order within one request, but a request change
            // invalidates old pages before normalization can update shared models.
            if (options.isQueryMore && options.requestVersion !== this.requestVersion) {
                return { data: null, error: null, result };
            }

            // A newer run has taken over, so only the caller of this run gets the result
            if (this.isSuperseded(options.abortController)) {
                if (options.isQueryMore) {
                    const data = this.prepareData(result);
                    this.notifyQueryMore(data, options);
                    return { data, error: null, result };
                }
                return { data: this.prepareData(result), error: null, result };
            }

            if (this.markedAsStale) {
                this.markedAsStale = false;
            }

            let data;
            if (shouldUpdate) {
                data = this.setData(result, options);
            } else {
                data = this.prepareData(result);
            }
            this.cachedAt = new Date();

            if (this.error) {
                this.error = null;
            }

            if (this.isLoading) {
                this.isLoading = false;
            }

            if (this.isRefetching) {
                this.isRefetching = false;
            }

            if (options.isQueryMore) {
                this.notifyQueryMore(data, options);
            }

            if (!this.isFetched) {
                this.isFetched = true;
            }
            this.queryObservers.forEach((observer) => {
                observer.isFetchedAfterMount = true;
            });

            if (this.model.isMutation) {
                this.notify({ onMutate: true }, data, this.model);
            }

            return { data, error: null, result };
        };
    }

    onError(err: any, options: OnResponseOptions = {}) {
        const { shouldUpdate = true, updateRecorder, revert = 'revert-all' } = options;
        return (): { data: any; error: any; result: any } => {
            if (updateRecorder && (revert === 'revert-all' || revert === 'revert-on-error')) {
                updateRecorder.undo();
            }

            if (options.isQueryMore) {
                this.finishQueryMore();
            }

            if (this.isDisposed) {
                return { data: null, error: null, result: null };
            }

            if (err instanceof DisposedError) {
                return { data: null, error: null, result: null };
            }

            if (err?.name === 'AbortError') {
                return { data: null, error: null, result: null };
            }

            if (
                this.isSuperseded(options.abortController) ||
                (options.isQueryMore && options.requestVersion !== this.requestVersion)
            ) {
                return { data: null, error: err, result: null };
            }

            if (shouldUpdate) {
                this.setData(null);
            }

            this.error = err;

            if (this.isLoading) {
                this.isLoading = false;
            }

            if (this.isRefetching) {
                this.isRefetching = false;
            }

            return { data: null, error: err, result: null };
        };
    }

    finishQueryMore() {
        this.pendingQueryMoreCount = Math.max(0, this.pendingQueryMoreCount - 1);
        this.isFetchingMore = this.pendingQueryMoreCount > 0;
    }

    notifyQueryMore(data: any, options: OnResponseOptions) {
        this.options.onQueryMore?.({
            data,
            pagination: options.pagination,
            request: options.request,
            query: this.model,
        });
    }

    addQueryObserver(queryObserver: any) {
        if (!this.queryObservers.includes(queryObserver)) {
            this.queryObservers.push(queryObserver);
        }
    }

    removeQueryObserver(queryObserver: any) {
        this.queryObservers = this.queryObservers.filter((observer) => observer !== queryObserver);
    }

    notify(notifyOptions: NotifyOptions, ...args: any[]) {
        for (let observer of this.queryObservers) {
            for (let key of Object.keys(notifyOptions)) {
                observer.options[key]?.(...args);
            }
        }
    }

    abort = () => {
        this.abortController?.abort();
        this.abortController = undefined;
        this.response = undefined;

        if (!this.isDisposed) {
            this.revertVariables();
        }
    };

    setError = (error: any) => {
        this.error = error;
    };

    setVariables(variables: any) {
        const isRequestEqual = isVariableEqual(this.model.variables.request, variables.request);
        let request = variables.request ?? EmptyRequest;
        let pagination = variables.pagination ?? EmptyPagination;

        // Omitted variables keep the stored value, which may itself be undefined.
        // Internal hook sentinels must never be assigned to an MST model.
        if (request === EmptyRequest) {
            request = this.model.variables.request;
        }
        if (pagination === EmptyPagination) {
            pagination = this.model.variables.pagination;
        }

        this.model.__MstQueryHandlerAction(() => {
            this.model.variables = { request, pagination };
        });
        this.variablesInitialized = true;
        if (!isRequestEqual) {
            this.requestVersion += 1;
            this.dataMatchesRequest = false;
        }
    }

    private get requestSnapshot() {
        return getSnapshot<{ request: unknown }>(this.model.variables).request;
    }

    revertVariables() {
        const previous = this.requestSnapshot;
        this.model.__MstQueryHandlerAction(() => {
            this.model.variables = this.previousVariables;
        });
        if (!equal(previous, this.requestSnapshot)) {
            this.requestVersion += 1;
        }
    }

    prepareData(data: any) {
        return merge(data, this.type.properties.data, this.queryClient.config.env, true);
    }

    setData = (data: any, options: CacheOptions = {}) => {
        const opts = options ?? this.options;

        this.model.__MstQueryHandlerAction(() => {
            if (isStateTreeNode(data)) {
                if (isReferenceType(this.type.properties.data)) {
                    this.model.data = getIdentifier(data);
                } else {
                    this.model.data = getSnapshot(data);
                }
            } else {
                this.model.data = merge(
                    data,
                    this.type.properties.data,
                    this.queryClient.config.env,
                );
            }

            if (opts.cacheKey && this.model.data) {
                this.queryClient.queryStore.setQueryData(
                    this.type,
                    opts.cacheKey,
                    this.model,
                    opts.cacheTime,
                );
            }
            this.dataMatchesRequest = true;
        });

        return this.model.data;
    };

    hydrate = (data: any, options: any) => {
        const { enabled, request, pagination } = options;

        // Hydrated data belongs to these variables even while fetching is disabled.
        // Store them before exposing data so child pagination can reuse the request.
        // Disabled forms without a request still initialize when they become enabled.
        if (enabled || (request !== undefined && request !== EmptyRequest)) {
            this.setVariables({ request, pagination });
        }
        if (options.meta !== undefined) {
            this.options.meta = options.meta;
        }

        this.isLoading = false;

        this.setData(data, options);
        this.cachedAt = new Date();
        this.error = null;
        this.markedAsStale = false;
        this.response = {
            status: 'success',
            identity: this.getIdentity(),
            needsMetadata: this.options.meta === undefined,
            promise: Promise.resolve(data),
            result: data,
            data: this.model.data,
            cachedAt: this.cachedAt.getTime(),
        };
    };

    isStale(options: any) {
        if (!this.cachedAt) {
            return false;
        }

        return this.markedAsStale || isDataStale(this.cachedAt.getTime(), options.staleTime);
    }

    onAfterCreate = () => {
        this.queryClient.queryStore.setQuery(this.model);
    };

    onBeforeDestroy = () => {
        this.queryClient.queryStore.removeQuery(this.model);
        this.isDisposed = true;
        this.queryObservers.forEach((observer) => observer.unsubscribe());
        this.abort();
    };
}

// Freeze the identity of plain metadata (including GraphQL documents) without
// serializing functions, circular structures, or client-only metadata into SSR state.
const functionIdentities = new WeakMap<Function, symbol>();
function snapshotIdentity(value: any, seen = new Map<any, any>()): any {
    // @wry/equality compares function source text, which can conflate different closures.
    if (typeof value === 'function') {
        if (!functionIdentities.has(value)) functionIdentities.set(value, Symbol());
        return functionIdentities.get(value);
    }
    if (isStateTreeNode(value)) return getSnapshot(value);
    if (!value || typeof value !== 'object') return value;
    if (value instanceof Date) return new Date(value);
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return value;
    if (seen.has(value)) return seen.get(value);
    const copy: any = Array.isArray(value) ? [] : {};
    seen.set(value, copy);
    for (const key of Object.keys(value)) copy[key] = snapshotIdentity(value[key], seen);
    return copy;
}

function isDataStale(cachedAt?: number, staleTime: number = 0) {
    const now = Date.now();
    const cachedTime = cachedAt ?? now;
    return now - cachedTime >= staleTime;
}

function cloneVariableNodes(value: any, seen = new WeakMap<object, any>()): any {
    if (isStateTreeNode(value)) return clone(value);
    if (!value || typeof value !== 'object') return value;

    const prototype = Object.getPrototypeOf(value);
    const isArray = Array.isArray(value);
    if (!isArray && prototype !== Object.prototype && prototype !== null) return value;
    if (seen.has(value)) return seen.get(value);

    const copy = isArray ? value.slice() : { __proto__: prototype, ...value };
    seen.set(value, copy);
    for (const key of Object.keys(copy)) copy[key] = cloneVariableNodes(copy[key], seen);
    return copy;
}

// Undefined variables and hook sentinels mean "keep the current one", see setVariables.
export function isVariableEqual(currentVariable: any, nextVariable: any) {
    if (
        nextVariable === undefined ||
        nextVariable === EmptyRequest ||
        nextVariable === EmptyPagination ||
        nextVariable === currentVariable
    ) {
        return true;
    }

    if (isStateTreeNode(currentVariable)) {
        // Creating a comparison tree must not attach the caller's nested MST nodes.
        // Clone those nodes so the actual request can still take ownership of them.
        const nextSnapshot = isStateTreeNode(nextVariable)
            ? getSnapshot(nextVariable)
            : getSnapshot(getType(currentVariable).create(cloneVariableNodes(nextVariable)));
        return equal(nextSnapshot, getSnapshot(currentVariable));
    }

    return equal(nextVariable, currentVariable);
}
