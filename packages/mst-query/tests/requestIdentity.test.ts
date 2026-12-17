import { autorun } from 'mobx';
import { getSnapshot, types } from 'mobx-state-tree';
import { expect, test } from 'vitest';
import {
    createInfiniteQuery,
    createQuery,
    createQueryMap,
    createRootStore,
    QueryClient,
} from '../src';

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
    const keys: string[] = [];
    const stop = autorun(() => {
        versions.push(search.requestVersion);
        keys.push(search.requestKey);
    });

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
    expect(keys[1]).not.toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[3]).toBe(keys[1]);
    expect(getSnapshot(search)).not.toHaveProperty('requestKey');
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
});

test('aborting only advances the version when it restores a different request', async () => {
    const Item = createQuery('Item', { request: types.string, endpoint: async () => 'ok' });
    const RootStore = createRootStore({ item: types.optional(Item, {}) });
    const { item } = new QueryClient({ RootStore }).init().rootStore;
    await item.query({ request: 'a' });
    const key = item.requestKey;
    const refresh = item.refetch();
    item.abort();
    await refresh;
    expect(item.requestVersion).toBe(1);

    const change = item.query({ request: 'b' });
    item.abort();
    await change;
    expect(item.requestKey).toBe(key);
    expect(item.requestVersion).toBe(3);
});

test('singleton keys ignore nested property order and are only computed on demand', async () => {
    const Search = createQuery('Search', { request: types.frozen(), endpoint: async () => 'ok' });
    const RootStore = createRootStore({ search: types.optional(Search, {}) });
    const { search } = new QueryClient({ RootStore }).init().rootStore;

    await search.query({ request: { filter: { a: 1, b: 2 } } });
    const key = search.requestKey;
    await search.query({ request: { filter: { b: 2, a: 1 } } });
    expect(search.requestKey).toBe(key);
    expect(search.requestVersion).toBe(1);

    const circular = { self: {} };
    circular.self = circular;
    await search.query({ request: circular });
    expect(search.requestVersion).toBe(2);
    expect(() => search.requestKey).toThrow('cycles');
});

test('map entries expose the stored key including scope and custom request identity', () => {
    const Items = createQueryMap('Items', {
        request: types.model({ id: types.string, label: '' }),
        requestKey: ({ id }) => id,
        cacheTime: Infinity,
    });
    const RootStore = createRootStore({ items: types.optional(Items, {}) });
    const { items } = new QueryClient({ RootStore }).init().rootStore;
    const first = items.getOrCreate({ request: { id: 'a' } });
    const second = items.getOrCreate({ request: { id: 'a', label: 'new' } });
    const scoped = items.getOrCreate({ request: { id: 'a' }, scope: 'other' });

    expect(first.requestKey).toBe(second.requestKey);
    expect(items.entries.get(first.requestKey)).toBe(first);
    expect(scoped.requestKey).not.toBe(first.requestKey);
    expect(scoped.requestVersion).toBe(0);
});
