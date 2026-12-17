import { equal } from '@wry/equality';
import {
    makeObservable,
    observable,
    observableRef,
    computed,
    action,
    actionBound,
    autorun,
} from 'mobx';
import {
    addDisposer,
    clone,
    getEnv,
    getIdentifier,
    getRoot,
    getSnapshot,
    getType,
    IAnyModelType,
    Instance,
    IPatchRecorder,
    isReferenceType,
    isStateTreeNode,
    protect,
    recordPatches,
    unprotect,
} from 'mobx-state-tree';
import type { MutationReturnType, MutationScope } from './create';
import { merge } from './merge';
import { QueryClient, EndpointType } from './QueryClient';
import { subscribeToWindowFocus } from './focus';
import { hashRequest, normalizeRequest, validateCacheTime } from './requestKey';

export const EmptyRequest = Symbol('EmptyRequest');
export const EmptyPagination = Symbol('EmptyPagination');

type QueryHookOptions = {
    request?: any;
    staleTime?: number;
    pagination?: any;
    enabled?: boolean;
    isMounted?: boolean;
    isRequestEqual?: boolean;
    isReenabled?: boolean;
    isPaginationChanged?: boolean;
    refetchOnMount?: 'always' | 'never' | 'if-stale';
    refetchOnChanged?: 'all' | 'request' | 'pagination' | 'none';
};

type QueryResult = { data: any; error: any; result: any };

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
    invalidationVersion?: number;
} & CacheOptions;

export class DisposedError extends Error {}

export class PaginationSourceError extends Error {
    constructor(name: string) {
        super(
            `Query "${name}" loaded pages both by changing the pagination option of ` +
                'useInfiniteQuery and by calling queryMore. Use one of them: change the ' +
                'pagination option, or keep it at its initial value and call queryMore.',
        );
    }
}

type QueryIdentity = {
    request: any;
    pagination: any;
    meta: any;
    endpoint: any;
};

type TrackedResponse = {
    status: 'pending' | 'success' | 'error';
    promise: Promise<any>;
    identity: QueryIdentity;
    needsMetadata?: boolean;
    data?: any;
    result?: any;
    cachedAt?: number;
};

type MapExecution = {
    page: boolean;
    pageKey: string;
    endpoint?: EndpointType;
    meta: any;
    promise: Promise<{ result: QueryResult; response?: TrackedResponse }>;
};

