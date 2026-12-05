type Filter = {
  column: string;
  op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'is' | 'like' | 'ilike';
  value: unknown;
};
type OrFilters = Filter[][];

interface QueryResult {
  data: unknown;
  error: Error | null;
  count?: number;
}

interface RealtimeOptions {
  table: string;
  [key: string]: unknown;
}

interface RealtimePayload {
  eventType: string;
  new: unknown;
  old: Record<string, unknown>;
}

interface RealtimeChannel {
  on(
    event: string,
    options: RealtimeOptions,
    callback: (payload: RealtimePayload) => void,
  ): RealtimeChannel;
  subscribe(callback?: (status: 'SUBSCRIBED') => void): RealtimeChannel;
  unsubscribe(): Promise<void>;
}

interface RealtimeHandler {
  options: RealtimeOptions;
  callback: (payload: RealtimePayload) => void;
  rows: Map<string, unknown> | null;
}

const REALTIME_PRIMARY_KEYS: Record<string, string> = {
  member_presence: 'user_id',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

class QueryBuilder implements PromiseLike<QueryResult> {
  private filters: Filter[] = [];
  private anyOfGroups: OrFilters[] = [];
  private orders: { column: string; ascending?: boolean }[] = [];
  private limitValue?: number;
  private offsetValue?: number;
  private operation: 'select' | 'insert' | 'update' | 'upsert' | 'delete' =
    'select';
  private columns = '*';
  private countRequested = false;
  private values: Record<string, unknown> | Record<string, unknown>[] = {};
  private returning?: string;

  constructor(private table: string) {}

  select(columns = '*') {
    if (this.operation === 'select') this.columns = columns;
    else this.returning = columns;
    return this;
  }

  count() {
    this.countRequested = true;
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.operation = 'insert';
    this.values = values;
    return this;
  }

  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    _opts?: unknown,
  ) {
    void _opts;
    this.operation = 'upsert';
    this.values = values;
    return this;
  }

  update(values: Record<string, unknown>) {
    this.operation = 'update';
    this.values = values;
    return this;
  }

  delete() {
    this.operation = 'delete';
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push({ column, op: 'eq', value });
    return this;
  }

  neq(column: string, value: unknown) {
    this.filters.push({ column, op: 'neq', value });
    return this;
  }

  gt(column: string, value: unknown) {
    this.filters.push({ column, op: 'gt', value });
    return this;
  }

  gte(column: string, value: unknown) {
    this.filters.push({ column, op: 'gte', value });
    return this;
  }

  lt(column: string, value: unknown) {
    this.filters.push({ column, op: 'lt', value });
    return this;
  }

  lte(column: string, value: unknown) {
    this.filters.push({ column, op: 'lte', value });
    return this;
  }

  in(column: string, value: unknown[]) {
    this.filters.push({ column, op: 'in', value });
    return this;
  }

  is(column: string, value: unknown) {
    this.filters.push({ column, op: 'is', value });
    return this;
  }

  like(column: string, value: string) {
    this.filters.push({ column, op: 'like', value });
    return this;
  }

  ilike(column: string, value: string) {
    this.filters.push({
      column,
      op: 'ilike',
      value: String(value).replace(/^%|%$/g, ''),
    });
    return this;
  }

  anyOf(filters: OrFilters) {
    this.anyOfGroups.push(filters);
    return this;
  }

  not(_column: string, _op: string, _value: unknown): never {
    void [_column, _op, _value];
    throw new Error('NOT filters are not supported by the MySQL query adapter');
  }

  or(_filters: string): never {
    void _filters;
    throw new Error('String-based OR filters are unsupported; use anyOf()');
  }

  order(column: string, opts?: { ascending?: boolean }) {
    this.orders.push({ column, ascending: opts?.ascending });
    return this;
  }

  limit(value: number) {
    this.limitValue = value;
    return this;
  }

  range(from: number, to: number) {
    this.offsetValue = from;
    this.limitValue = Math.max(0, to - from + 1);
    return this;
  }

  single() {
    return this.execute(true);
  }

  maybeSingle() {
    return this.execute(true);
  }

  private async execute(single = false): Promise<QueryResult> {
    try {
      const response = await fetch('/api/mysql/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          table: this.table,
          operation: this.operation,
          columns: this.columns,
          count: this.countRequested,
          returning: this.returning,
          filters: this.filters,
          anyOf: this.anyOfGroups,
          values: this.values,
          order: this.orders,
          limit: this.limitValue,
          offset: this.offsetValue,
        }),
      });
      const body: unknown = await response.json().catch(() => ({
        error: 'Request failed',
      }));
      if (!response.ok) {
        return {
          data: null,
          error: new Error(
            isRecord(body) && typeof body.error === 'string'
              ? body.error
              : 'Query failed',
          ),
        };
      }

      let data: unknown = isRecord(body) ? body.data : undefined;
      if (single && Array.isArray(data)) {
        const rows: unknown[] = data;
        data = rows[0] ?? null;
      }
      return {
        data,
        error: null,
        count:
          isRecord(body) && typeof body.count === 'number'
            ? body.count
            : undefined,
      };
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error : new Error('Query failed'),
      };
    }
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?:
      | ((value: QueryResult) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?:
      | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
      | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

const browserClient = {
  from(table: string) {
    return new QueryBuilder(table);
  },
  auth: {
    async getUser() {
      const response = await fetch('/api/auth/me', {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        return {
          data: { user: null },
          error: new Error('Not signed in'),
        };
      }
      const body: unknown = await response.json();
      return {
        data: { user: isRecord(body) ? body.user : null },
        error: null,
      };
    },
    async getSession() {
      const response = await fetch('/api/auth/me', {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        return {
          data: { session: null },
          error: new Error('Not signed in'),
        };
      }
      const body: unknown = await response.json();
      const user = isRecord(body) ? body.user : null;
      return { data: { session: { user } }, error: null };
    },
  },
  async rpc(name: string, args?: Record<string, unknown>) {
    try {
      const response = await fetch('/api/mysql/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ name, args }),
      });
      const body: unknown = await response.json().catch(() => ({}));
      if (response.ok) {
        return { data: isRecord(body) ? body.data : undefined, error: null };
      }
      return {
        data: null,
        error: new Error(
          isRecord(body) && typeof body.error === 'string'
            ? body.error
            : 'RPC failed',
        ),
      };
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error : new Error('RPC failed'),
      };
    }
  },
  channel(name: string): RealtimeChannel {
    const handlers: RealtimeHandler[] = [];
    let interval: ReturnType<typeof setInterval> | null = null;
    let polling = false;
    let active = false;
    const pageSize = 1000;

    async function readRows(handler: RealtimeHandler) {
      const rows = new Map<string, unknown>();
      const primaryKey =
        REALTIME_PRIMARY_KEYS[handler.options.table] ?? 'id';
      let afterKey: string | null = null;
      while (true) {
        const response = await fetch('/api/mysql/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            table: handler.options.table,
            operation: 'select',
            columns: '*',
            filters: afterKey
              ? [{ column: primaryKey, op: 'gt', value: afterKey }]
              : [],
            order: [{ column: primaryKey, ascending: true }],
            limit: pageSize,
          }),
        });
        const body: unknown = await response.json();
        if (!response.ok || !isRecord(body) || !Array.isArray(body.data)) {
          throw new Error(
            isRecord(body) && typeof body.error === 'string'
              ? body.error
              : 'Realtime query failed',
          );
        }

        const page = body.data.filter(
          (row): row is Record<string, unknown> =>
            isRecord(row) && typeof row[primaryKey] === 'string',
        );
        for (const row of page) {
          rows.set(row[primaryKey] as string, row);
        }
        if (page.length < pageSize) return rows;
        afterKey = page[page.length - 1][primaryKey] as string;
      }
    }

    async function poll() {
      if (!active || polling) return;
      polling = true;
      try {
        for (const handler of handlers) {
          if (!active) return;
          try {
            const currentRows = await readRows(handler);
            if (!active) return;
            if (handler.rows === null) {
              handler.rows = currentRows;
              continue;
            }

            for (const [id, row] of currentRows) {
              const previous = handler.rows.get(id);
              if (previous === undefined) {
                handler.callback({ eventType: 'INSERT', new: row, old: {} });
              } else if (JSON.stringify(previous) !== JSON.stringify(row)) {
                handler.callback({
                  eventType: 'UPDATE',
                  new: row,
                  old: isRecord(previous) ? previous : {},
                });
              }
            }

            for (const [id, previous] of handler.rows) {
              if (!currentRows.has(id)) {
                handler.callback({
                  eventType: 'DELETE',
                  new: {},
                  old: isRecord(previous) ? previous : {},
                });
              }
            }
            handler.rows = currentRows;
          } catch (error) {
            console.error('[mysql-realtime] poll failed:', error);
          }
        }
      } finally {
        polling = false;
      }
    }

    const channel: RealtimeChannel = {
      on(_event, options, callback) {
        handlers.push({ options, callback, rows: null });
        return channel;
      },
      subscribe(callback) {
        queueMicrotask(() => callback?.('SUBSCRIBED'));
        if (interval) clearInterval(interval);
        active = true;
        interval = setInterval(() => void poll(), 5000);
        return channel;
      },
      unsubscribe() {
        active = false;
        if (interval) clearInterval(interval);
        interval = null;
        return Promise.resolve();
      },
    };
    void name;
    return channel;
  },
  async removeChannel(channel?: RealtimeChannel | null) {
    await channel?.unsubscribe();
  },
  storage: {
    from(bucket: string) {
      return {
        async upload(
          path: string,
          file: File,
          opts?: Record<string, unknown>,
        ) {
          void opts;
          const formData = new FormData();
          formData.append('file', file);
          formData.append('bucket', bucket);
          formData.append('path', path);
          const response = await fetch('/api/storage/upload', {
            method: 'POST',
            credentials: 'same-origin',
            body: formData,
          });
          const body: unknown = await response.json().catch(() => ({}));
          if (response.ok) return { data: body, error: null };
          return {
            data: null,
            error: new Error(
              isRecord(body) && typeof body.error === 'string'
                ? body.error
                : 'Upload failed',
            ),
          };
        },
        getPublicUrl(path: string) {
          return {
            data: {
              publicUrl: `/api/storage/file?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(path)}`,
            },
          };
        },
        async remove(paths: string[]) {
          const response = await fetch('/api/storage/upload', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ bucket, paths }),
          });
          return response.ok
            ? { error: null }
            : { error: new Error('Delete failed') };
        },
      };
    },
  },
};

export function createClient() {
  return browserClient;
}
