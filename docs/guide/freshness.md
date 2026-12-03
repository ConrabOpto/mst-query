# Freshness and errors

A query tracks whether it has data separately from whether a request is currently running, so components can keep rendering existing data during a background refetch or after a refresh fails.

## Status flags

| State | Flags | Typical UI |
| --- | --- | --- |
| Initial fetch in flight | `isLoading` | Initial loading placeholder |
| Background refresh with existing data | `data` and `isFetching` | Existing data with an optional refresh indicator |
| Initial fetch failed | `isLoadingError` | Error state with a retry action |
| Background refresh failed | `isRefetchError` | Existing data alongside an error notice |

`isPending` means the query has neither data nor an error yet, which includes disabled queries that are not currently fetching.

```tsx
const IssueDetail = observer(({ id }: { id: string }) => {
    const { issues } = useRootStore();
    const {
        data,
        error,
        isLoading,
        isFetching,
        isLoadingError,
        isRefetchError,
        refetch,
    } = useQuery(issues.detail, { request: { id } });

    if (isLoading) return <p>Loading issue…</p>;
    if (isLoadingError) {
        return (
            <div>
                <p>Failed to load issue: {String(error)}</p>
                <button onClick={() => refetch()}>Retry</button>
            </div>
        );
    }

    return (
        <div>
            <h1>{data?.title}</h1>
            {isFetching && <span>Refreshing…</span>}
            {isRefetchError && (
                <p>
                    Could not refresh: {String(error)}{' '}
                    <button onClick={() => refetch()}>Try again</button>
                </p>
            )}
        </div>
    );
});
```

## Stale time and refetching

`staleTime` defaults to `0`, meaning data is immediately stale. Data becoming stale does not trigger a fetch on its own; it determines whether a subsequent mount or window focus triggers a refetch.

```tsx
const { data, refetch } = useQuery(issues.detail, {
    request: { id },
    enabled: Boolean(id),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
});
```

- `enabled` pauses automatic fetching until the condition is true (for example, waiting for a route parameter).
- `refetchInterval` polls regular queries while the hook is mounted and enabled.
- Call `refetch()` to refresh on demand, or call `issues.detail.invalidate()` (or `issues.byId.invalidate({ request: { id } })`) when an external event makes cached data outdated and you want active observers to refetch.

## Retries and error handling

Browser queries retry failed requests three times with increasing delays by default, while server queries and mutations do not retry. Endpoints must throw or reject (for example, when `fetch` returns a non-OK status) for a failure to count as an error and trigger retries.

You can pass a boolean, a retry count, or a callback to `retry`, and customize backoff with `retryDelay`:

```tsx
// Skip retries for 404 responses, otherwise retry up to 3 times:
const { data, error } = useQuery(issues.detail, {
    request: { id },
    retry: (failureCount, err) => {
        if (err instanceof HttpError && err.status === 404) return false;
        return failureCount < 3;
    },
    retryDelay: (failureCount) => Math.min(1000 * 2 ** failureCount, 10_000),
});
```

To change defaults for every query in an app (or disable retries in tests), configure `queryOptions` on `QueryClient`:

```ts
const client = new QueryClient({
    RootStore,
    queryOptions: { retry: false },
});
```

## Suspense and error boundaries

With [useSuspenseQuery](/reference/api/functions/useSuspenseQuery), the initial load suspends and an error with no existing data propagates to the nearest React error boundary, while a failed background refetch keeps rendering the existing data and exposes `error`. Wrap your error boundary with `QueryErrorResetBoundary` and call its `reset` handler when retrying so the query can run again:

```tsx
import { Suspense } from 'react';
import { observer } from 'mobx-react';
import { QueryErrorResetBoundary, useSuspenseQuery } from 'mst-query';
import { ErrorBoundary } from 'react-error-boundary';
import { useRootStore } from './store';

const SuspenseIssue = observer(({ id }: { id: string }) => {
    const { issues } = useRootStore();
    const { data, error } = useSuspenseQuery(issues.detail, { request: { id } });
    return (
        <div>
            <h1>{data.title}</h1>
            {error && <p>Background refresh failed: {String(error)}</p>}
        </div>
    );
});

export function IssuePanel({ id }: { id: string }) {
    return (
        <QueryErrorResetBoundary>
            {({ reset }) => (
                <ErrorBoundary
                    onReset={reset}
                    fallbackRender={({ error, resetErrorBoundary }) => (
                        <div>
                            <p>Could not load issue: {String(error)}</p>
                            <button onClick={resetErrorBoundary}>Retry</button>
                        </div>
                    )}
                >
                    <Suspense fallback={<p>Loading issue…</p>}>
                        <SuspenseIssue id={id} />
                    </Suspense>
                </ErrorBoundary>
            )}
        </QueryErrorResetBoundary>
    );
}
```