export function shouldRefetchRequest(variables: any, options: any): boolean {
    if (!options.enabled) return false;
    if (typeof options.refetchOnChanged === 'function' && variables.request) {
        return !!options.refetchOnChanged({
            prevRequest: variables.request,
            ...(variables.pagination ? { prevPagination: variables.pagination } : {}),
        });
    }
    return (
        (options.refetchOnChanged === 'all' || options.refetchOnChanged === 'request') &&
        !isVariableEqual(variables.request, options.request)
    );
}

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
    private focusDisposer?: () => void;
    // The pagination option this observer last applied while enabled
    private appliedPagination: any = EmptyPagination;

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
        this.focusDisposer?.();
        this.focusDisposer = undefined;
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

        const previousOptions = this.options;
        this.options = options;
        this.handler.extendCacheTime(options.cacheTime);

        if (this.isQuery) {
            // Fresh hydrated queries may skip fetching, but imperative refetches still need hook metadata.
            this.handler.registerMetadata(options);
            options.isMounted = this.isMounted;

            if (!previousOptions.enabled && options.enabled) {
                options.isReenabled = true;
            }

            options.isRequestEqual = true;
            if (!this.handler.isQueryMap) {
                options.isRequestEqual = !(
                    requestChanged ?? shouldRefetchRequest(this.query.variables, options)
                );
                if (options.enabled) {
                    // A fixed pagination option is only an initial value, so queryMore may move on.
                    options.isPaginationChanged =
                        this.isMounted &&
                        options.pagination !== EmptyPagination &&
                        !equal(options.pagination, this.appliedPagination);
                    if (
                        options.isPaginationChanged &&
                        options.isRequestEqual &&
                        (options.refetchOnChanged === 'all' ||
                            options.refetchOnChanged === 'pagination') &&
                        this.handler.paginationSource === 'queryMore'
                    ) {
                        throw new PaginationSourceError(this.handler.type.name);
                    }
                    this.appliedPagination = options.pagination;
                }
            }

            const cacheEntry = options.cacheKey
                ? this.queryStore.getQueryData(this.handler.type, options.cacheKey)
                : undefined;
            const shouldHydrateCache = this.handler.isQueryMap
                ? !this.handler.cachedAt && !this.handler.isLoading
                : !this.isMounted || previousOptions.cacheKey !== options.cacheKey;

            // Initial data seeds an empty query; remounting must not overwrite cached results.
            if (
                options.initialData &&
                !options.isMounted &&
                !this.handler.cachedAt &&
                !this.handler.isLoading &&
                !cacheEntry
            ) {
                this.handler.hydrate(options.initialData, options);

                const isStale = isDataStale(options.initialDataUpdatedAt, options.staleTime);
                if (isStale) {
                    this.handler.queryWhenChanged(options);
                }
            } else if (cacheEntry && (shouldHydrateCache || options.isRequestEqual)) {
                // Apply cached data when entering the cache key, not on every render.
                // Reapplying it after a failed refetch would erase the new error.
                if (shouldHydrateCache) {
                    this.handler.hydrate(cacheEntry.data, {
                        ...options,
                        initialDataUpdatedAt: cacheEntry.cachedAt,
                    });
                }

                const isStale = isDataStale(cacheEntry.cachedAt, options.staleTime);
                if (isStale || this.handler.notInitialized) {
                    this.handler.queryWhenChanged(options);
                }
            } else {
                this.queryWithPlaceholder(options);
            }
        }

        if (!this.isMounted) {
            this.isMounted = true;
        }

        this.options = options;
        this.updatePolling();
        this.updateFocusSubscription();
    }

    private queryWithPlaceholder(options: any) {
        if (this.handler.isQueryMap) {
            void this.handler.queryWhenChanged(options).catch(() => {});
            return;
        }
        const previousData = this.query.data;
        if (options.placeholderData === undefined) {
            if (!options.isRequestEqual) this.query.setData(null);
            void this.handler.queryWhenChanged(options).catch(() => {});
            return;
        }
        void this.handler.queryWhenChanged(options).catch(() => {});
        if (
            options.enabled &&
            this.handler.isLoading &&
            (!options.isRequestEqual || this.query.data == null)
        ) {
            const data =
                typeof options.placeholderData === 'function'
                    ? options.placeholderData(previousData)
                    : options.placeholderData;
            if (data !== previousData) {
                this.query.setData(data ?? null);
            }
            this.handler.markPlaceholderData();
        } else if (!options.isRequestEqual) {
            this.query.setData(null);
        }
    }

    private get focusOption() {
        return (
            this.options.refetchOnWindowFocus ??
            this.handler.queryClient.config.queryOptions?.refetchOnWindowFocus ??
            true
        );
    }

    private updateFocusSubscription() {
        if (
            !this.isQuery ||
            this.handler.isDisposed ||
            !this.options.enabled ||
            this.focusOption === false
        ) {
            this.focusDisposer?.();
            this.focusDisposer = undefined;
        } else if (!this.focusDisposer) {
            this.focusDisposer = subscribeToWindowFocus(() => this.onWindowFocus());
        }
    }

    private onWindowFocus() {
        if (
            !this.isMounted ||
            this.handler.isDisposed ||
            !this.options.enabled ||
            this.handler.isLoading ||
            this.handler.isFetchingMore
        ) {
            return;
        }

        const option = this.focusOption;
        const policy = typeof option === 'function' ? option(this.query) : option;
        if (
            policy === false ||
            (policy !== 'always' && this.handler.cachedAt && !this.handler.isStale(this.options))
        ) {
            return;
        }

        // Use the current variables and preserve this observer's response cache.
        // Endpoint failures are surfaced through query.error by normal refetching.
        void this.query
            .refetch({
                meta: this.options.meta,
                cacheKey: this.options.cacheKey,
                cacheTime: this.options.cacheTime,
            })
            .catch(() => {});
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
}

