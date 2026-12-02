# Migrate from v4 to v5

Start with the components that fetch data, then check loading indicators, error handling, and list pagination. Existing singleton query definitions can continue to serve a screen with one fetching hook.

## Check your dependencies

Use React and React DOM 19, MobX 7, and mobx-state-tree 9. The [installation steps](/guide/first-query#install-the-v5-alpha) explain how to try the v5 alpha from source.

## Update loading indicators

| In v4 | In v5 |
| --- | --- |
| Query `isLoading` used for any network activity | Use `isFetching`. |
| A spinner shown during the first fetch | Use `isLoading`. A disabled query can be `isPending` without fetching. |
| Mutation `isLoading` | Use `isPending`. It stays true while overlapping or queued calls are outstanding. |
| `isRefetching` used to detect a call to `refetch()` | It now covers a background fetch with data or an error, excluding `queryMore`. |

A failed refresh can keep the last successful data for the same request. Check `isLoadingError` for a screen-blocking failure and `isRefetchError` for a failed refresh. Suspense keeps rendering existing data when that refresh fails.

## Find singleton queries with two hooks

A second mounted query hook on the same singleton now throws, including when a hook is disabled. Keep the fetching hook in one place and let other observers read its model. When each consumer needs a hook, switch the definition to a query map.

```ts
// After switching the definition from createQuery to createQueryMap:
const { data } = useQuery(issues.byId, { request: { id } });
const entry = issues.byId.get({ id }); // may be undefined before the first fetch
```

Pass a request to imperative map calls. A map owns several entries, so it has no single current `data` value. [Sharing queries](/guide/sharing)

## Check retries, focus, and invalidation

Browser queries now retry failed requests three times. Returning to a visible tab refreshes stale, mounted, enabled queries. These settings reproduce the older behavior where needed, including in tests that expect an immediate error.

```ts
const client = new QueryClient({
    RootStore,
    queryOptions: { retry: false, refetchOnWindowFocus: false },
});
```

Invalidation marks data stale. Automatic refetching requires an enabled observer. Use an explicit `refetch()` if an action needs the response now. Cached or seeded data keeps its original timestamp when one is supplied, so its freshness can expire sooner than in v4.

## Check imperative calls and pagination

- **From 4.13.5.** Keep `queryClient.query`. It returns normalized data and rejects on failure. If an earlier alpha used `prefetchQuery`, replace that call and handle its rejection, including in background work.
- **Synchronous mutation errors.** An endpoint that throws synchronously now rejects `mutate()`. Code that previously only inspected the resolved error result should also handle the rejection.
- **Infinite singletons.** Use either changes to the hook’s pagination option or calls to `queryMore` to advance a given request. Combining them now raises an error. [Pagination](/guide/pagination)

## Remove manual garbage collection

Remove `rootStore.runGc()`. Automatic collection runs after tree changes, at most once per configured interval. The browser default is five minutes. Set `gcInterval: Infinity` on the client to disable automatic collection, or `0` for collection on the next turn. Keep a reference under the root store for models the application still needs.

After upgrading, exercise a first load, a failed background refresh, two screens showing the same issue, and a paginated list. Those paths expose the most visible behavior changes.
