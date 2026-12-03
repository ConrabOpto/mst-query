# Migrating from v4 to v5

Summary of breaking changes and behavior updates when upgrading from mst-query 4.x to 5.0. Existing singleton query definitions continue to work as long as only one fetching hook is mounted per instance.

## Requirements

mst-query 5 requires React and React DOM 19, MobX 7, and mobx-state-tree 9. See [Installation](/guide/first-query#installation) to try the v5 alpha from source.

## Status and loading flags

| v4 | v5 |
| --- | --- |
| Query `isLoading` for any active request | Use `isFetching`. |
| First-load spinner (`isLoading && !data`) | Use `isLoading`. Disabled queries can be `isPending` without fetching. |
| Mutation `isLoading` | Use `isPending`. It stays `true` until all overlapping or queued calls finish. |
| `isRefetching` for explicit `refetch()` calls | Covers any background fetch while the query already has data or an error, excluding `queryMore`. |

Failed refetches for the same request now retain the last successful data instead of clearing it. Use `isLoadingError` when the query failed with no data to render, and `isRefetchError` when a background refresh failed while previous data is still available. With Suspense, a failed background refresh keeps rendering the existing data.

```tsx
// v4: rethrew on every failure, including background refetches
const { data, error, isLoading } = useQuery(issues.detail, { request: { id } });
if (error) throw error;

// v5: keep showing previous data on failed refetches, or use throwOnError
const { data, error, isLoading, isLoadingError } = useQuery(issues.detail, {
    request: { id },
});
if (isLoadingError) throw error;

// Or let the hook throw only when there is no data:
const { data, error } = useQuery(issues.detail, {
    request: { id },
    throwOnError: (_error, query) => query.data == null,
});
```

## Singleton query hooks

Mounting a second `useQuery` or `useInfiniteQuery` hook on the same singleton now throws, even if one of the hooks is disabled. Keep a single fetching hook and let other `observer` components read from the query model directly, give each consumer its own query instance, or switch the definition to a [query map](/guide/sharing#query-maps).

```ts
// After switching the definition from createQuery to createQueryMap:
const { data } = useQuery(issues.byId, { request: { id } });
const entry = issues.byId.get({ id }); // may be undefined before the first fetch
```

Because a map holds multiple entries rather than a single `data` value, pass a `request` to imperative map calls as well.

## Retries, window focus, and invalidation

Browser queries now retry failed requests three times by default, and returning to a visible tab automatically refetches stale, mounted, enabled queries. To keep the v4 defaults (or avoid retry delays in tests that assert on errors), configure `queryOptions` on the client:

```ts
const client = new QueryClient({
    RootStore,
    queryOptions: { retry: false, refetchOnWindowFocus: false },
});
```

`invalidate()` marks data stale and only triggers an automatic refetch when an enabled hook is observing it; call `refetch()` directly if an action needs fresh data right away. Data hydrated from a response cache or seeded with a timestamp also preserves its original timestamp, so `staleTime` is measured from that timestamp rather than from when it was applied.

## Imperative calls, mutations, and pagination

- **`queryClient.query`**: Carried forward from 4.13.5, it returns normalized data and rejects on failure. If an earlier v5 alpha used `prefetchQuery`, replace it with `queryClient.query` and handle rejections on background calls.
- **Synchronous mutation throws**: An endpoint that throws synchronously now rejects `mutate()`. Code that previously only checked the resolved `error` field should also handle the rejection.
- **Infinite singletons**: Advance a given request either by changing the hook's `pagination` option or by calling `queryMore`, not both; combining them now throws. See [Infinite queries](/guide/pagination#infinite-queries).

## Automatic garbage collection

`rootStore.runGc()` has been removed. Unused models are now collected automatically after root store changes, at most once per `gcInterval` (five minutes by default in the browser). Pass `gcInterval: Infinity` to disable automatic collection, or `0` to collect on the next turn. Models that need to stay alive after their query goes away should remain referenced somewhere under the root store.

```ts
const client = new QueryClient({
    RootStore,
    gcInterval: 60_000,
});
```
