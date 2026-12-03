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
