import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from './browser-client';

describe('MySQL compatibility realtime polling', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reads every page and emits only actual inserts, updates, and deletes', async () => {
    vi.useFakeTimers();

    const initialRows = Array.from({ length: 1001 }, (_, index) => ({
      id: String(index).padStart(4, '0'),
      status: 'old',
    }));
    const changedRows = initialRows.slice(1);
    changedRows[0] = { ...changedRows[0], status: 'updated' };
    changedRows.push({ id: '1001', status: 'new' });

    let scan = 0;
    const requests: {
      table: string;
      filters: { column: string; value: string }[];
      order: { column: string; ascending: boolean }[];
    }[] = [];
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body)) as {
          table: string;
          filters: { column: string; value: string }[];
          order: { column: string; ascending: boolean }[];
        };
        requests.push(request);
        const cursor = request.filters[0]?.value;
        if (!cursor) scan += 1;
        const source = scan === 1 ? initialRows : changedRows;
        return Response.json({
          data: source.filter((row) => !cursor || row.id > cursor).slice(0, 1000),
        });
      },
    );
    vi.stubGlobal('fetch', fetchMock);

    const events: {
      eventType: string;
      new: unknown;
      old: Record<string, unknown>;
    }[] = [];
    const channel = createClient()
      .channel('test')
      .on('postgres_changes', { table: 'messages' }, (event) => {
        events.push(event);
      })
      .subscribe();

    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toEqual([]);

    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toHaveLength(3);
    expect(events.map(({ eventType }) => eventType)).toEqual([
      'UPDATE',
      'INSERT',
      'DELETE',
    ]);
    expect(events[0].new).toEqual({ id: '0001', status: 'updated' });
    expect(events[1].new).toEqual({ id: '1001', status: 'new' });
    expect(events[2].old).toEqual({ id: '0000', status: 'old' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(requests.map(({ filters, order }) => ({
      filterColumn: filters[0]?.column,
      orderColumn: order[0].column,
      ascending: order[0].ascending,
    }))).toEqual([
      { filterColumn: undefined, orderColumn: 'id', ascending: true },
      { filterColumn: 'id', orderColumn: 'id', ascending: true },
      { filterColumn: undefined, orderColumn: 'id', ascending: true },
      { filterColumn: 'id', orderColumn: 'id', ascending: true },
    ]);

    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    await channel.unsubscribe();
  });

  it('uses user_id to order, paginate, and key member presence rows', async () => {
    vi.useFakeTimers();

    const initialRows = Array.from({ length: 1001 }, (_, index) => ({
      user_id: String(index).padStart(4, '0'),
      status: 'online',
    }));
    const changedRows = initialRows.slice(1);
    changedRows[0] = { ...changedRows[0], status: 'away' };
    changedRows.push({ user_id: '1001', status: 'online' });

    let scan = 0;
    const requests: {
      table: string;
      filters: { column: string; value: string }[];
      order: { column: string; ascending: boolean }[];
    }[] = [];
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body)) as {
          table: string;
          filters: { column: string; value: string }[];
          order: { column: string; ascending: boolean }[];
        };
        requests.push(request);
        const cursor = request.filters[0]?.value;
        if (!cursor) scan += 1;
        const source = scan === 1 ? initialRows : changedRows;
        return Response.json({
          data: source
            .filter((row) => !cursor || row.user_id > cursor)
            .slice(0, 1000),
        });
      },
    );
    vi.stubGlobal('fetch', fetchMock);

    const events: {
      eventType: string;
      new: unknown;
      old: Record<string, unknown>;
    }[] = [];
    const channel = createClient()
      .channel('presence-test')
      .on('postgres_changes', { table: 'member_presence' }, (event) => {
        events.push(event);
      })
      .subscribe();

    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toEqual([]);

    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toHaveLength(3);
    expect(events.map(({ eventType }) => eventType)).toEqual([
      'UPDATE',
      'INSERT',
      'DELETE',
    ]);
    expect(events[0].new).toEqual({ user_id: '0001', status: 'away' });
    expect(events[1].new).toEqual({ user_id: '1001', status: 'online' });
    expect(events[2].old).toEqual({ user_id: '0000', status: 'online' });
    expect(requests).toHaveLength(4);
    expect(requests.every(({ table, order }) =>
      table === 'member_presence' &&
      order[0].column === 'user_id' &&
      order[0].ascending,
    )).toBe(true);
    expect(requests.map(({ filters }) => filters[0]?.column)).toEqual([
      undefined,
      'user_id',
      undefined,
      'user_id',
    ]);

    await channel.unsubscribe();
  });
});
