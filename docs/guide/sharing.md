# Sharing queries

A singleton query (`createQuery`) works well when a view tracks one active request at a time. Mount a single fetching hook for that singleton, and let any other `observer` components read its `data` and status directly from the store:

```tsx
const IssuePage = observer(({ id }: { id: string }) => {
    const { issues } = useRootStore();
    const { data, isLoading } = useQuery(issues.detail, { request: { id } });

    if (isLoading) return <p>Loading…</p>;
    return data ? <h1>{data.title}</h1> : null;
});

// Reads from the same singleton without mounting a second useQuery hook:
const IssueStatusBadge = observer(() => {
    const { issues } = useRootStore();
    if (issues.detail.isFetching) return <span>Refreshing…</span>;
    return <span>{issues.detail.data?.title}</span>;
});
```

## Query maps

When multiple mounted components need their own query hooks, either for different requests or to share a request without coordinating a single hook, use `createQueryMap`. It takes the same model and endpoint options as `createQuery`, but maintains a separate entry per request and optional `scope`:

```ts
import { types } from 'mobx-state-tree';
import { createModelStore, createQueryMap } from 'mst-query';
import { Issue } from './store';

const IssueByIdMap = createQueryMap('IssueByIdMap', {
    request: types.model({ id: types.string }),
    data: types.reference(Issue),
    async endpoint({ request, signal }) {
        const res = await fetch(`/api/issues/${encodeURIComponent(request.id)}`, { signal });
        if (!res.ok) throw new Error(`Could not load issue (${res.status})`);
        return res.json();
    },
});

const Issues = createModelStore('Issues', Issue).props({
    byId: types.optional(IssueByIdMap, {}),
});
```

Any number of components can now mount `useQuery` against `issues.byId`:

```tsx
// First two hooks share the same map entry and deduplicate in-flight fetches:
const first = useQuery(issues.byId, { request: { id: '42' } });
const second = useQuery(issues.byId, { request: { id: '42' } });

// Different request gets its own entry:
const other = useQuery(issues.byId, { request: { id: '57' } });

// Same request with a different scope gets separate query state (e.g. pagination or stale status)
// while still referencing the same underlying Issue model:
const sidebar = useQuery(issues.byId, { request: { id: '42' }, scope: 'sidebar' });
```

## Imperative fetching

Outside React components, fetch through `client.query`:

```ts
const issue = await client.query(issues.byId, {
    request: { id: '42' },
    staleTime: 30_000,
});
```

`client.query` joins an existing matching in-flight request (matching on request, pagination, endpoint, and metadata) or starts a new one, returning the normalized data and rejecting on failure. Concurrent operations targeting the same map entry with different parameters run sequentially.

When prefetching in an event handler (such as on hover), attach a `.catch(...)` handler so network errors don't become unhandled rejections:

```tsx
<a
    href={`/issues/${id}`}
    onMouseEnter={() => {
        void client.query(issues.byId, { request: { id }, staleTime: 30_000 }).catch(() => {});
    }}
>
    Open issue #{id}
</a>
```

To inspect or force-refresh a map entry directly on the store, use `get` and `refetch`:

```ts
// Read an existing entry without creating one (may be undefined before first fetch):
const entry = issues.byId.get({ id: '42' });
const sidebarEntry = issues.byId.get({ id: '42' }, 'sidebar');

// Force a refresh and inspect { data, error, result }:
const { data, error } = await issues.byId.refetch({ request: { id: '42' } });
```

See [Imperative API](./imperative) for running queries and mutations directly from regular MST stores and actions.

## Cache time and expiration

`staleTime` controls how long cached data is considered fresh, whereas `cacheTime` controls how long a query map keeps an unused entry before evicting it (five minutes by default in the browser, unlimited on the server). Entries stay alive while an observer is mounted or a request is in flight. When an entry expires, its references are released, though other queries or store references will still keep any shared models alive.

You can configure `cacheTime` per query map or globally on `QueryClient`:

```ts
// Override retention for one query map (60 seconds):
const IssueByIdMap = createQueryMap('IssueByIdMap', {
    request: types.model({ id: types.string }),
    data: types.reference(Issue),
    cacheTime: 60_000,
    endpoint,
});

// Or set the default across all query maps on the client:
const client = new QueryClient({
    RootStore,
    queryOptions: {
        staleTime: 30_000,
        cacheTime: 10 * 60_000,
    },
});
```
