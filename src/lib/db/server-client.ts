import { getCurrentAccount } from '@/lib/auth/mysql-account';
import {
  executeAccountScopedQuery,
  type QueryRequest,
  type QueryFilter,
} from '@/lib/db/query-client';

type QueryResult<TData> = {
  data: TData | null;
  error: Error | null;
  count?: number;
};
type SqlParam = string | number | boolean | null;
type DatabaseRow = Record<string, unknown>;
type MutationResult = { affectedRows?: number; insertedRows?: number };

function toSqlParam(value: unknown): SqlParam {
  return typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null
    ? value
    : null;
}

class ServerQueryBuilder<
  TData = DatabaseRow[],
> implements PromiseLike<QueryResult<TData>> {
  private req: QueryRequest;

  constructor(table: string) {
    this.req = { table, operation: 'select', columns: '*', filters: [] };
  }

  select(columns = '*'): ServerQueryBuilder<DatabaseRow[]> {
    if (this.req.operation === 'select') this.req.columns = columns;
    else this.req.returning = columns;
    return this as unknown as ServerQueryBuilder<DatabaseRow[]>;
  }

  insert(
    values: Record<string, unknown> | Record<string, unknown>[],
  ): ServerQueryBuilder<MutationResult> {
    this.req.operation = 'insert';
    this.req.values = values;
    return this as unknown as ServerQueryBuilder<MutationResult>;
  }

  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
  ): ServerQueryBuilder<MutationResult> {
    this.req.operation = 'upsert';
    this.req.values = values;
    return this as unknown as ServerQueryBuilder<MutationResult>;
  }

  update(values: Record<string, unknown>): ServerQueryBuilder<MutationResult> {
    this.req.operation = 'update';
    this.req.values = values;
    return this as unknown as ServerQueryBuilder<MutationResult>;
  }

  delete(): ServerQueryBuilder<MutationResult> {
    this.req.operation = 'delete';
    return this as unknown as ServerQueryBuilder<MutationResult>;
  }

  private add(column: string, op: QueryFilter['op'], value: unknown) {
    this.req.filters = [
      ...(this.req.filters ?? []),
      { column, op, value },
    ];
    return this;
  }

  eq(column: string, value: unknown) {
    return this.add(column, 'eq', value);
  }
  neq(column: string, value: unknown) {
    return this.add(column, 'neq', value);
  }
  gt(column: string, value: unknown) {
    return this.add(column, 'gt', value);
  }
  gte(column: string, value: unknown) {
    return this.add(column, 'gte', value);
  }
  lt(column: string, value: unknown) {
    return this.add(column, 'lt', value);
  }
  lte(column: string, value: unknown) {
    return this.add(column, 'lte', value);
  }
  in(column: string, value: unknown[]) {
    return this.add(column, 'in', value);
  }
  is(column: string, value: unknown) {
    return this.add(column, 'is', value);
  }
  like(column: string, value: string) {
    return this.add(column, 'like', value);
  }
  ilike(column: string, value: string) {
    return this.add(column, 'ilike', String(value).replace(/^%|%$/g, ''));
  }

  anyOf(filters: QueryFilter[][]) {
    this.req.anyOf = [...(this.req.anyOf ?? []), filters];
    return this;
  }

  not(_column: string, _op: string, _value: unknown): never {
    void [_column, _op, _value];
    throw new Error('NOT filters are not supported by the MySQL query adapter');
  }

  or(_value: string): never {
    void _value;
    throw new Error('String-based OR filters are unsupported; use anyOf()');
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.req.order = [
      ...(this.req.order ?? []),
      { column, ascending: options?.ascending },
    ];
    return this;
  }

  limit(count: number) {
    this.req.limit = count;
    return this;
  }

  range(from: number, to: number) {
    this.req.offset = from;
    this.req.limit = to - from + 1;
    return this;
  }

  single() {
    return this.execute<DatabaseRow | null>(true);
  }

  maybeSingle() {
    return this.execute<DatabaseRow | null>(true);
  }

  private async execute<TResult = TData>(
    single = false,
  ): Promise<QueryResult<TResult>> {
    try {
      const context = await getCurrentAccount();
      const result = await executeAccountScopedQuery(
        this.req,
        context.accountId,
        context.userId,
      );
      let data = result.data;
      if (single && Array.isArray(data)) {
        const rows: unknown[] = data;
        data = rows[0] ?? null;
      }
      return {
        data: data as TResult,
        error: null,
        count: result.count,
      };
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error : new Error('Query failed'),
      };
    }
  }

  then<TResult1 = QueryResult<TData>, TResult2 = never>(
    onfulfilled?:
      | ((value: QueryResult<TData>) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?:
      | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
      | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute<TData>().then(onfulfilled, onrejected);
  }
}