export function onMutate<T extends Instance<MutationReturnType>>(
    target: T,
    callback: (data: T['data'], self: T) => void,
) {
    const observer = new QueryObserver(target, false);
    // setOptions subscribes the observer
    observer.setOptions({
        onMutate: (data: T['data'], self: T) => {
            const root = getRoot(self);
            unprotect(root);
            callback(data, self);
            protect(root);
        },
    });
    addDisposer(target, () => observer.unsubscribe());
}

export class MstQueryHandler {
    private isQueryLoading = false;
    private pendingMutationCount = 0;
    isFetchingMore = false;
    pendingQueryMoreCount = 0;
    isFetched = false;
    error: any = null;
    failureCount = 0;
    failureReason: any = null;
    /** A retry is waiting for the document to become visible. */
    isPaused = false;
    queryObservers: QueryObserver[] = [];

    options: {
        endpoint?: EndpointType;
        onQueryMore?: (options: any) => void;
        meta?: { [key: string]: any };
        scope?: MutationScope;
        isMapEntry?: boolean;
    };

    previousVariables: any;
    model: any;
    type: IAnyModelType;
    queryClient!: QueryClient<any>;

    abortController?: AbortController;
    // Aborting invalidates pending work even when the stored request stays the same.
    private requestVersion = 0;
    requestChangeCount = 0;
    private invalidationVersion = 0;
    private refetchAfterInvalidation = false;
    private variablesInitialized = false;
    // The request version `data` belongs to; null for an explicitly applied placeholder.
    private dataRequestVersion?: number | null;
    /** @internal How pages of a singleton have been loaded since its request was set. */
    paginationSource?: 'option' | 'queryMore';

    cachedAt: Date | undefined = undefined;
    markedAsStale = false;

    // Settles after the latest query run has applied its result
    promise?: Promise<void>;
    response?: TrackedResponse;
    dehydrateEnabled = false;
    private runIdentity?: QueryIdentity;

    isDisposed = false;
    /** @internal */
    collection?: any;
    /** @internal */
    collectionKey?: string;
    private collectionScope?: string;
    private cacheTime?: number;
    private evictionTimer?: ReturnType<typeof setTimeout>;
    private executions = new Set<MapExecution>();
    private controllers = new Set<AbortController>();
    private placeholderRetainers = 0;

    constructor(model: any, options?: any) {
        this.model = model;
        this.type = getType(model) as IAnyModelType;

        this.options = options ?? {};
        this.queryClient = getEnv(this.model).queryClient;

        this.model.$treenode.registerHook('afterCreate', () => this.onAfterCreate());
        this.model.$treenode.registerHook('beforeDestroy', () => this.onBeforeDestroy());

        makeObservable<
            MstQueryHandler,
            'isQueryLoading' | 'pendingMutationCount' | 'dataRequestVersion'
        >(this, {
            requestChangeCount: observable,
            dataRequestVersion: observable,
            markPlaceholderData: action,
            isQueryLoading: observable,
            pendingMutationCount: observable,
            isLoading: computed,
            isFetchingMore: observable,
            isFetched: observable,
            error: observable,
            failureCount: observable,
            failureReason: observableRef,
            isPaused: observable,
            setPaused: action,
            recordFailure: action,
            cachedAt: observableRef,
            markedAsStale: observable,
            hydrate: action,
            setData: action,
            run: action,
            query: action,
            fetch: action,
            adopt: action,
            mutate: action,
            startMutation: actionBound,
            finishMutation: actionBound,
            queryMore: action,
            refetch: action,
            abort: action,
            onAfterCreate: action,
            onBeforeDestroy: action,
            invalidate: actionBound,
        });
    }

    get isLoading() {
        return this.model.isMutation ? this.pendingMutationCount > 0 : this.isQueryLoading;
    }

    get status(): 'pending' | 'error' | 'success' {
        return this.error ? 'error' : this.model.data != null ? 'success' : 'pending';
    }

    get mutationStatus(): 'idle' | 'pending' | 'error' | 'success' {
        if (this.isLoading) return 'pending';
        if (this.error) return 'error';
        return this.isFetched ? 'success' : 'idle';
    }

    recordFailure(failureCount: number, error: any) {
        this.failureCount = failureCount;
        this.failureReason = error;
    }

