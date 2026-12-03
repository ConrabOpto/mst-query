# API reference

Public exports grouped by area. Each entry links to its TypeScript signature generated from the library source, or you can browse [all exports](./api/).

## Store and client setup

| Export | Description |
| --- | --- |
| [createRootStore](./api/functions/createRootStore) | Registers model stores that participate in normalization. |
| [createModelStore](./api/functions/createModelStore) | Stores identified instances of a model type. |
| [QueryClient](./api/classes/QueryClient) | Owns the root store, default options, imperative fetching, and dehydration. |
| [createContext](./api/functions/createContext) | Creates a provider, store hooks, and a hydration boundary for a client. |

## Queries

| Query type | Definition | Hook |
| --- | --- | --- |
| Singleton query | [createQuery](./api/functions/createQuery) | [useQuery](./api/functions/useQuery) |
| Query map | [createQueryMap](./api/functions/createQueryMap) | [useQuery](./api/functions/useQuery) |
| Singleton infinite query | [createInfiniteQuery](./api/functions/createInfiniteQuery) | [useInfiniteQuery](./api/functions/useInfiniteQuery) |
| Infinite query map | [createInfiniteQueryMap](./api/functions/createInfiniteQueryMap) | [useInfiniteQuery](./api/functions/useInfiniteQuery) |

For component-scoped queries that don't live on a store, see [useVolatileQuery](./api/variables/useVolatileQuery). For imperative fetching outside React, see [QueryClient](./api/classes/QueryClient) and [QueryOptions](./api/type-aliases/QueryOptions).

## Mutations

Define mutations with [createMutation](./api/functions/createMutation) and invoke them from React with [useMutation](./api/functions/useMutation). See [onMutate](./api/functions/onMutate) for subscribing to mutation completions and [OptimisticRevertMode](./api/type-aliases/OptimisticRevertMode) for rollback modes.

## Suspense, hydration, and error boundaries

Use [useSuspenseQuery](./api/functions/useSuspenseQuery) or [useSuspenseInfiniteQuery](./api/functions/useSuspenseInfiniteQuery) with React Suspense, [HydrationBoundary](./api/variables/HydrationBoundary) to apply server-dehydrated state, and [QueryErrorResetBoundary](./api/functions/QueryErrorResetBoundary) or [useQueryErrorResetBoundary](./api/functions/useQueryErrorResetBoundary) to coordinate error recovery.

## AI agents

Machine-readable Markdown exports are published alongside the site for coding agents and LLM tools:

- [llms.txt](/llms.txt){target="_blank"}: Structured index of all guides, migration notes, and API exports.
- [llms-full.txt](/llms-full.txt){target="_blank"}: Full documentation and generated API reference in a single Markdown file.
- **Per-page Markdown**: Replace `.html` with `.md` on any page URL (or append `index.md` for directory URLs) to fetch its raw Markdown source.
