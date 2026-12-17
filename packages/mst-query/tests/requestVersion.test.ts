import { autorun } from 'mobx';
import { getSnapshot, types } from 'mobx-state-tree';
import { expect, test } from 'vitest';
import { createInfiniteQuery, createQuery, createRootStore, QueryClient } from '../src';

test('requestVersion tracks changes to the request independently of pagination', async () => {
    const Search = createInfiniteQuery('Search', {
        request: types.model({ filter: 'a' }),
        pagination: types.number,
        endpoint: async () => 'ok',
        onQueryMore() {},
    });
    const RootStore = createRootStore({ search: types.optional(Search, {}) });
    const { search } = new QueryClient({ RootStore }).init().rootStore;
    const versions: number[] = [];
    const stop = autorun(() => versions.push(search.requestVersion));

    await search.query({ request: {}, pagination: 1 });
    expect(search.requestVersion).toBe(1);
    await search.queryMore({ pagination: 2 });
    await search.refetch();
    await search.query({ request: { filter: 'a' }, pagination: 1, meta: { refresh: true } });
    expect(search.requestVersion).toBe(1);
    await search.query({ request: { filter: 'b' } });
    await search.query({ request: {} });

    stop();
    expect(versions).toEqual([0, 1, 2, 3]);
    expect(getSnapshot(search)).not.toHaveProperty('requestVersion');
});

test('a query exposes the new version before its response arrives', async () => {
    const Item = createQuery('Item', { request: types.string, endpoint: async () => 'ok' });
    const RootStore = createRootStore({ item: types.optional(Item, {}) });
    const { item } = new QueryClient({ RootStore }).init().rootStore;

    expect(item.requestVersion).toBe(0);
    const pending = item.query({ request: 'a' });
    expect(item.requestVersion).toBe(1);
    await pending;
    await item.refetch();
    expect(item.requestVersion).toBe(1);

    item.abort();
    expect(item.variables.request).toBeUndefined();
    expect(item.requestVersion).toBe(2);
    item.abort();
    expect(item.requestVersion).toBe(2);
});
