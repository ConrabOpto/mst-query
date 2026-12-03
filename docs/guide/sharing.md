# Sharing queries

A singleton query (`createQuery`) works well when a view tracks one active request at a time. Mount a single fetching hook for that singleton, and let any other `observer` components read its `data` and status directly from the store.

## Query maps

When multiple mounted components need their own query hooks, either for different requests or to share a request without coordinating a single hook, use `createQueryMap`. It takes the same model and endpoint options as `createQuery`, but maintains a separate entry per request and optional `scope`:

```tsx
// issues.byId is a createQueryMap with a request model of { id: types.string }.
const first = useQuery(issues.byId, { request: { id: '42' } });
const second = useQuery(issues.byId, { request: { id: '42' } });
const other = useQuery(issues.byId, { request: { id: '57' } });
```

Here, `first` and `second` share the same map entry and deduplicate in-flight fetches, while `other` tracks issue `'57'` independently. If two views need separate query state for the same request (for example, independent pagination positions), pass different `scope` strings. Both entries can still reference the same underlying models.

## Imperative fetching

Outside React components, fetch through `client.query`:

```ts
const issue = await client.query(issues.byId, {
    request: { id: '42' },
    staleTime: 30_000,
});
```

`client.query` joins an existing matching in-flight request (matching on request, pagination, endpoint, and metadata) or starts a new one, returning the normalized data and rejecting on failure. If you fire a prefetch on hover or in the background, attach error handling to the returned promise. Concurrent operations targeting the same map entry with different parameters run sequentially.

To inspect or force-refresh a map entry directly on the store, use `map.get(request, scope?)` (which returns `undefined` if no entry exists yet) and `map.refetch({ request })` (which resolves to `{ data, error, result }`).

## Cache time and expiration

`staleTime` controls how long cached data is considered fresh, whereas `cacheTime` controls how long a query map keeps an unused entry before evicting it (five minutes by default in the browser, unlimited on the server). Entries stay alive while an observer is mounted or a request is in flight. When an entry expires, its references are released, though other queries or store references will still keep any shared models alive.
