# Models and references

Instead of keeping separate copies of the same record inside each query result, mst-query normalizes identified models into MST model stores and lets queries store references to them.

## Model stores and normalization

To normalize an entity, give its model a `types.identifier` property and register a model store for it under `createRootStore`. Queries then declare their `data` using references, such as `types.reference(Issue)` for a detail query or `types.array(types.reference(Issue))` for a list:

```ts
import { types } from 'mobx-state-tree';
import { createModelStore, createQuery, createRootStore } from 'mst-query';

export const Issue = types
    .model('Issue', {
        id: types.identifier,
        title: types.string,
        state: types.enumeration(['open', 'closed']),
    })
    .views((self) => ({
        get label() {
            return `#${self.id} ${self.title}`;
        },
    }));

const IssueListQuery = createQuery('IssueListQuery', {
    request: types.model({ state: types.string }),
    data: types.model({
        items: types.array(types.reference(Issue)),
    }),
    async endpoint({ request, signal }) {
        const res = await fetch(`/api/issues?state=${request.state}`, { signal });
        if (!res.ok) throw new Error('Failed to load issues');
        return res.json(); // { items: [{ id: '42', title: 'Fix sidebar', state: 'open' }] }
    },
});

const IssueDetailQuery = createQuery('IssueDetailQuery', {
    request: types.model({ id: types.string }),
    data: types.reference(Issue),
    async endpoint({ request, signal }) {
        const res = await fetch(`/api/issues/${request.id}`, { signal });
        if (!res.ok) throw new Error('Failed to load issue');
        return res.json(); // { id: '42', title: 'Fix sidebar alignment', state: 'open' }
    },
});

const Issues = createModelStore('Issues', Issue).props({
    list: types.optional(IssueListQuery, {}),
    detail: types.optional(IssueDetailQuery, {}),
});

export const RootStore = createRootStore({
    issues: types.optional(Issues, {}),
});
```

When `issues.list` resolves with `{ id: '42', title: 'Fix sidebar', state: 'open' }`, mst-query merges it into `issues.models` and stores a reference in `issues.list.data.items`. When `issues.detail` later returns issue `'42'` with a new title, mst-query updates that same model instance in place, so the list immediately reflects the new title too:

```ts
const fromStore = issues.models.get('42');
const fromDetail = issues.detail.data;
const fromList = issues.list.data?.items[0];
// fromStore === fromDetail && fromDetail === fromList
```

Use an identified model when the same entity can appear in multiple responses. For values that don't need entity-level sharing (such as counts or opaque JSON), store them directly as primitives or `types.frozen()` on the query:

```ts
const IssueStatsQuery = createQuery('IssueStatsQuery', {
    data: types.model({
        openCount: types.number,
        closedCount: types.number,
    }),
    async endpoint({ signal }) {
        const res = await fetch('/api/issues/stats', { signal });
        if (!res.ok) throw new Error('Failed to load stats');
        return res.json();
    },
});
```

## Observing model fields

Because models are standard MobX-State-Tree instances, any `observer` component that reads a field or `.views()` getter reacts automatically when that value changes:

```tsx
import { observer } from 'mobx-react';
import { type Instance } from 'mobx-state-tree';
import { Issue } from './store';

const IssueRow = observer(({ issue }: { issue: Instance<typeof Issue> }) => (
    <li>
        <span>{issue.label}</span>
        <span>({issue.state})</span>
    </li>
));

const IssueHeader = observer(({ issue }: { issue: Instance<typeof Issue> }) => (
    <h1>{issue.title}</h1>
));
```

You can pass `issue` down via props to multiple components without mounting extra query hooks or copying values into React state.

## Entity updates vs. list membership

Merging an updated issue refreshes its fields everywhere it is referenced, but it cannot tell whether the issue still matches a filtered query (for example, whether a closed issue still belongs in an "open issues" list) or how a server-computed total changed. When a write affects membership, ordering, or aggregates, update the list in an MST action or [invalidate the query](./mutations#updating-lists-after-a-mutation):

```ts
const IssueListData = types
    .model('IssueListData', {
        items: types.array(types.reference(Issue)),
    })
    .actions((self) => ({
        removeIssue(issue: Instance<typeof Issue>) {
            self.items.remove(issue);
        },
    }));
```

## Model lifetime and garbage collection

Model lifetime is independent of query freshness. Models stay in the tree as long as a query result or another property under the root store references them, and `QueryClient` periodically garbage-collects unreferenced models (every five minutes by default in the browser).

If your UI needs to keep a model around after its query expires or switches to another request, store a reference to it in your tree:

```ts
const Issues = createModelStore('Issues', Issue)
    .props({
        detail: types.optional(IssueDetailQuery, {}),
        pinnedIssue: types.safeReference(Issue),
    })
    .actions((self) => ({
        pin(issue: Instance<typeof Issue>) {
            self.pinnedIssue = issue;
        },
    }));
```

You can also adjust the collection cadence on `QueryClient` via `gcInterval` (in milliseconds, or `Infinity` to disable automatic collection):

```ts
const client = new QueryClient({
    RootStore,
    gcInterval: 60_000,
});
```
