# Pagination

Paginated UIs typically either replace the current page (as in a table) or append new pages to an existing list (as in a "Load more" feed). mst-query supports both with query maps and infinite queries.

## Page-by-page pagination

For tables or discrete pages, use a regular `createQueryMap` and include the page number, filters, and sort order in `request`. Each combination gets its own cache entry, so navigating back to a previously visited page renders its cached data immediately while revalidating if stale:

```ts
const IssuePageMap = createQueryMap('IssuePageMap', {
    request: types.model({
        state: types.string,
        page: types.number,
    }),
    data: types.model({
        items: types.array(types.reference(Issue)),
        hasNextPage: types.boolean,
    }),
    async endpoint({ request, signal }) {
        const params = new URLSearchParams({
            state: request.state,
            page: String(request.page),
        });
        const response = await fetch('/api/issues?' + params, { signal });
        if (!response.ok) throw new Error('Could not load issues');
        return response.json();
    },
});
```

Pass `placeholderData: (previousData) => previousData` to keep the previous page visible while the next page loads:

```tsx
const IssueTable = observer(({ state }: { state: string }) => {
    const { issues } = useRootStore();
    const [page, setPage] = useState(1);

    const { data, isFetching } = useQuery(issues.pages, {
        request: { state, page },
        placeholderData: (prev) => prev,
    });

    return (
        <div>
            <ul>
                {data?.items.map((issue) => (
                    <li key={issue.id}>{issue.title}</li>
                ))}
            </ul>
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
                Previous
            </button>
            <button
                disabled={!data?.hasNextPage || isFetching}
                onClick={() => setPage((p) => p + 1)}
            >
                Next
            </button>
        </div>
    );
});
```

## Infinite queries

For lists that append pages, use `createInfiniteQuery` (for a single hook) or `createInfiniteQueryMap` (for shared lists). Put filter parameters in `request`, the cursor or offset in `pagination`, and merge incoming pages in `onQueryMore`:

```ts
const Feed = createInfiniteQueryMap('Feed', {
    request: types.model({ state: types.string }),
    pagination: types.model({ offset: 0 }),
    data: types.model({ items: types.array(types.reference(Issue)) }),
    async endpoint({ request, pagination, signal }) {
        const params = new URLSearchParams({
            state: request.state,
            offset: String(pagination.offset),
        });
        const response = await fetch('/api/issues?' + params, { signal });
        if (!response.ok) throw new Error('Could not load issues');
        return response.json(); // { items: [...] }
    },
    onQueryMore({ query, data }) {
        query.data?.items.push(...data.items);
    },
});
```

```tsx
const IssueFeed = observer(({ state }: { state: string }) => {
    const { issues } = useRootStore();
    const { data, queryMore, isFetchingMore } = useInfiniteQuery(issues.feed, {
        request: { state },
        pagination: { offset: 0 },
    });

    return (
        <div>
            <ul>
                {data?.items.map((issue) => (
                    <li key={issue.id}>{issue.title}</li>
                ))}
            </ul>
            <button
                disabled={!data || isFetchingMore}
                onClick={() => queryMore({ pagination: { offset: data?.items.length ?? 0 } })}
            >
                {isFetchingMore ? 'Loading…' : 'Load more'}
            </button>
        </div>
    );
});
```

On an infinite query map, the hook's `pagination` option only initializes the entry and subsequent pages are loaded via `queryMore`. On a singleton infinite query, you can either call `queryMore` or advance pages by changing the `pagination` option, though you cannot mix both for the same request.

## Refetching and ordering

Refetching an infinite query replaces the result with a single page rather than replaying every page loaded so far. If items can shift position between requests, use cursor-based pagination or deduplicate by ID inside `onQueryMore`:

```ts
onQueryMore({ query, data }) {
    if (!query.data) return;
    const seen = new Set(query.data.items.map((item) => item.id));
    for (const item of data.items) {
        if (!seen.has(item.id)) {
            query.data.items.push(item);
        }
    }
}
```

Entity fields remain shared across lists through MST references, while each list manages its own ordering.
