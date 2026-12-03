# mst-query

mst-query is a query and caching library for [MobX-State-Tree](https://mobx-state-tree.js.org/). Queries track request state (loading, freshness, retries, and pagination) while fetched entities live in MST model stores. When an entity changes after a refetch or mutation, every screen referencing it updates automatically.

## Getting started

Start with the [quick start](/guide/first-query) to set up a store, fetch an issue, and render it in React. These docs cover the **v5 alpha** on `main`; if you are upgrading from v4, see the [migration guide](/migration).

## How it works

1. **Fetch**: A query defines a request model, a data type, and an `endpoint` function. It works with REST, GraphQL, or any async client.
2. **Normalize**: Models with a `types.identifier` are merged into their model store, and queries store MST references to those instances rather than separate copies. See [Models and references](/guide/models).
3. **Observe**: MobX tracks which observable fields each `observer` component reads during render, so only the components reading a changed field re-render.

## Guides

| Guide | Topics |
| --- | --- |
| [Models and references](/guide/models) | Normalized model stores, references, and garbage collection |
| [Sharing queries](/guide/sharing) | Singleton queries, query maps, imperative fetching, and cache expiration |
| [Freshness and errors](/guide/freshness) | Status flags, `staleTime`, refetching, retries, and Suspense error boundaries |
| [Mutations](/guide/mutations) | Writing changes, invalidating lists, and optimistic updates |
| [Pagination](/guide/pagination) | Page-by-page queries and infinite lists |
| [Imperative API](/guide/imperative) | Calling `query` and `mutate` on MST stores, `client.query`, and `getQueries` |
| [Server rendering](/guide/server-rendering) | Server prefetching, streaming with Suspense, and hydration |

If you are coming from TanStack Query, see [Coming from React Query](/guide/react-query). For full TypeScript signatures, browse the [API reference](/reference/).
