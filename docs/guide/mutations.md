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
const RenameForm = observer(({ id, initialTitle }: { id: string; initialTitle: string }) => {
    const { issues } = useRootStore();
    const [title, setTitle] = useState(initialTitle);
    const [rename, { isPending, error }] = useMutation(issues.rename);

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                rename({ request: { id, title } });
            }}
        >
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
            <button disabled={isPending} type="submit">
                {isPending ? 'Saving…' : 'Save title'}
            </button>
            {error && <p>{String(error)}</p>}
        </form>
    );
});
```

When the mutation resolves, the updated `Issue` is merged into the store, so any detail view or list row observing `issue.title` updates automatically. `isPending` remains `true` until all overlapping calls on that mutation settle.

For a global saving indicator across all mutations on a client, observe `client.isMutating`:

```tsx
const SaveIndicator = observer(() => {
    return client.isMutating ? <span>Saving changes…</span> : null;
});
```

## Updating lists after a mutation

Field edits propagate automatically through references, but a write that changes list membership (such as closing an issue that appears in an "open issues" list) needs either query invalidation or a direct MST action updating the list.

With invalidation (here `lists` is a query map keyed by filter):

```ts
const { error } = await issues.close.mutate({ request: { id } });
if (error) throw error;
issues.lists.invalidate({ request: { state: 'open' } });
```

Calling `invalidate` marks that entry stale and triggers a refetch if an enabled hook is observing it.

When you want to update the list immediately without a refetch, modify the MST list in an action or inside `onMutate`:

```tsx
const [closeIssue] = useMutation(issues.close, {
    onMutate(closedIssue) {
        const openList = issues.lists.get({ state: 'open' });
        if (closedIssue) {
            openList?.data?.removeIssue(closedIssue);
        }
    },
});
```

## Optimistic updates

Pass an `optimisticUpdate` callback to apply MST changes immediately before the server responds. By default (`revert: 'revert-all'`), mst-query records the patches made in `optimisticUpdate` and reverts them before merging the server response, which works well when inserting a temporary record before the server assigns a real ID:

```ts
await issues.create.mutate({
    request: { title: 'New issue' },
    optimisticUpdate() {
        const temp = issues.merge({ id: 'temp-1', title: 'New issue', state: 'open' });
        issues.lists.get({ state: 'open' })?.data?.addIssue(temp);
    },
});
```

When the local edit should stay in place on success and only roll back if the request fails (for example, removing an item from a list when the server returns no updated list), pass `revert: 'revert-on-error'`:

```ts
await issues.close.mutate({
    request: { id: issue.id },
    optimisticUpdate() {
        issues.lists.get({ state: 'open' })?.data?.removeIssue(issue);
    },
    revert: 'revert-on-error',
});
```

Pass `revert: 'revert-none'` if your app handles rollback and reconciliation manually. See [`createMutation`](/reference/api/functions/createMutation) for the full option types.
