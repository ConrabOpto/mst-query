# Imperative API

Queries and mutations are regular MobX-State-Tree models. You can attach them as properties on any `types.model(...)` store under your `RootStore` and call `.query()`, `.refetch()`, `.mutate()`, `.invalidate()`, and `.abort()` directly from MST actions, `flow` generators, route loaders, or event handlers without mounting a React hook.

## Queries and mutations on a regular MST store

Model stores created with `createModelStore` are only needed for normalized entities. Feature stores, form stores, and UI stores can be plain MST models that combine local state, views, actions, queries, and mutations in one place:

```ts
import { flow, types } from 'mobx-state-tree';
import {
    createContext,
    createModelStore,
    createMutation,
    createQuery,
    createRootStore,
    QueryClient,
} from 'mst-query';

export const Issue = types
    .model('Issue', {
        id: types.identifier,
        title: types.string,
        state: types.enumeration(['open', 'closed']),
    })
    .actions((self) => ({
        setTitle(title: string) {
            self.title = title;
        },
    }));

const IssueDetailQuery = createQuery('IssueDetailQuery', {
    request: types.model({ id: types.string }),
    data: types.reference(Issue),
    async endpoint({ request, signal }) {
        const res = await fetch(`/api/issues/${encodeURIComponent(request.id)}`, { signal });
        if (!res.ok) throw new Error(`Could not load issue (${res.status})`);
        return res.json();
    },
});

const RenameIssueMutation = createMutation('RenameIssueMutation', {
    request: types.model({ id: types.string, title: types.string }),
    data: types.reference(Issue),
    async endpoint({ request }) {
        const res = await fetch(`/api/issues/${encodeURIComponent(request.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: request.title }),
        });
        if (!res.ok) throw new Error(`Could not rename issue (${res.status})`);
        return res.json();
    },
});

const IssueEditorStore = types
    .model('IssueEditorStore', {
        selectedId: types.maybeNull(types.string),
        draftTitle: '',
        detailQuery: types.optional(IssueDetailQuery, {}),
        renameMutation: types.optional(RenameIssueMutation, {}),
    })
    .views((self) => ({
        get issue() {
            return self.detailQuery.data;
        },
        get isDirty() {
            return self.issue != null && self.draftTitle !== self.issue.title;
        },
    }))
    .actions((self) => ({
        setDraftTitle(title: string) {
            self.draftTitle = title;
        },
        load: flow(function* (id: string) {
            self.selectedId = id;
            const { data, error } = yield self.detailQuery.query({ request: { id } });
            if (error) return { data: null, error };
            self.draftTitle = data.title;
            return { data, error: null };
        }),
        save: flow(function* () {
            if (!self.selectedId) return;
            const { data, error } = yield self.renameMutation.mutate({
                request: { id: self.selectedId, title: self.draftTitle },
            });
            if (error) return { data: null, error };
            self.draftTitle = data.title;
            return { data, error: null };
        }),
        cancelLoad() {
            self.detailQuery.abort();
        },
    }));

const Issues = createModelStore('Issues', Issue);

const RootStore = createRootStore({
    issues: types.optional(Issues, {}),
    editor: types.optional(IssueEditorStore, {}),
});

export const client = new QueryClient({ RootStore }).init();
export const { QueryClientProvider, useRootStore } = createContext(client);
```

Components can drive that store through its actions and observe the query and mutation flags directly, with no `useQuery` or `useMutation` hook required:

```tsx
import { observer } from 'mobx-react';
import { useRootStore } from './store';

