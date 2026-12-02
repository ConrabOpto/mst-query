# API reference

Choose the operation you’re implementing. Each entry links to the signature generated from the public TypeScript source in the same build as these guides.

## Set up the tree

| Export | Use it to |
| --- | --- |
| [createRootStore](./api/functions/createRootStore) | Register the stores that participate in normalization. |
| [createModelStore](./api/functions/createModelStore) | Keep identified instances of one model type. |
| [QueryClient](./api/classes/QueryClient) | Own the root store, configure defaults, fetch imperatively, and transfer server results. |
| [createContext](./api/functions/createContext) | Get the provider and hooks for a client. |

## Fetch and display data

| Kind of query | Define it | Read it in React |
| --- | --- | --- |
| One current request | [createQuery](./api/functions/createQuery) | [useQuery](./api/functions/useQuery) |
| One entry per request and scope | [createQueryMap](./api/functions/createQueryMap) | [useQuery](./api/functions/useQuery) |
| One paginated list | [createInfiniteQuery](./api/functions/createInfiniteQuery) | [useInfiniteQuery](./api/functions/useInfiniteQuery) |
| Shared paginated lists | [createInfiniteQueryMap](./api/functions/createInfiniteQueryMap) | [useInfiniteQuery](./api/functions/useInfiniteQuery) |

Use [useVolatileQuery](./api/variables/useVolatileQuery) for a component-owned query. For an imperative call, see [QueryClient](./api/classes/QueryClient) and its [QueryOptions](./api/type-aliases/QueryOptions).

## Save changes

[createMutation](./api/functions/createMutation) defines the operation. [useMutation](./api/functions/useMutation) returns a function to run it and its observable status. See [onMutate](./api/functions/onMutate) for subscribing to mutations and [OptimisticRevertMode](./api/type-aliases/OptimisticRevertMode) for rollback behavior.

## Render with Suspense

Read with [useSuspenseQuery](./api/functions/useSuspenseQuery) or [useSuspenseInfiniteQuery](./api/functions/useSuspenseInfiniteQuery). [HydrationBoundary](./api/variables/HydrationBoundary) applies server state. [QueryErrorResetBoundary](./api/functions/QueryErrorResetBoundary) and [useQueryErrorResetBoundary](./api/functions/useQueryErrorResetBoundary) coordinate error recovery.

[Browse all exported functions, classes and types](./api/).
