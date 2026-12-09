import * as React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { observer } from 'mobx-react';
import { types } from 'mobx-state-tree';
import { createInfiniteQuery, QueryClient, useInfiniteQuery } from '../src';
import { createContext } from '../src/QueryClientProvider';

afterEach(cleanup);

test('refetch refreshes the accumulated range unless given explicit pagination', async () => {
    const endpoint = vi.fn(async ({ pagination: { offset, limit } }) => ({
        items: Array.from({ length: limit }, (_, index) => offset + index),
    }));
    const Search = createInfiniteQuery('Search', {
        data: types.model({ items: types.array(types.number) }),
        request: types.model({ filter: types.string }),
        pagination: types.model({ offset: types.number, limit: types.number }),
        endpoint,
        getRefetchPagination: ({ data }) => ({ offset: 0, limit: data?.items.length || 2 }),
        onQueryMore: ({ data, query }) => query.data?.items.push(...data.items),
    });
    const client = new QueryClient({
        RootStore: types.model({ search: types.optional(Search, {}) }),
    }).init();
    const search = client.rootStore.search;
    await search.query({ request: { filter: 'a' }, pagination: { offset: 0, limit: 2 } });
    await search.queryMore({ pagination: { offset: 2, limit: 2 } });
    await search.refetch();
    expect(endpoint.mock.lastCall?.[0]).toMatchObject({
        request: { filter: 'a' },
        pagination: { offset: 0, limit: 4 },
    });
    expect(search.data?.items.slice()).toEqual([0, 1, 2, 3]);
    await search.refetch({ pagination: { offset: 1, limit: 3 } });
    expect(search.data?.items.slice()).toEqual([1, 2, 3]);
    await search.refetch({ request: { filter: 'b' } });
    expect(search.data?.items.slice()).toEqual([0, 1]);
});

test('a changed request is pending on its first render and fetching more keeps current rows usable', async () => {
    let finish!: (value: string) => void;
    const Search = createInfiniteQuery('Search', {
        data: types.string,
        request: types.model({ filter: types.string }),
        endpoint: () =>
            new Promise<string>((resolve) => {
                finish = resolve;
            }),
    });
    const client = new QueryClient({
        RootStore: types.model({ search: types.optional(Search, {}) }),
    }).init();
    const { QueryClientProvider } = createContext(client);
    const search = client.rootStore.search;
    const renders: Array<[string, string | null, boolean, boolean]> = [];
    const Probe = observer(({ filter, enabled }: { filter: string; enabled: boolean }) => {
        const { data, isLoading, isFetchingMore } = useInfiniteQuery(search, {
            request: { filter },
            enabled,
        });
        renders.push([filter, data, isLoading, isFetchingMore]);
        return null;
    });
    const view = (filter: string, enabled = true) => (
        <QueryClientProvider>
            <Probe filter={filter} enabled={enabled} />
        </QueryClientProvider>
    );
    const mounted = render(view('a'));
    await act(async () => finish('first'));
    expect(renders.at(-1)).toEqual(['a', 'first', false, false]);
    mounted.rerender(view('disabled', false));
    expect(renders.at(-1)).toEqual(['disabled', 'first', false, false]);
    mounted.rerender(view('a'));
    act(() => {
        void search.queryMore({ pagination: { offset: 2 } });
    });
    expect(renders.at(-1)).toEqual(['a', 'first', false, true]);
    expect(search.isLoading).toBe(true);
    const finishOldPage = finish;
    mounted.rerender(view('b'));
    expect(renders.find(([filter]) => filter === 'b')).toEqual(['b', 'first', true, true]);
    expect(renders.at(-1)).toEqual(['b', null, true, true]);
    await act(async () => finishOldPage('old page'));
    expect(renders.at(-1)).toEqual(['b', null, true, false]);
    await act(async () => finish('second'));
    expect(renders.at(-1)).toEqual(['b', 'second', false, false]);
});

test('only a refresh with data for the current filter is a background refetch', async () => {
    let finish!: (value: string) => void;
    const Search = createInfiniteQuery('Search', {
        data: types.string,
        request: types.model({ filter: types.string }),
        endpoint: () =>
            new Promise<string>((resolve) => {
                finish = resolve;
            }),
    });
    const client = new QueryClient({
        RootStore: types.model({ search: types.optional(Search, {}) }),
    }).init();
    const { QueryClientProvider } = createContext(client);
    const search = client.rootStore.search;
    const renders: Array<{ data: string | null; isLoading: boolean; isRefetching: boolean }> = [];
    const Probe = observer(({ filter }: { filter?: string }) => {
        const { data, isLoading, isRefetching } = useInfiniteQuery(search, {
            request: filter === undefined ? undefined : { filter },
        });
        renders.push({ data, isLoading, isRefetching });
        return null;
    });
    const view = (filter?: string) => (
        <QueryClientProvider>
            <Probe filter={filter} />
        </QueryClientProvider>
    );

    const mounted = render(view('a'));
    expect(renders.at(-1)).toEqual({ data: null, isLoading: true, isRefetching: false });
    await act(async () => finish('A'));
    act(() => {
        void search.refetch();
    });
    expect(renders.at(-1)).toEqual({ data: 'A', isLoading: false, isRefetching: true });

    const finishRefresh = finish;
    const firstRenderOfB = renders.length;
    mounted.rerender(view('b'));
    expect(renders[firstRenderOfB]).toEqual({ data: 'A', isLoading: true, isRefetching: false });
    await act(async () => finishRefresh('stale A'));
    expect(renders.at(-1)).toEqual({ data: null, isLoading: true, isRefetching: false });
    await act(async () => finish('B'));
    expect(renders.at(-1)).toEqual({ data: 'B', isLoading: false, isRefetching: false });

    // Imperative refetch can also change the filter, without clearing the previous data.
    mounted.rerender(view());
    act(() => {
        void search.refetch({ request: { filter: 'c' } });
    });
    expect(renders.at(-1)).toEqual({ data: 'B', isLoading: true, isRefetching: false });
    await act(async () => finish('C'));
    expect(renders.at(-1)).toEqual({ data: 'C', isLoading: false, isRefetching: false });
});
