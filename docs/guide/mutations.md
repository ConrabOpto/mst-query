# Mutations

Mutations send writes to the server and merge normalized responses back into the MobX-State-Tree store.

## Defining a mutation

Provide a `request` model for the input, a `data` type for the response, and an `endpoint` function. When the response returns an identified model such as `Issue`, mst-query merges it into the matching model store:

```ts
import { types } from 'mobx-state-tree';
import { createMutation } from 'mst-query';
import { Issue } from './store';

const RenameIssue = createMutation('RenameIssue', {
    request: types.model({ id: types.string, title: types.string }),
    data: types.reference(Issue),
    async endpoint({ request }) {
        const response = await fetch('/api/issues/' + encodeURIComponent(request.id), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: request.title }),
        });
        if (!response.ok) throw new Error('Could not rename this issue');
        return response.json();
    },
});
```

## Running mutations in React

Attach the mutation to a store (for example, `rename: types.optional(RenameIssue, {})`) and invoke it through `useMutation` inside an `observer` component:

```tsx
const [rename, { isPending, error }] = useMutation(issues.rename);
return <>
    <button disabled={isPending} onClick={() => rename({ request: { id, title } })}>
        {isPending ? 'Saving…' : 'Save title'}
    </button>
    {error && <p>{String(error)}</p>}
</>;
```

When the mutation resolves, the updated `Issue` is merged into the store, so any detail view or list row observing `issue.title` updates automatically. `isPending` remains `true` until all overlapping calls on that mutation settle. For a global indicator across all mutations on the client, observe `client.isMutating`.

## Updating lists after a mutation

Field edits propagate automatically through references, but a write that changes list membership (such as closing an issue that appears in an "open issues" list) needs either a direct MST action updating the list or query invalidation:

```ts
const { error } = await issues.close.mutate({ request: { id } });
if (error) throw error;
issues.lists.invalidate({ request: { state: 'open' } });
```

Here `lists` is a query map keyed by filter. Calling `invalidate` marks that entry stale and triggers a refetch if an enabled hook is observing it.

## Optimistic updates

Pass an `optimisticUpdate` callback to apply MST changes immediately before the server responds. By default, mst-query reverts those recorded patches before applying the server response. Pass `revert-on-error` to keep optimistic changes on success and only roll back on failure, or `revert-none` to manage reconciliation manually. See [`createMutation`](/reference/api/functions/createMutation) for the full option types.
