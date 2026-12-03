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

## Stale time and refetching

```tsx
const result = useQuery(issues.detail, {
    request: { id },
    staleTime: 60_000,
    refetchOnWindowFocus: true,
});
```

`staleTime` defaults to `0`, meaning data is immediately stale. Data becoming stale does not trigger a fetch on its own; it determines whether a subsequent mount or window focus triggers a refetch. To refresh explicitly, call `refetch()`, or call `invalidate()` when an event makes cached data outdated and you want active observers to refetch.

For regular queries that need periodic updates while mounted and enabled, pass `refetchInterval`.

## Retries and error handling

Browser queries retry failed requests three times with increasing delays by default, while server queries and mutations do not retry. Set `retry: false` for requests that shouldn't be retried (such as validation errors or 404s). Endpoints must throw or reject (for example, when `fetch` returns a non-OK status) for a failure to count as an error and trigger retries.

## Suspense and error boundaries

With [useSuspenseQuery](/reference/api/functions/useSuspenseQuery), the initial load suspends and an error with no existing data propagates to the nearest React error boundary, while a failed background refetch keeps rendering the existing data and exposes `error`. Wrap your error boundary with `QueryErrorResetBoundary` and call its reset handler when retrying so the query can run again.
