# Server rendering

To include fetched data in the initial server response, create and initialize a fresh `QueryClient` per incoming request so concurrent requests never share a root store.

## Prefetching on the server

Await `client.query(...)` on the server, then pass `client.dehydrate()` to `HydrationBoundary`:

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

Endpoints called during SSR must work in the server environment (for example, using a service client or an absolute URL). On the client, mount `QueryClientProvider` above `HydrationBoundary`. Hydration matches each query by its tree path and model type, creating the matching request and scope entry automatically for query maps, and client components read the hydrated data with the usual hooks.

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

Non-serializable metadata, such as a GraphQL document, is not sent from the server. Pass it in the client hook or imperative query call; the first matching call attaches the metadata to the hydrated entry so subsequent refetches have it even if the initial hydrated data was fresh enough to skip a network request. See the [Next.js integration example](https://github.com/ConrabOpto/mst-query/tree/main/integrations/next) for a full setup.
