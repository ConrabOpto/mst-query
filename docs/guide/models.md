# Models and references

Instead of keeping separate copies of the same record inside each query result, mst-query normalizes identified models into MST model stores and lets queries store references to them.

## Model stores and normalization

To normalize an entity, give its model a `types.identifier` property and register a model store for it under `createRootStore` (see [Store and query setup](./first-query#store-and-query-setup)). Queries then declare their `data` using references, such as `types.reference(Issue)` for a detail query or `types.array(types.reference(Issue))` for a list.

When a list response returns `{ id: '42', title: 'Fix sidebar' }`, mst-query merges it into the `Issues` model store and stores a reference in the list. If a detail query later returns issue `'42'` with a new title, mst-query updates that same model instance in place, so the list immediately reflects the new title too:

```ts
const issue = issues.models.get('42');
const selected = issues.detail.data;
// After fetching issue 42, selected === issue.
```

Use an identified model when the same entity can appear in multiple responses. For values that don't need entity-level sharing (such as counts or opaque JSON), store them directly as primitives or `types.frozen()` on the query.

## Observing model fields

Because models are standard MobX-State-Tree instances, any `observer` component that reads a field reacts to changes on that field:

```tsx
import { observer } from 'mobx-react';
import { type Instance } from 'mobx-state-tree';
import { Issue } from './store';

const IssueTitle = observer(({ issue }: { issue: Instance<typeof Issue> }) => (
    <span>{issue.title}</span>
));
```

You can pass `issue` down via props to multiple components without mounting extra query hooks or copying values into React state. For derived values computed from several fields, define an MST `.views(...)` getter on the model.

## Entity updates vs. list membership

Merging an updated issue refreshes its fields everywhere it is referenced, but it cannot tell whether the issue still matches a filtered query (for example, whether a closed issue still belongs in an "open issues" list) or how a server-computed total changed. When a write affects membership, ordering, or aggregates, update the list in an MST action or [invalidate the query](./mutations#updating-lists-after-a-mutation).

## Model lifetime and garbage collection

Model lifetime is independent of query freshness. Models stay in the tree as long as a query result or another property under the root store references them, and `QueryClient` periodically garbage-collects unreferenced models. If your UI needs to keep a model around after its query expires or changes request, hold a reference to it in your store.
