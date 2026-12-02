# Freshness and errors

A screen can have a perfectly usable issue on it while the app checks for a newer title. Treat “do I have data?” and “is a request running?” as separate questions.

## Show the right loading state

| Situation | What to read | What to show |
| --- | --- | --- |
| First fetch is running | `isLoading` | A loading state in place of the issue |
| Data is present and a refresh is running | `data` and `isFetching` | The issue, plus a small refresh indicator if useful |
| First fetch failed | `isLoadingError` | An error and a way to retry |
| Refresh failed after an earlier success | `isRefetchError` | The previous result alongside the error |

A disabled query can be pending without fetching. Use `isPending` when you mean the query has neither data nor an error.

## Decide when to fetch again

```tsx
const result = useQuery(issues.detail, {
    request: { id },
    staleTime: 60_000,
    refetchOnWindowFocus: true,
});
```

For one minute, the result is fresh. Crossing that boundary alone doesn’t send a request. A later mount or return to a visible tab can refresh stale data. The default `staleTime` is zero. Call `refetch()` to refresh on demand. Call `invalidate()` when an event tells you the result is out of date.

For regular queries, `refetchInterval` polls while the hook is enabled. Choose it when updates need to arrive while the user stays on the page.

## Handle failures

By default, browser queries retry three times with increasing delays. Server queries and mutations default to zero retries. Set `retry: false` for a request that won’t succeed on another attempt. The endpoint must throw or reject for an HTTP error to count as a failed attempt.

With `useSuspenseQuery`, a first load suspends and a failure with no data goes to the nearest error boundary. A failed background refresh leaves existing data visible. Use `QueryErrorResetBoundary` with your error boundary’s retry control to allow a fresh attempt. [Suspense hook reference](/reference/api/functions/useSuspenseQuery)
