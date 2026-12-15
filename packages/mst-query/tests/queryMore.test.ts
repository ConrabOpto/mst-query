import { isStateTreeNode, types } from 'mobx-state-tree';
import { expect, test, vi } from 'vitest';
import { createInfiniteQuery, QueryClient } from '../src';

function setup() {
    const pages: { resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
    const endpoint = vi.fn(
        () =>
            new Promise<string>((resolve, reject) => {
                pages.push({ resolve, reject });
            }),
    );
    const merged: [number, number, string][] = [];
    const Search = createInfiniteQuery('Search', {
        data: types.string,
        request: types.model({ filter: 'all' }),
        pagination: types.model({ offset: types.number, first: 50 }),
        endpoint,
        onQueryMore({ pagination, request, data }) {
            expect(isStateTreeNode(pagination)).toBe(true);
            expect(request.filter).toBe('all');
            merged.push([pagination.offset, pagination.first, data]);
        },
    });
    const client = new QueryClient({
        RootStore: types.model({ search: types.optional(Search, {}) }),
    }).init();
    return { search: client.rootStore.search, pages, merged };
}

test('overlapping pages merge with their own normalized variables in completion order', async () => {
    const { search, pages, merged } = setup();
    const first = search.queryMore({ request: {}, pagination: { offset: 49 } });
    const second = search.queryMore({ pagination: { offset: 50, first: 25 } });
    pages[1].resolve('second');
    await second;
    pages[0].resolve('first');
    await first;
    expect(merged).toEqual([
        [50, 25, 'second'],
        [49, 50, 'first'],
    ]);
});

test('equivalent page callers share the result and merge once, even across another offset', async () => {
    const { search, pages, merged } = setup();
    const page = search.queryMore({ request: {}, pagination: { offset: 50 } });
    const duplicate = search.queryMore({
        request: { filter: 'all' },
        pagination: { offset: 50, first: 50 },
    });
    const other = search.queryMore({ pagination: { offset: 100 } });
    const again = search.queryMore({ pagination: { offset: 50 } });
    expect(pages).toHaveLength(2);
    pages[0].resolve('shared');
    for (const result of await Promise.all([page, duplicate, again])) {
        expect(result.data).toBe('shared');
    }
    expect(search.isFetchingMore).toBe(true);
    pages[1].resolve('other');
    await other;
    expect(merged).toEqual([
        [50, 50, 'shared'],
        [100, 50, 'other'],
    ]);
    expect(search.isFetchingMore).toBe(false);
});

test('a failed shared page releases its entry for a later attempt', async () => {
    const { search, pages, merged } = setup();
    const options = { request: {}, pagination: { offset: 50 } };
    const first = search.queryMore(options);
    const second = search.queryMore(options);
    expect(pages).toHaveLength(1);
    const error = new Error('page failed');
    pages[0].reject(error);
    expect((await first).error).toBe(error);
    expect((await second).error).toBe(error);
    expect(search.isFetchingMore).toBe(false);
    const retry = search.queryMore(options);
    pages[1].resolve('retry');
    await retry;
    expect(merged).toEqual([[50, 50, 'retry']]);
});

test('a canceled page cannot satisfy a new request for the same offset', async () => {
    const { search, pages, merged } = setup();
    const options = { request: {}, pagination: { offset: 50 } };
    const canceled = search.queryMore(options);
    search.abort();
    const current = search.queryMore(options);
    expect(pages).toHaveLength(2);
    pages[0].resolve('stale');
    pages[1].resolve('current');
    await Promise.all([canceled, current]);
    expect(merged).toEqual([[50, 50, 'current']]);
});
