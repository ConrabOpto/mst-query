# Coming from React Query

If you use TanStack Query (React Query), freshness, retries, and invalidation will feel familiar. The biggest change is where a piece of fetched data lives. Consider an issue title that appears on a list and a detail screen.

## One edit, two screens

In TanStack Query you might fetch the screens under `['issues', { state: 'open' }]` and `['issue', '42']`. Each key identifies a cached query result. After a successful edit you can update the detail result with `setQueryData` and update or invalidate the list. TanStack Query also tracks which result properties a component reads. [Query keys](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys) · [Updating from mutation responses](https://tanstack.com/query/latest/docs/framework/react/guides/updates-from-mutation-responses)

In mst-query you can give issue 42 an MST identifier and a model store. When both queries return references to that type, they point to the same issue instance. If the edit returns issue 42 with its new title, mst-query merges the response into that instance. MobX then updates each `observer` that read the title. You can skip the two cache writes, an ID-to-object lookup in each component, and an effect that copies the result to local state. [How references work](./models)

## Match the concept to the job

| Job | With TanStack Query | With mst-query |
| --- | --- | --- |
| Identify a request | Choose a query key that includes the variables the fetch depends on. | A singleton tracks one current request. A query map selects an entry by request and optional scope. |
| Show one request in two places | Observe the same query key in both components. | Mount one singleton hook and read its model from both observers, or mount hooks on the same map entry. |
| Derive a label from server data | Derive it while rendering or select part of a query result. | Read observable fields in an observer or an MST view. MobX tracks those reads. |
| Change a title after saving | Update or invalidate affected cached results. | Merge an identified issue from the response. All references see the change. |
| Recompute which issues match a server filter | Re-fetch the affected query or update its cached list. | Invalidate the affected query or edit the list of references yourself. |

## Keep request identity and model identity separate

`{ id: '42' }` as a map request selects a **fetch**. The identifier on `Issue` selects an **entity**. Two differently filtered lists can have independent loading states, pagination, and timestamps while showing the same issue. Put parameters that change the result, such as the filter and sort order, in the request.

You still choose when data becomes stale, how to handle a failed request, and which lists a mutation affects. An MST model store and MobX observation take care of sharing identified records and notifying their readers. [MST references](https://mobx-state-tree.js.org/concepts/references) · [MobX and React](https://mobx.js.org/react-integration.html)
