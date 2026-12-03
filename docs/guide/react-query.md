# Coming from React Query

Freshness, retries, invalidation, and status flags in mst-query closely follow TanStack Query (React Query). The main difference is where fetched entities live and how updates propagate across screens.

## Cache keys vs. normalized models

In TanStack Query, each [query key](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys) (such as `['issues', { state: 'open' }]` and `['issue', '42']`) holds its own cached result. After a mutation, you typically update affected caches with `setQueryData` or invalidate them (see TanStack Query's [Updates from mutation responses](https://tanstack.com/query/latest/docs/framework/react/guides/updates-from-mutation-responses)):

```ts
// TanStack Query: manually patch every query key that includes the updated issue
const rename = useMutation({
    mutationFn: renameIssue,
    onSuccess(updated) {
        queryClient.setQueryData(['issue', updated.id], updated);
        queryClient.setQueriesData({ queryKey: ['issues'] }, (list: Issue[] | undefined) =>
            list?.map((item) => (item.id === updated.id ? updated : item)),
        );
    },
});
```

In mst-query, entities with a `types.identifier` live in a model store and queries store MST references to them (see [Models and references](./models)). When a mutation or refetch returns an updated issue, mst-query merges the response into that single model instance, and MobX re-renders every `observer` component reading the changed fields without manual `setQueryData` writes, per-component ID lookups, or syncing query results into local state:

```ts
// mst-query: returning types.reference(Issue) merges into the model store automatically
const RenameIssue = createMutation('RenameIssue', {
    request: types.model({ id: types.string, title: types.string }),
    data: types.reference(Issue),
    endpoint: ({ request }) => renameIssue(request),
});

// In a component: every observer reading issue.title updates on resolve
const [rename] = useMutation(issues.rename);
await rename({ request: { id: '42', title: 'Fix sidebar alignment' } });
```

## Concept mapping

| Concept | TanStack Query | mst-query |
| --- | --- | --- |
| Request identity | A query key containing the variables the fetch depends on | A singleton tracks one active request; a query map selects an entry by `request` and optional `scope` |
| Shared query across components | Observe the same query key in both components | Mount one singleton hook and read its model from other observers, or share a query map entry |
| Derived values | Compute during render or via `select` | Read observable fields in an `observer` or define an MST `.views(...)` getter |
| Updating an entity after a write | Update or invalidate affected cache keys | Return the identified model from the mutation; all references see the updated fields |
| Updating filtered list membership | Refetch the query or update its cached array | Invalidate the query or update the reference array in an MST action |

## Request identity vs. model identity

A query map's `request` (such as `{ id: '42' }`) identifies a **fetch** (its loading state, timestamps, and pagination), while `types.identifier` on a model identifies the **entity**. Two differently filtered lists maintain independent status and pagination while pointing to the same `Issue` instances, so any parameter that affects the server response belongs in `request`:

```tsx
// Two separate map entries with independent loading states and page positions,
// both referencing the same Issue model instances in issues.models:
const openIssues = useQuery(issues.lists, { request: { state: 'open', sort: 'newest' } });
const assignedIssues = useQuery(issues.lists, { request: { assignee: 'ada', sort: 'updated' } });
```

Stale times, error handling, and list invalidation remain explicit, while [MST references](https://mobx-state-tree.js.org/concepts/references) and [MobX React observation](https://mobx.js.org/react-integration.html) handle entity sharing and fine-grained updates.
