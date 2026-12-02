# Models and references

Suppose an inbox shows issue 42 and a detail panel opens beside it. Both endpoints return a title. The question is where that title will live after the responses arrive.

## Give the issue one home

Define the issue with `types.identifier` and register a model store for its type under `createRootStore`. Declare the detail query’s data as `types.reference(Issue)` and the list’s items as `types.array(types.reference(Issue))`. The [first query](./first-query) shows the store setup.

When the list response contains `{ id: '42', title: 'Fix sidebar' }`, mst-query merges it into the issue store. The list records a reference. When the detail response returns that ID with a new title, mst-query updates the issue the list already points to.

```ts
const issue = issues.models.get('42');
const selected = issues.detail.data;
// After fetching issue 42, selected === issue.
```

Use a model for data whose identity matters across responses. A scalar count or a frozen JSON payload can live directly in the query. A frozen payload has no per-entity reconciliation.

## Read the field where you render it

```tsx
import { observer } from 'mobx-react';
import { type Instance } from 'mobx-state-tree';
import { Issue } from './store';

const IssueTitle = observer(({ issue }: { issue: Instance<typeof Issue> }) => (
    <span>{issue.title}</span>
));
```

MobX tracks the read of `issue.title`. A change to that field updates this component. You can pass the issue through props and read it in several observers without mounting more fetching hooks or keeping a second copy in React state. For derived state, such as a label built from two fields, an MST view can read those fields directly.

## Decide what a response tells you

An edit that returns issue 42 can update its title wherever it appears. It says nothing about whether issue 42 still belongs in an “open issues” list. When an edit changes membership, ordering, or a server-computed total, update that part explicitly or [invalidate the list](./mutations#refresh-list-membership).

Model lifetime is separate from freshness. Query results and references in the tree can keep models reachable. The client periodically collects unused models. Keep a reference in the tree for a model your UI needs to retain after its query goes away.
