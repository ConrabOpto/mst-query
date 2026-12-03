# Pagination

Paginated UIs typically either replace the current page (as in a table) or append new pages to an existing list (as in a "Load more" feed). mst-query supports both with query maps and infinite queries.

## Page-by-page pagination

For tables or discrete pages, use a regular `createQueryMap` and include the page number, filters, and sort order in `request`. Each combination gets its own cache entry, so navigating back to a previously visited page renders its cached data immediately while revalidating if stale.

## Infinite queries

For lists that append pages, use `createInfiniteQuery` (for a single hook) or `createInfiniteQueryMap` (for shared lists). Put filter parameters in `request`, the cursor or offset in `pagination`, and merge incoming pages in `onQueryMore`:

```ts
const Feed = createInfiniteQueryMap('Feed', {
    request: types.model({ state: types.string }),
    pagination: types.model({ offset: 0 }),
    data: types.model({ items: types.array(types.reference(Issue)) }),
    async endpoint({ request, pagination }) {
        const params = new URLSearchParams({
            state: request.state, offset: String(pagination.offset),
        });
        const response = await fetch('/api/issues?' + params);
        if (!response.ok) throw new Error('Could not load issues');
        return response.json(); // { items: [...] }
    },
    onQueryMore({ query, data }) {
        query.data?.items.push(...data.items);
    },
});
```

```tsx
const { data, queryMore, isFetchingMore } = useInfiniteQuery(issues.feed, {
    request: { state: 'open' },
    pagination: { offset: 0 },
});

<button disabled={!data || isFetchingMore} onClick={() =>
    queryMore({ pagination: { offset: data?.items.length ?? 0 } })
}>Load more</button>
```

On an infinite query map, the hook's `pagination` option only initializes the entry and subsequent pages are loaded via `queryMore`. On a singleton infinite query, you can either call `queryMore` or advance pages by changing the `pagination` option, though you cannot mix both for the same request.

## Refetching and ordering

Refetching an infinite query replaces the result with a single page rather than replaying every page loaded so far. If items can shift position between requests, use cursor-based pagination or deduplicate by ID inside `onQueryMore`. Entity fields remain shared across lists through MST references, while each list manages its own ordering.
