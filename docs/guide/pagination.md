# Pagination

First decide what the user sees when another page arrives. A table usually replaces page one with page two. A “load more” button usually keeps the first page and appends the second.

## Replace a page

Use a regular query map and include the page number, filters, and sort order in the request. Each distinct request then has its own entry. Returning to a previous page can show its existing data while the app checks freshness.

## Append a page

Use `createInfiniteQuery` for a list owned by one hook or `createInfiniteQueryMap` for shared lists. Put the filter in `request` and the cursor or offset in `pagination`. Tell mst-query how to combine a page with the current data.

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

On a map, the hook’s pagination option initializes the entry. Advance it with `queryMore`. On a singleton, you can instead drive pagination by changing the hook option. Pick one mechanism per request.

## Decide what a refresh means

A refetch replaces the result with a single page. It does not replay the entire page history. If the server can reorder rows between requests, use its cursor or deduplicate by ID when merging pages. An issue’s identity is shared across lists, but the order of the references is specific to each list.
