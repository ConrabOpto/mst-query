# Mutations

A mutation sends a change to the server. Give it a request model for the edit and a data model for the response. Here the server returns the saved issue, including its identifier.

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

## Save from a component

Add `rename: types.optional(RenameIssue, {})` to the issue store. Inside an observer component, call the hook and use the returned function from an event handler.

```tsx
const [rename, { isPending, error }] = useMutation(issues.rename);
return <>
    <button disabled={isPending} onClick={() => rename({ request: { id, title } })}>
        {isPending ? 'Saving…' : 'Save title'}
    </button>
    {error && <p>{String(error)}</p>}
</>;
```

The response updates the identified issue in the store. A detail view and a list row that read its title can update immediately. `isPending` covers overlapping calls to this mutation. Read `client.isMutating` in an observer for a saving indicator across the client.

## Refresh list membership

An issue changing from open to closed can leave an “open issues” list with the wrong members. After the save succeeds, either edit the list in an MST action or invalidate the query that owns it.

```ts
const { error } = await issues.close.mutate({ request: { id } });
if (error) throw error;
issues.lists.invalidate({ request: { state: 'open' } });
```

Here `lists` is a query map keyed by filter. Invalidation marks that entry stale. It also refetches if an enabled hook is observing it.

## Show an edit before the server replies

Pass an `optimisticUpdate` callback to a mutation to apply an MST change immediately. The default revert mode undoes its recorded changes before applying the response. Choose `revert-on-error` when the local changes should survive success, or `revert-none` when your app owns reconciliation. The server response remains the place to reconcile a provisional ID or title. [Mutation options](/reference/api/functions/createMutation)
