# Server rendering

Fetch an issue on the server when you want the first response to include its data. Each incoming request needs its own initialized `QueryClient` so two users cannot share a root store.

## Wait for data before rendering

```tsx
// In a server component. RootStore is the model used by both environments.
const client = new QueryClient({ RootStore }).init();
await client.query(client.rootStore.issues.detail, { request: { id } });

return (
    <HydrationBoundary state={client.dehydrate()}>
        <IssueDetail id={id} />
    </HydrationBoundary>
);
```

Use a server-capable endpoint here, such as a service client or an absolute URL. On the browser side, mount the matching `QueryClientProvider` above the boundary. The boundary finds the query by its path and model type. For a map, it can create the matching request and scope entry. Components read it with the usual hooks.

## Stream a pending response

Start `client.query`, then immediately call `dehydrate()` and pass the state through a React server component boundary. Wrap the consumer in `Suspense` and read the data with `useSuspenseQuery`. Handle the imperative promise’s rejection as well. The pending promise in the dehydrated state carries the failure to the client.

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

Dehydration includes queries selected through `client.query`. Successful responses carry their raw result and timestamp. Pending ones carry a promise, so use a transport that supports React streaming. A plain JSON round trip cannot carry that promise. Loading another page of an infinite query clears its initial response from dehydration.

## Supply metadata on the client

Metadata such as a GraphQL document stays local. Supply it when the client hook or imperative query selects the same operation. The first matching use can associate that metadata with the hydrated response. Later refetches use it even when the initial hydrated result was fresh enough to skip a network call. [Working Next.js example](https://github.com/ConrabOpto/mst-query/tree/main/integrations/next)
