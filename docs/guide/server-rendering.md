# Server rendering

To include fetched data in the initial server response, create and initialize a fresh `QueryClient` per incoming request so concurrent requests never share a root store.

## Client provider setup

Mount a `QueryClientProvider` above your `HydrationBoundary`. Create a fresh client per request on the server and reuse a single client in the browser:

```tsx
'use client';
import { useState, type ReactNode } from 'react';
import { QueryClient, createContext } from 'mst-query';
import { RootStore } from './models';

const makeQueryClient = () =>
    new QueryClient({ RootStore, queryOptions: { staleTime: 60_000 } });

let browserQueryClient: QueryClient<typeof RootStore> | undefined;

function getQueryClient() {
    if (typeof window === 'undefined') {
        return makeQueryClient();
    }
    return (browserQueryClient ??= makeQueryClient());
}

export const { QueryClientProvider, useRootStore } = createContext(makeQueryClient());

export function Providers({ children }: { children: ReactNode }) {
    const [queryClient] = useState(getQueryClient);
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
```

## Prefetching on the server

Await `client.query(...)` in a Server Component, then pass `client.dehydrate()` to `HydrationBoundary`:

```tsx
// In a Server Component. RootStore is shared between server and client.
const client = new QueryClient({ RootStore }).init();
await client.query(client.rootStore.issues.detail, { request: { id } });

return (
    <HydrationBoundary state={client.dehydrate()}>
        <IssueDetail id={id} />
    </HydrationBoundary>
);
```

Endpoints called during SSR must work in the server environment (for example, using a service client or an absolute URL). Hydration matches each query by its tree path and model type, creating the matching request and scope entry automatically for query maps, and client components read the hydrated data with the usual hooks.

## Streaming with Suspense

To stream a query without blocking the initial HTML response, start `client.query(...)` without awaiting it, pass `client.dehydrate()` across the React Server Component boundary immediately, and read the query with `useSuspenseQuery` inside `<Suspense>`:

```tsx
void client.query(client.rootStore.issues.detail, { request: { id } })
    .catch(reportServerError);

return (
    <HydrationBoundary state={client.dehydrate()}>
        <Suspense fallback={<p>Loading issue…</p>}>
            <IssueDetailWithSuspense id={id} />
        </Suspense>
    </HydrationBoundary>
);
```

Attach a `.catch(...)` handler on the server to avoid unhandled rejections; the pending promise in the dehydrated state still forwards errors to the client.

`dehydrate()` includes queries started through `client.query`. Resolved queries carry their raw response and timestamp, while in-flight queries carry a promise and therefore require a React streaming transport rather than plain JSON serialization. Loading additional pages on an infinite query clears its initial response from dehydration.

## Client metadata

Non-serializable metadata, such as a GraphQL document or client-side fetcher, is not sent from the server. Pass it in the client hook or imperative query call; the first matching call attaches the metadata to the hydrated entry so subsequent refetches have it even if the initial hydrated data was fresh enough to skip a network request:

```tsx
// Query definition using meta:
const IssueQuery = createQuery('IssueQuery', {
    request: types.model({ id: types.string }),
    data: types.reference(Issue),
    endpoint: ({ request, meta }) => meta.client.request(meta.document, { id: request.id }),
});

// Server: prefetch with server client
await client.query(client.rootStore.issues.detail, {
    request: { id },
    meta: { client: serverGqlClient, document: ISSUE_QUERY },
});

// Client: supply browser metadata on the matching hook
const { data, refetch } = useQuery(issues.detail, {
    request: { id },
    meta: { client: browserGqlClient, document: ISSUE_QUERY },
});
```

See the [Next.js integration example](https://github.com/ConrabOpto/mst-query/tree/main/integrations/next) for a full setup.
