# Sharing queries

A screen that shows one selected issue can use a singleton. Changing its request changes what that instance shows. Mount one fetching hook for that instance. Other components can read its observable data and status directly.

## Give each request an entry

If several components need to fetch independently, define the store property with `createQueryMap`. It accepts the same model and endpoint as `createQuery`. The map stores one query entry for each request and optional scope.

```tsx
// issues.byId is a createQueryMap with a request model of { id: types.string }.
const first = useQuery(issues.byId, { request: { id: '42' } });
const second = useQuery(issues.byId, { request: { id: '42' } });
const other = useQuery(issues.byId, { request: { id: '57' } });
```

The first two hooks share the entry and its pending fetch. The third has its own data and status. To keep two independent page positions for the same request, supply different `scope` strings. Both entries can still refer to the same underlying issue models.

## Fetch outside React

```ts
const issue = await client.query(issues.byId, {
    request: { id: '42' },
    staleTime: 30_000,
});
```

This returns normalized data, joins a matching pending request, or starts a fetch. Failures reject the promise. Handle that rejection if you start a fetch on hover. Matching also considers pagination, endpoint, and metadata. Two different operations on the same map entry run in order.

Use `map.get(request, scope?)` to read an existing entry. It can return `undefined`. Use `map.refetch({ request })` when you need a forced refresh. The model method returns a result with `data`, `error`, and the raw `result`.

## Let unused entries expire

`staleTime` tells you how long data is fresh. `cacheTime` tells the map how long to retain an unused entry. The map default is five minutes in the browser and unlimited on the server. An active observer or an unfinished request keeps an entry alive. Expiring an entry releases its references. Other entries can still use the same models.
