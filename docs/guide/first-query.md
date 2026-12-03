# Quick start

This walkthrough fetches issue `42` from `GET /api/issues/42` (returning JSON such as `{"id":"42","title":"Fix the sidebar"}`), stores it in MobX-State-Tree, and renders it in React.

## Installation

These docs follow v5 on `main`. To test this version in an existing React app, pack a local tarball from the repository using Node 24:

```sh
git clone https://github.com/ConrabOpto/mst-query.git
cd mst-query/packages/mst-query
npm ci
npm pack
```

Then install the generated tarball and the v5 peer dependencies in your app (adjusting the path to your checkout):

```sh
npm install ../mst-query/packages/mst-query/mst-query-5.0.0-alpha.0.tgz mobx@7 mobx-state-tree@9 mobx-react@10 react@19 react-dom@19
```

## Store and query setup

Create `store.ts` with an `Issue` model, a query that fetches an issue by ID, a model store to hold normalized issues, and a `QueryClient`. Because `fetch` does not reject on HTTP error statuses like `404`, check `response.ok` in the endpoint and throw on failure.

```ts
import { types } from 'mobx-state-tree';
import {
    createContext, createModelStore, createQuery, createRootStore, QueryClient,
} from 'mst-query';

export const Issue = types.model('Issue', {
    id: types.identifier,
    title: types.string,
});

const IssueQuery = createQuery('IssueQuery', {
    request: types.model({ id: types.string }),
    data: types.reference(Issue),
    async endpoint({ request, signal }) {
        const response = await fetch('/api/issues/' + encodeURIComponent(request.id), { signal });
        if (!response.ok) throw new Error('Could not load issue (' + response.status + ')');
        return response.json();
    },
});

const Issues = createModelStore('Issues', Issue).props({
    detail: types.optional(IssueQuery, {}),
});

const RootStore = createRootStore({ issues: types.optional(Issues, {}) });
export const client = new QueryClient({ RootStore });
export const { QueryClientProvider, useRootStore } = createContext(client);
```

Here, `Issues` holds normalized `Issue` instances in its `models` map, while `detail` tracks the current request, loading and error status, and a reference to the fetched issue.

## Reading a query in React

In `App.tsx`, mount `QueryClientProvider` at the root and wrap any component that reads query or model fields in `observer`:

```tsx
import { observer } from 'mobx-react';
import { useQuery } from 'mst-query';
import { QueryClientProvider, useRootStore } from './store';

const IssueDetail = observer(({ id }: { id: string }) => {
    const { issues } = useRootStore();
    const { data, error, isLoading } = useQuery(issues.detail, { request: { id } });

    if (isLoading) return <p>Loading issue…</p>;
    if (!data) return <p>{error ? String(error) : 'Issue unavailable'}</p>;
    return <>
        <h1>{data.title}</h1>
        {error && <p>Couldn’t refresh this issue.</p>}
    </>;
});

export default function App() {
    return <QueryClientProvider><IssueDetail id="42" /></QueryClientProvider>;
}
```

On the initial render, `isLoading` is `true` while the first request runs. Once it resolves, `data` and `issues.models.get('42')` point to the same MST model instance. If a later background refresh fails, the previous `data` stays available alongside `error`, so the component can keep rendering the last title.

## Changing the request

Passing a different `id` prop updates the request tracked by `issues.detail`. If you need to render two different issues at the same time, give each screen its own query instance or switch to a [query map](./sharing).