    setPaused(isPaused: boolean) {
        this.isPaused = isPaused;
    }

    // Retries wait while the tab is hidden instead of running in the background.
    private whenVisible(signal: AbortSignal) {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
            return Promise.resolve();
        }
        this.setPaused(true);
        return new Promise<void>((resolve) => {
            const done = () => {
                unsubscribe();
                signal.removeEventListener('abort', done);
                this.setPaused(false);
                resolve();
            };
            const unsubscribe = subscribeToWindowFocus(done);
            signal.addEventListener('abort', done);
        });
    }

    private retryOptions(options: any) {
        const isMutation = this.model.isMutation;
        const observer = this.queryObservers.find((observer) => observer.isQuery === !isMutation);
        const defaults = isMutation
            ? this.queryClient.config.mutationOptions
            : this.queryClient.config.queryOptions;
        return {
            retry:
                options.retry ??
                observer?.options.retry ??
                defaults?.retry ??
                // Queries retry 3 times in the browser and mutations never.
                (isMutation || typeof window === 'undefined' ? 0 : 3),
            retryDelay:
                options.retryDelay ??
                observer?.options.retryDelay ??
                defaults?.retryDelay ??
                defaultRetryDelay,
        };
    }

    get notInitialized() {
        // Disabled hydration seeds data before request variables are ready.
        // A cached result alone must not prevent that query from initializing on enable.
        // Map entries are created with their request, so their variables are always ready.
        return (
            !this.isFetched &&
            !this.isLoading &&
            (!this.cachedAt || (!this.isQueryMap && !this.variablesInitialized))
        );
    }

    get requestKey(): string {
        return (
            this.collectionKey ??
            hashRequest({
                scope: null,
                request: this.requestSnapshot,
            })
        );
    }

    get isQueryMap() {
        return this.options.isMapEntry === true;
    }

    configureCollection(collection: any, key: string, cacheTime?: number) {
        this.collection = collection;
        this.collectionKey = key;
        this.collectionScope = JSON.parse(key).scope ?? undefined;
        this.extendCacheTime(cacheTime ?? this.queryClient.queryMapCacheTime);
        this.scheduleEviction();
    }

    extendCacheTime(value?: number) {
        if (!this.isQueryMap) return;
        const duration = value ?? this.cacheTime ?? this.queryClient.queryMapCacheTime;
        validateCacheTime(duration);
        this.cacheTime =
            this.cacheTime === undefined ? duration : Math.max(this.cacheTime, duration);
    }

    private cancelEviction() {
        if (this.evictionTimer !== undefined) clearTimeout(this.evictionTimer);
        this.evictionTimer = undefined;
    }

    /** @internal Keep previous entry data alive while a hook displays its placeholder. */
    retainPlaceholder() {
        if (this.isDisposed) return () => {};
        this.placeholderRetainers += 1;
        this.cancelEviction();
        let retained = true;
        return () => {
            if (!retained) return;
            retained = false;
            this.placeholderRetainers -= 1;
            this.scheduleEviction();
        };
    }

    private scheduleEviction() {
        this.cancelEviction();
        if (
            !this.collection ||
            this.isDisposed ||
            this.queryObservers.length ||
            this.placeholderRetainers ||
            this.executions.size ||
            this.cacheTime === Infinity
        )
            return;
        this.evictionTimer = setTimeout(() => {
            this.evictionTimer = undefined;
            this.collection.__removeEntry(this.collectionKey, this.model);
        }, this.cacheTime);
    }

    /** Execute and apply a response once, even when several callers await it. */
    executeQuery(method: 'query' | 'refetch' | 'queryMore', options: any = {}): Promise<any> {
        return this.executeMapQuery(method, options).then(({ result }) => ({
            ...result,
            query: this.model,
        }));
    }

    private executeMapQuery(
        method: 'query' | 'refetch' | 'queryMore',
        options: any,
        stream?: Promise<any>,
    ): MapExecution['promise'] {
        options = { ...options, meta: options.meta ?? this.options.meta };
        if (
            this.collection &&
            options.request !== undefined &&
            options.request !== EmptyRequest &&
            this.collection.__getKey(options.request, this.collectionScope) !== this.collectionKey
        ) {
            throw new Error(
                'A query entry has a fixed request. Select a different entry through its collection.',
            );
        }
        if (this.collection) options.request = this.model.variables.request;
        this.extendCacheTime(options.cacheTime);
        this.cancelEviction();
        const paginationType = (getType(this.model.variables) as any).properties.pagination;
        const pagination = options.pagination ?? this.model.variables.pagination;
        const pageKey = hashRequest({
            pagination: paginationType ? normalizeRequest(paginationType, pagination) : null,
        });
        const page = method === 'queryMore';
        const endpoint = this.options.endpoint ?? this.queryClient.config.queryOptions?.endpoint;
        const meta = snapshotIdentity(options.meta ?? {});
        const existing = [...this.executions].find(
            (run) =>
                run.page === page &&
                run.pageKey === pageKey &&
                run.endpoint === endpoint &&
                equal(run.meta, meta),
        );
        if (existing) return existing.promise;
        const version = this.requestVersion;
        const start = async () => {
            if (this.isDisposed || version !== this.requestVersion)
                return { result: { data: null, error: null, result: null } };
            const pending = stream ? this.adoptResponse(stream, options) : this[method](options);
            const response = this.response;
            const controller = this.abortController;
            if (controller) this.controllers.add(controller);
            try {
                return { result: await this.applyResponse(pending), response };
            } finally {
                if (controller) this.controllers.delete(controller);
            }
        };
        const pending = [...this.executions].filter((run) => !page || !run.page);
        const execution = pending.length
            ? Promise.allSettled(pending.map((run) => run.promise)).then(start)
            : start();
        const promise = execution.finally(() => {
            this.executions.delete(tracked);
            if (this.refetchAfterInvalidation && !this.executions.size && !this.isDisposed) {
                this.refetchAfterInvalidation = false;
                const observer = this.queryObservers.find(
                    (observer) => observer.isQuery && observer.options.enabled,
                );
                if (observer)
                    void this.model.refetch({ meta: observer.options.meta }).catch(() => {});
            }
            this.scheduleEviction();
        });
        const tracked: MapExecution = { page, pageKey, endpoint, meta, promise };
        this.executions.add(tracked);
        return tracked.promise;
    }

    run = (options: any = {}, fetch?: (options: any) => Promise<any>) => {
        const endpoint =
            fetch ?? this.options.endpoint ?? this.queryClient.config.queryOptions?.endpoint;

        if (!endpoint) {
            throw new Error('No query endpoint or global endpoint configured');
        }

        this.previousVariables = getSnapshot(this.model.variables);
        const identical =
            isVariableEqual(this.model.variables.request, options.request) &&
            isVariableEqual(this.model.variables.pagination, options.pagination);
        if (!this.isQueryMap && !this.model.isMutation && this.isLoading && identical) {
            this.abortController?.abort();
        }
        this.setVariables({ request: options.request, pagination: options.pagination });
        // Streamed hydration adopts a response without supplying client-only metadata.
        if (options.meta !== undefined) {
            this.options.meta = options.meta;
        }

        const abortController = new AbortController();
        this.abortController = abortController;

        if (!this.model.isMutation) {
            this.isQueryLoading = true;
        }
        this.error = null;
        this.failureCount = 0;
        this.failureReason = null;

        const opts = {
            ...options,
            request: this.model.variables.request,
            pagination: this.model.variables.pagination,
            meta: this.options.meta ?? {},
            signal: this.abortController.signal,
            setData: this.model.setData,
            query: this.model,
        };
        if (!this.model.isMutation) this.runIdentity = this.getIdentity();

        // Adopted responses, e.g. streamed from the server, can't be requested again.
        const { retry, retryDelay } = fetch
            ? { retry: 0, retryDelay: 0 }
            : this.retryOptions(options);
        const isCancelled = () =>
            abortController.signal.aborted ||
            this.isDisposed ||
            this.isSuperseded(abortController);
        let failures = 0;
        const attempt = (first: boolean): Promise<any> => {
            let response;
            try {
                response = endpoint(opts);
            } catch (error) {
                if (first && this.model.isMutation) throw error;
                response = Promise.reject(error);
            }
            return Promise.resolve(response).catch((error) => {
                if (isCancelled()) throw error;
                const failureCount = failures;
                failures += 1;
                this.recordFailure(failures, error);
                const shouldRetry =
                    retry === true ||
                    (typeof retry === 'number' && failureCount < retry) ||
                    (typeof retry === 'function' && retry(failureCount, error));
                if (!shouldRetry) throw error;
                const delay =
                    typeof retryDelay === 'function' ? retryDelay(failureCount, error) : retryDelay;
                return sleep(delay, abortController.signal)
                    .then(() => this.whenVisible(abortController.signal))
                    .then(() => {
                        if (isCancelled()) throw new DisposedError();
                        return attempt(false);
                    });
            });
        };
        return attempt(true).then((result: any) => {
            if (abortController?.signal.aborted || this.isDisposed) {
                throw new DisposedError();
            }
            return result;
        });
    };

    async queryWhenChanged(options: QueryHookOptions) {
        if (this.isDisposed || (this.isQueryMap && this.isLoading)) {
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

            if (!options.isRequestEqual) return this.model.query(options);

            // A failed query without data retries on mount. Hooks that throw the error never mount.
            if (this.error && this.model.data == null && !this.isLoading) {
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

        if (!options.isRequestEqual) return this.model.query(options);

        if (options.isReenabled && (notInitialized || (this.isQueryMap && this.isStale(options)))) {
            return this.model.query(options);
        }

        if (
            !this.isQueryMap &&
            this.isFetched &&
            options.pagination !== EmptyPagination &&
            (options.refetchOnChanged === 'all' || options.refetchOnChanged === 'pagination') &&
            options.isPaginationChanged &&
            !equal(options.pagination, this.model.variables.pagination)
        ) {
            return this.model.queryMore({ ...options, isPaginationOption: true });
        }
    }

    query = (options: any = {}): Promise<() => QueryResult> => {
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

        if (this.isQueryMap) {
            const { response } = await this.executeMapQuery('query', options);
            if (!response) throw new DisposedError();
            await response.promise;
            return response.data;
        }

        const applied = this.applyResponse(this.query(options));
        const response = this.response!;
        await applied;
        await response.promise;
        return response.data;
    };

    // Treats an externally started request, such as a streamed server response, as a query run
    adopt = (promise: PromiseLike<any>, options: any = {}) => {
        // React's deserialized promises are thenables whose then() doesn't return a promise
        const stream = Promise.resolve(promise);
        const applied = this.isQueryMap
            ? this.executeMapQuery('query', options, stream)
            : this.applyResponse(this.adoptResponse(stream, options));
        // Stream failures are exposed through query state and the tracked response promise.
        return applied.catch(() => {});
    };

    private adoptResponse(stream: Promise<any>, options: any) {
        const handled = this.handleResponse(this.run(options, () => stream), options);
        this.response!.needsMetadata = this.options.meta === undefined;
        return handled;
    }

    private applyResponse(response: Promise<() => QueryResult>) {
        return response.then((next) =>
            this.isDisposed ? next() : this.model.__MstQueryHandlerAction(next),
        );
    }

    // `run` must be called before this, since it assigns the abort controller of the current run
    handleResponse(promise: Promise<any>, options: OnResponseOptions = {}) {
        const abortController = this.abortController;
        const requestVersion = this.requestVersion;
        const invalidationVersion = this.invalidationVersion;
        let settle: (() => void) | undefined;
        let response: TrackedResponse | undefined;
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
        const settleAfter = (next: () => QueryResult, failed: boolean, value: any) => () => {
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
                    this.onError(error, responseOptions)();
                }
                throw error;
            } finally {
                settle?.();
            }
        };
        const responseOptions = { ...options, abortController, requestVersion, invalidationVersion };
        return promise.then(
            (result) => settleAfter(this.onSuccess(result, responseOptions), false, result),
            (err) => settleAfter(this.onError(err, responseOptions), true, err),
        );
    }

    isSuperseded(abortController?: AbortController) {
        return (
            !this.model.isMutation && !!abortController && this.abortController !== abortController
        );
    }

    startMutation() {
        this.pendingMutationCount += 1;
    }

    finishMutation() {
        // A disposed node may still receive completions after its count was cleared.
        this.pendingMutationCount = Math.max(0, this.pendingMutationCount - 1);
    }

    mutate = (options: any = {}): Promise<() => QueryResult> => {
        const { optimisticUpdate, scope, revert = 'revert-all' } = options;
        let updateRecorder: IPatchRecorder;
        let result: any;
        if (optimisticUpdate) {
            updateRecorder = recordPatches(getRoot(this.model));
            result = optimisticUpdate();
            updateRecorder.stop();
        }
        if (result) {
            this.notifyMutate(this.prepareData(result));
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
                () => executeMutation(), // Execute even if previous mutation failed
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

    queryMore = (options: any = {}): Promise<() => QueryResult> => {
        // Two sources of truth for the current page would load pages twice.
        if (!this.isQueryMap) {
            const source = options.isPaginationOption ? 'option' : 'queryMore';
            if (this.paginationSource && this.paginationSource !== source) {
                throw new PaginationSourceError(this.type.name);
            }
            this.paginationSource = source;
        }
        this.pendingQueryMoreCount += 1;
        this.isFetchingMore = true;

        options.request = options.request ?? this.model.variables.request;
        options.pagination = options.pagination ?? this.model.variables.pagination;
        options.meta = options.meta ?? this.options.meta;

        try {
            return this.handleResponse(this.run(options), {
                shouldUpdate: false,
                isQueryMore: true,
                request: options.request,
                pagination: options.pagination,
            });
        } catch (error) {
            this.finishQueryMore();
            throw error;
        }
    };

    refetch = (options: any = {}): Promise<() => QueryResult> => {
        options.request = options.request ?? this.model.variables.request;
        options.pagination = options.pagination ?? this.model.variables.pagination;
        options.meta = options.meta ?? this.options.meta;

        return this.handleResponse(this.run(options), options);
    };

    invalidate() {
        this.markedAsStale = true;
        this.invalidationVersion += 1;
        const observer = this.queryObservers.find(
            (observer) => observer.isQuery && observer.options.enabled,
        );
        if (observer) {
            if (this.executions.size) this.refetchAfterInvalidation = true;
            else void this.model.refetch({ meta: observer.options.meta }).catch(() => {});
        }
    }

    onSuccess(result: any, options: OnResponseOptions = {}) {
        const { shouldUpdate = true, updateRecorder, revert = 'revert-all' } = options;
        return (): QueryResult => {
            if (updateRecorder && revert === 'revert-all') {
                updateRecorder.undo();
            }

            if (
                options.isQueryMore &&
                (!this.isQueryMap || options.requestVersion === this.requestVersion)
            ) {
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

            if (this.markedAsStale && options.invalidationVersion === this.invalidationVersion) {
                this.markedAsStale = false;
            }

            const data = shouldUpdate ? this.setData(result, options) : this.prepareData(result);
            this.cachedAt = new Date();
            this.error = null;
            this.failureCount = 0;
            this.failureReason = null;
            this.isQueryLoading = false;

            if (options.isQueryMore) {
                this.notifyQueryMore(data, options);
            }

            this.isFetched = true;
            this.queryObservers.forEach((observer) => {
                observer.isFetchedAfterMount = true;
            });

            if (this.model.isMutation) {
                this.notifyMutate(data);
            }

            return { data, error: null, result };
        };
    }

    onError(err: any, options: OnResponseOptions = {}) {
        const { shouldUpdate = true, updateRecorder, revert = 'revert-all' } = options;
        return (): QueryResult => {
            if (updateRecorder && (revert === 'revert-all' || revert === 'revert-on-error')) {
                updateRecorder.undo();
            }

            if (
                options.isQueryMore &&
                (!this.isQueryMap || options.requestVersion === this.requestVersion)
            ) {
                this.finishQueryMore();
            }

            if (this.isDisposed || err instanceof DisposedError || err?.name === 'AbortError') {
                return { data: null, error: null, result: null };
            }

            if (
                this.isSuperseded(options.abortController) ||
                (options.isQueryMore && options.requestVersion !== this.requestVersion)
            ) {
                return { data: null, error: err, result: null };
            }

            // A failed fetch keeps data from the same request.
            // Mutations, placeholders and data from a previous request are cleared.
            if (
                shouldUpdate &&
                (this.model.isMutation || options.requestVersion !== this.dataRequestVersion)
            ) {
                this.setData(null);
            }

            this.error = err;
            this.isQueryLoading = false;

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

    addQueryObserver(queryObserver: QueryObserver) {
        if (
            !this.isQueryMap &&
            queryObserver.isQuery &&
            this.queryObservers.some((observer) => observer !== queryObserver && observer.isQuery)
        ) {
            throw new Error(
                `Query "${this.type.name}" already has a query hook. ` +
                    'Mount only one useQuery or useInfiniteQuery per singleton; use createQueryMap or createInfiniteQueryMap for shared query hooks.',
            );
        }
        this.cancelEviction();
        if (!this.queryObservers.includes(queryObserver)) {
            this.queryObservers.push(queryObserver);
        }
    }

    removeQueryObserver(queryObserver: QueryObserver) {
        this.queryObservers = this.queryObservers.filter((observer) => observer !== queryObserver);
        if (!this.queryObservers.some((observer) => observer.isQuery)) {
            this.paginationSource = undefined;
        }
        this.scheduleEviction();
    }

    private notifyMutate(data: any) {
        for (const observer of this.queryObservers) {
            observer.options.onMutate?.(data, this.model);
        }
    }

    abort = () => {
        for (const controller of this.controllers) controller.abort();
        this.controllers.clear();
        this.executions.clear();
        this.requestVersion += 1;
        this.refetchAfterInvalidation = false;
        this.abortController?.abort();
        this.abortController = undefined;
        this.isQueryLoading = false;
        this.pendingQueryMoreCount = 0;
        this.isFetchingMore = false;
        this.response = undefined;

        if (!this.isDisposed && this.previousVariables) {
            this.revertVariables();
        }
        this.scheduleEviction();
    };

    setVariables(variables: any) {
        const isRequestEqual = isVariableEqual(this.model.variables.request, variables.request);
        let request = variables.request;
        let pagination = variables.pagination;

        // Omitted variables keep the stored value, which may itself be undefined.
        // Internal hook sentinels must never be assigned to an MST model.
        if (request === undefined || request === EmptyRequest) {
            request = this.model.variables.request;
        }
        if (pagination === undefined || pagination === EmptyPagination) {
            pagination = this.model.variables.pagination;
        }

        this.model.__MstQueryHandlerAction(() => {
            this.model.variables = { request, pagination };
        });
        this.variablesInitialized = true;
        if (!isRequestEqual) {
            this.requestVersion += 1;
            this.requestChangeCount += 1;
            this.paginationSource = undefined;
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
            this.requestChangeCount += 1;
        }
    }

    prepareData(data: any) {
        return merge(data, this.type.properties.data, this.queryClient.config.env, true);
    }

    setData = (data: any, options: CacheOptions = {}) => {
        this.dataRequestVersion = this.requestVersion;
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

            if (options.cacheKey && this.model.data) {
                this.queryClient.queryStore.setQueryData(
                    this.type,
                    options.cacheKey,
                    this.model,
                    options.cacheTime,
                );
            }
        });

        return this.model.data;
    };

    /** @internal */
    get hasPlaceholderData() {
        return this.dataRequestVersion === null && this.model.data != null;
    }

    /** @internal */
    markPlaceholderData() {
        this.dataRequestVersion = null;
    }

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

        this.isQueryLoading = false;

        this.setData(data, options);
        this.cachedAt = new Date(options.initialDataUpdatedAt ?? Date.now());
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
        this.cancelEviction();
        this.pendingMutationCount = 0;
        this.isQueryLoading = false;
        this.queryObservers.forEach((observer) => observer.unsubscribe());
        this.abort();
    };
}

const defaultRetryDelay = (failureCount: number) =>
    Math.min(1000 * 2 ** failureCount, 30_000);

// Resolves early when aborted, so an aborted retry doesn't wait out its delay
function sleep(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
        const done = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal.addEventListener('abort', done);
    });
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
