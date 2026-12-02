# Your first query

Build a screen that loads issue 42 and displays its title. You’ll need an endpoint that answers `GET /api/issues/42` with JSON like `{"id":"42","title":"Fix the sidebar"}`.

## Install the v5 alpha

These docs follow v5 on `main`. To try this source version alongside an existing React app, build a tarball from the repository with Node 24.

```sh
git clone https://github.com/ConrabOpto/mst-query.git
cd mst-query/packages/mst-query
npm ci
npm pack
```

From your app, install the tarball printed by `npm pack` and the matching peers. Adjust the path to your checkout.

```sh
npm install ../mst-query/packages/mst-query/mst-query-5.0.0-alpha.0.tgz mobx@7 mobx-state-tree@9 mobx-react@10 react@19 react-dom@19
```

## Describe an issue and how to fetch it

Create `store.ts`. The request contains the issue ID. The endpoint receives that request and an abort signal. Check the HTTP status yourself because `fetch` resolves for responses such as 404.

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

`Issues` has two jobs here. Its `models` map holds issues by ID. Its `detail` query keeps the current request, its status, and a reference to the issue it fetched.

## Read the result

In `App.tsx`, wrap the component that reads the title in `observer`. The provider initializes the client and gives the component access to the root store.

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

On the first render, the component shows the loading message. When the request succeeds, `data` and `issues.models.get('42')` point to the same issue. A later refresh can fail while the last title is still on screen.

## Try changing the request

Change the `id` prop to another issue. The same query instance now tracks that request. To display both detail screens at once, give each screen its own query instance or [use a query map](./sharing).