export async function createClient() {
  return {
    from(table: string) {
      return new ServerQueryBuilder<DatabaseRow[]>(table);
    },
    auth: {
      async getUser() {
        try {
          const context = await getCurrentAccount();
          return {
            data: {
              user: { id: context.userId, email: '' },
            },
            error: null,
          };
        } catch {
          return {
            data: { user: null },
            error: new Error('Not signed in'),
          };
        }
      },
    },
    async rpc(name: string, args: Record<string, unknown> = {}) {
      try {
        const context = await getCurrentAccount();
        const pool = (await import('@/lib/db/mysql')).default;

        if (name === 'bump_conversation_on_inbound') {
          await pool.execute(
            `UPDATE conversations SET unread_count=COALESCE(unread_count,0)+1,
             last_message_at=CURRENT_TIMESTAMP(3)
             WHERE id=? AND account_id=?`,
            [toSqlParam(args.p_conversation_id), context.accountId],
          );
          return { data: true, error: null };
        }
        if (name === 'touch_presence') {
          await pool.execute(
            `INSERT INTO member_presence(user_id,account_id,status,last_seen_at)
             VALUES (?,?,?,CURRENT_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE status=VALUES(status),last_seen_at=CURRENT_TIMESTAMP(3)`,
            [
              context.userId,
              context.accountId,
              typeof args.p_status === 'string' ? args.p_status : 'online',
            ],
          );
          return { data: true, error: null };
        }
        if (name === 'increment_flow_execution_count') {
          await pool.execute(
            `UPDATE flows SET execution_count=COALESCE(execution_count,0)+1
             WHERE id=? AND account_id=?`,
            [toSqlParam(args.p_flow_id), context.accountId],
          );
          return { data: true, error: null };
        }
        if (name === 'increment_automation_execution_count') {
          await pool.execute(
            `UPDATE automations SET execution_count=COALESCE(execution_count,0)+1
             WHERE id=? AND account_id=?`,
            [toSqlParam(args.p_automation_id), context.accountId],
          );
          return { data: true, error: null };
        }
        if (name === 'record_webhook_failure') {
          await pool.execute(
            `UPDATE webhook_endpoints SET failure_count=failure_count+1,
             last_delivery_at=CURRENT_TIMESTAMP(3),
             is_active=CASE WHEN failure_count+1>=? THEN 0 ELSE is_active END
             WHERE id=? AND account_id=?`,
            [
              toSqlParam(args.max_failures) || 5,
              toSqlParam(args.endpoint_id),
              context.accountId,
            ],
          );
          return { data: true, error: null };
        }

        return {
          data: null,
          error: new Error('RPC migration pending'),
        };
      } catch (error) {
        return {
          data: null,
          error: error instanceof Error ? error : new Error('RPC failed'),
        };
      }
    },
    storage: {
      from() {
        return {
          async upload(
            _path: string,
            _file: File,
            _options?: Record<string, unknown>,
          ) {
            void [_path, _file, _options];
            return {
              data: null,
              error: new Error('Storage migration pending'),
            };
          },
          getPublicUrl(path: string) {
            return { data: { publicUrl: path } };
          },
          async remove(_paths: string[]) {
            void _paths;
            return { error: new Error('Storage migration pending') };
          },
        };
      },
    },
  };
}