const IssueEditor = observer(() => {
    const { editor } = useRootStore();

    if (editor.detailQuery.isFetching && !editor.issue) {
        return <p>Loading…</p>;
    }

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                editor.save();
            }}
        >
            <input
                value={editor.draftTitle}
                onChange={(e) => editor.setDraftTitle(e.target.value)}
            />
            <button disabled={!editor.isDirty || editor.renameMutation.isPending} type="submit">
                {editor.renameMutation.isPending ? 'Saving…' : 'Save'}
            </button>
            {editor.renameMutation.error && <p>{String(editor.renameMutation.error)}</p>}
        </form>
    );
});
```

You can also invoke those actions completely outside React, such as in a router loader, keyboard shortcut handler, or test:

```ts
await client.rootStore.editor.load('42');
client.rootStore.editor.setDraftTitle('Fix sidebar alignment');
await client.rootStore.editor.save();
```

### Error handling on `.query()` and `.mutate()`

- `query.query(...)` and `query.refetch(...)` resolve to `{ data, error, result }` instead of rejecting when an endpoint fails, and populate `query.error` on the model.
- `mutation.mutate(...)` resolves to `{ data, error, result }` when the endpoint returns a rejected promise, and rejects if the endpoint throws synchronously.
- Both `mutate` calls on the model and `useMutation` accept `optimisticUpdate`, `revert`, `retry`, `retryDelay`, `meta`, and `scope`:

```ts
const { data, error } = await editor.renameMutation.mutate({
    request: { id: '42', title: 'Fix sidebar alignment' },
    optimisticUpdate() {
        const issue = client.rootStore.issues.models.get('42');
        if (issue) issue.setTitle('Fix sidebar alignment');
    },
    revert: 'revert-on-error',
});
```

## Calling methods on query maps

Query maps expose the same imperative methods on the map itself, taking a `request` (and optional `scope`) to select or create the matching entry:

```ts
// Fetch or refetch a specific entry (returns { data, error, result, query }):
const { data, error, query } = await issues.byId.query({ request: { id: '42' } });
await issues.byId.refetch({ request: { id: '42' } });

// Read an existing entry without creating one (may be undefined):
const existing = issues.byId.get({ id: '42' });

// Mark an entry stale (and refetch if an enabled hook is observing it):
issues.byId.invalidate({ request: { id: '42' } });

// Seed normalized data directly into an entry:
issues.byId.setData({ id: '42', title: 'Fix sidebar', state: 'open' }, { request: { id: '42' } });

// Abort an in-flight fetch for a specific entry (or omit selector to abort all entries):
issues.byId.abort({ request: { id: '42' } });
```

## Model methods vs. `QueryClient.query`

Use model methods when a store action wants to run a request directly and inspect `{ data, error, result }`. Use `client.query(...)` when you want cache-aware fetching (respecting `staleTime`), request deduplication, SSR dehydration, or promise rejection on failure:

| Behavior | `query.query(...)` / `map.query(...)` | `client.query(source, options)` |
| --- | --- | --- |
| Respects `staleTime` | Always fetches | Returns fresh cached data without fetching |
| Joins matching in-flight fetch | Queues on map entries; restarts singletons | Joins matching in-flight request |
| Return value | `{ data, error, result }` (plus `query` on maps) | Normalized `data` directly |
| On endpoint error | Resolves with `error` set | Rejects the promise |
| Included in `client.dehydrate()` | Only when also selected through `client.query` | Yes |

For example, in a route loader where fresh data should be reused immediately:

```ts
async function loadIssueRoute(id: string) {
    const issue = await client.query(client.rootStore.issues.byId, {
        request: { id },
        staleTime: 30_000,
    });
    return issue;
}
```

## Finding queries across the root store

`rootStore.getQueries` finds active query or mutation instances anywhere under the root store by their definition, with an optional filter predicate:

```ts
// Refetch every open query map entry matching a given issue ID:
const matching = client.rootStore.getQueries(
    IssueByIdMap,
    (entry) => entry.variables.request?.id === '42',
);
matching.forEach((entry) => entry.refetch());

// Abort all instances of a mutation:
const renames = client.rootStore.getQueries(RenameIssueMutation);
renames.forEach((mutation) => mutation.abort());
```

Passing a query map definition returns its active map entries, passing a singleton query definition returns singleton instances, and passing a mutation definition returns mutation instances.
