# mst-query

Query library for [mobx-state-tree](https://mobx-state-tree.js.org/).

<a href="https://github.com/ConrabOpto/mst-query/actions/workflows/unit-tests.yml">
  <img src="https://github.com/ConrabOpto/mst-query/actions/workflows/unit-tests.yml/badge.svg" />
</a>
<a href="https://bundlephobia.com/package/mst-query" target="_parent">
  <img alt="" src="https://badgen.net/bundlephobia/minzip/mst-query@latest" />
</a>

## Documentation

Read the full v5 guides and API reference at **[conrabopto.github.io/mst-query](https://conrabopto.github.io/mst-query/)**:

- [Quick start](https://conrabopto.github.io/mst-query/guide/first-query)
- [Coming from React Query](https://conrabopto.github.io/mst-query/guide/react-query)
- [Models and references](https://conrabopto.github.io/mst-query/guide/models)
- [Sharing queries](https://conrabopto.github.io/mst-query/guide/sharing)
- [Freshness and errors](https://conrabopto.github.io/mst-query/guide/freshness)
- [Mutations](https://conrabopto.github.io/mst-query/guide/mutations)
- [Pagination](https://conrabopto.github.io/mst-query/guide/pagination)
- [Imperative API](https://conrabopto.github.io/mst-query/guide/imperative)
- [Server rendering](https://conrabopto.github.io/mst-query/guide/server-rendering)
- [API reference](https://conrabopto.github.io/mst-query/reference/)
- [Migrating from v4 to v5](https://conrabopto.github.io/mst-query/migration) (also in [MIGRATION.md](MIGRATION.md))

For AI coding agents and LLM tools, see [llms.txt](https://conrabopto.github.io/mst-query/llms.txt) and [llms-full.txt](https://conrabopto.github.io/mst-query/llms-full.txt).

## Features

- Automatic normalization into MST model stores
- Automatic garbage collection
- Request-keyed query maps and scopes
- Infinite scroll and page-by-page pagination
- Optimistic mutations with configurable rollback
- Suspense, error boundaries, and React Server Components streaming
- Request argument type validation and request cancellation
- GraphQL schema model generator (`npx mst-query-generator schema.graphql`)

## Basic usage

```ts
import { types } from 'mobx-state-tree';
import { createQuery } from 'mst-query';

const MessageQuery = createQuery('MessageQuery', {
    data: types.reference(MessageModel),
    request: types.model({ id: types.string }),
    async endpoint({ request, signal }) {
        const res = await fetch(`/api/messages/${encodeURIComponent(request.id)}`, { signal });
        if (!res.ok) throw new Error(`Could not load message (${res.status})`);
        return res.json();
    },
});
```

```tsx
import { observer } from 'mobx-react';
import { useQuery } from 'mst-query';

const MessageView = observer(({ id }: { id: string }) => {
    const { messageStore } = useRootStore();
    const { data, error, isLoading } = useQuery(messageStore.messageQuery, {
        request: { id },
    });

    if (isLoading) return <div>Loading...</div>;
    if (!data) return <div>{error ? String(error) : 'Message unavailable'}</div>;
    return <div>{data.message}</div>;
});
```

## Examples

- [Basic](https://codesandbox.io/p/devbox/mst-query-basic-example-nk49ds?file=%2Fsrc%2Findex.tsx)
- [Table Filters](https://codesandbox.io/p/devbox/mst-query-table-filters-example-2j3h3v?file=%2Fsrc%2Findex.tsx%3A18%2C26)
- [Next.js Server Components and streaming](integrations/next)
