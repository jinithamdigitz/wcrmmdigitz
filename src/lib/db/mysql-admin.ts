import type { ExecuteValues, ResultSetHeader } from 'mysql2';
import pool from '@/lib/db/mysql';

type QueryResult<TData> = {
  data: TData | null;
  error: Error | null;
  count?: number;
};
type RowValues = Record<string, unknown>;
type Filter = { c: string; op: string; v: unknown };
type SqlParam = string | number | boolean | null;
type MutationResult = { insertId: number | null; affectedRows: number };
type OrFilter = { column: string; op: string; value: unknown };

const ident = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_KNOWLEDGE_MATCHES = 50;

function id(value: string) {
  if (!ident.test(value)) throw new Error('Invalid SQL identifier');
  return `\`${value}\``;
}

function toExecuteValue(value: unknown): ExecuteValues {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean' ||
    value instanceof Date ||
    Buffer.isBuffer(value) ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(toExecuteValue);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        toExecuteValue(child),
      ]),
    );
  }
  throw new Error('Unsupported MySQL query value');
}

function toSqlParam(value: unknown): SqlParam {
  return typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null
    ? value
    : null;
}

function paginationValue(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return value;
}

function isMissingFullTextIndex(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const mysqlError = error as { code?: unknown; errno?: unknown };
  return (
    mysqlError.code === 'ER_FT_MATCHING_KEY_NOT_FOUND' ||
    mysqlError.errno === 1191
  );
}

async function searchKnowledgeFullText(
  accountId: string,
  query: string,
  matchCount: number,
): Promise<unknown[]> {
  const terms = [
    ...new Set(
      query
        .split(/\s+/)
        .map((term) => term.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, ''))
        .filter(Boolean),
    ),
  ].slice(0, 20);
  if (!terms.length) return [];

  const fallbackSearch = async () => {
    const predicates = terms.map(() => "content LIKE ? ESCAPE '!'");
    const patterns = terms.map(
      (term) => `%${term.replace(/[!%_]/g, '!$&')}%`,
    );
    const [rows] = await pool.execute(
      `SELECT id, document_id, content
       FROM ai_knowledge_chunks
       WHERE account_id = ? AND (${predicates.join(' OR ')})
       ORDER BY created_at DESC, id ASC
       LIMIT ?`,
      [accountId, ...patterns, matchCount],
    );
    return rows as unknown[];
  };

  let fullTextRows: unknown[];
  try {
    const [rows] = await pool.execute(
      `SELECT id, document_id, content
       FROM ai_knowledge_chunks
       WHERE account_id = ?
         AND MATCH(content) AGAINST (? IN NATURAL LANGUAGE MODE)
       ORDER BY MATCH(content) AGAINST (? IN NATURAL LANGUAGE MODE) DESC,
                id ASC
       LIMIT ?`,
      [accountId, query, query, matchCount],
    );
    fullTextRows = rows as unknown[];
  } catch (error) {
    if (!isMissingFullTextIndex(error)) throw error;
    console.warn(
      '[mysql-admin] Knowledge FULLTEXT index unavailable; using lexical fallback',
      error,
    );
    return fallbackSearch();
  }

  return fullTextRows.length ? fullTextRows : fallbackSearch();
}

class AdminQuery<TData = Record<string, unknown>[]> implements PromiseLike<
  QueryResult<TData>
> {
  private filters: Filter[] = [];
  private orders: { column: string; ascending?: boolean }[] = [];
  private limitValue?: number;
  private offsetValue?: number;
  private columns = '*';
  private operation: 'select' | 'insert' | 'upsert' | 'update' | 'delete' =
    'select';
  private values: RowValues | RowValues[] = {};
  private anyOfGroups: OrFilter[][][] = [];
  private countRequested = false;
  private headOnly = false;
  private upsertOptions: {
    ignoreDuplicates?: boolean;
    onConflict?: string;
  } = {};

  constructor(private table: string) {}

  select(
    columns = '*',
    options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean },
  ): AdminQuery<Record<string, unknown>[]> {
    this.columns = columns;
    this.operation = 'select';
    this.countRequested = options?.count !== undefined;
    this.headOnly = options?.head === true;
    return this as unknown as AdminQuery<Record<string, unknown>[]>;
  }

  insert(values: RowValues | RowValues[]): AdminQuery<MutationResult> {
    this.operation = 'insert';
    this.values = values;
    return this as unknown as AdminQuery<MutationResult>;
  }

  upsert(
    values: RowValues | RowValues[],
    options?: { ignoreDuplicates?: boolean; onConflict?: string },
  ): AdminQuery<MutationResult> {
    this.operation = 'upsert';
    this.values = values;
    this.upsertOptions = options ?? {};
    return this as unknown as AdminQuery<MutationResult>;
  }

  update(values: RowValues): AdminQuery<MutationResult> {
    this.operation = 'update';
    this.values = values;
    return this as unknown as AdminQuery<MutationResult>;
  }

  delete(): AdminQuery<MutationResult> {
    this.operation = 'delete';
    return this as unknown as AdminQuery<MutationResult>;
  }

  neq(column: string, value: unknown) {
    this.filters.push({ c: column, op: '<>', v: value });
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push({ c: column, op: '=', v: value });
    return this;
  }

  like(column: string, value: string) {
    this.filters.push({ c: column, op: 'LIKE', v: value });
    return this;
  }

  in(column: string, value: unknown[]) {
    this.filters.push({ c: column, op: 'in', v: value });
    return this;
  }

  is(column: string, value: unknown) {
    this.filters.push({ c: column, op: value === null ? 'is null' : 'is', v: value });
    return this;
  }

  gt(column: string, value: unknown) {
    this.filters.push({ c: column, op: '>', v: value });
    return this;
  }

  gte(column: string, value: unknown) {
    this.filters.push({ c: column, op: '>=', v: value });
    return this;
  }

  lt(column: string, value: unknown) {
    this.filters.push({ c: column, op: '<', v: value });
    return this;
  }

  lte(column: string, value: unknown) {
    this.filters.push({ c: column, op: '<=', v: value });
    return this;
  }

  anyOf(filters: OrFilter[][]) {
    this.anyOfGroups.push(filters);
    return this;
  }

  order(column?: string, options?: { ascending?: boolean }) {
    if (column !== undefined) {
      this.orders.push({ column, ascending: options?.ascending });
    }
    return this;
  }

  limit(count?: number) {
    this.limitValue =
      count === undefined ? undefined : paginationValue(count, 'limit');
    return this;
  }

  range(from?: number, to?: number) {
    if (from === undefined && to === undefined) return this;
    if (from === undefined || to === undefined) {
      throw new Error('range requires both start and end values');
    }
    const start = paginationValue(from, 'range start');
    const end = paginationValue(to, 'range end');
    if (end < start) throw new Error('range end must not precede range start');
    this.offsetValue = start;
    this.limitValue = end - start + 1;
    return this;
  }

  single() {
    return this.execute<Record<string, unknown> | null>(true);
  }

  maybeSingle() {
    return this.execute<Record<string, unknown> | null>(true);
  }

  private async execute<TResult = TData>(
    single = false,
  ): Promise<QueryResult<TResult>> {
    try {
      const where: string[] = [];
      const params: ExecuteValues[] = [];
      for (const filter of this.filters) {
        if (!ident.test(filter.c)) throw new Error('Invalid filter');
        const column = id(filter.c);
        if (filter.op === 'in') {
          const values = Array.isArray(filter.v) ? filter.v : [];
          where.push(
            values.length
              ? `${column} IN (${values.map(() => '?').join(',')})`
              : '1=0',
          );
          params.push(...values.map(toExecuteValue));
        } else if (filter.op === 'is null') {
          where.push(`${column} IS NULL`);
        } else {
          where.push(`${column} ${filter.op} ?`);
          params.push(toExecuteValue(filter.v));
        }
      }

      for (const alternatives of this.anyOfGroups) {
        if (
          !alternatives.length ||
          alternatives.some((conjunction) => !conjunction.length)
        ) {
          throw new Error(
            'OR filter groups must contain at least one predicate',
          );
        }
        const orClauses = alternatives.map((conjunction) => {
          const andClauses: string[] = [];
          for (const filter of conjunction) {
            if (!ident.test(filter.column)) {
              throw new Error('Invalid filter');
            }
            const column = id(filter.column);
            if (filter.op === 'in') {
              const values = Array.isArray(filter.value) ? filter.value : [];
              andClauses.push(
                values.length
                  ? `${column} IN (${values.map(() => '?').join(',')})`
                  : '1=0',
              );
              params.push(...values.map(toExecuteValue));
              continue;
            }
            const operators: Record<string, string> = {
              eq: '=',
              neq: '<>',
              gt: '>',
              gte: '>=',
              lt: '<',
              lte: '<=',
              is: '=',
              like: 'LIKE',
              ilike: 'LIKE',
            };
            const operator = operators[filter.op];
            if (!operator) throw new Error('Unsupported OR filter');
            if (filter.op === 'is' && filter.value === null) {
              andClauses.push(`${column} IS NULL`);
            } else {
              andClauses.push(`${column} ${operator} ?`);
              params.push(toExecuteValue(filter.value));
            }
          }
          return `(${andClauses.join(' AND ')})`;
        });
        where.push(`(${orClauses.join(' OR ')})`);
      }

      const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
      let sql = '';
      if (this.operation === 'select') {
        if (this.countRequested) {
          sql = `SELECT COUNT(*) AS count FROM ${id(this.table)}${whereSql}`;
        } else if (this.columns === '*' || !this.columns) {
          sql = `SELECT * FROM ${id(this.table)}${whereSql}`;
        } else {
          const columns = this.columns.split(',').map((value) => value.trim());
          if (columns.some((value) => !ident.test(value))) {
            throw new Error('Invalid column');
          }
          sql = `SELECT ${columns.map(id).join(',')} FROM ${id(this.table)}${whereSql}`;
        }
        if (!this.countRequested && this.orders.length) {
          sql += ` ORDER BY ${this.orders
            .map(
              (order) =>
                `${id(order.column)} ${order.ascending === false ? 'DESC' : 'ASC'}`,
            )
            .join(', ')}`;
        }
        if (!this.countRequested && this.limitValue !== undefined) {
          sql += ' LIMIT ?';
          params.push(this.limitValue);
        } else if (!this.countRequested && this.offsetValue !== undefined) {
          sql += ' LIMIT 18446744073709551615';
        }
        if (!this.countRequested && this.offsetValue !== undefined) {
          sql += ' OFFSET ?';
          params.push(this.offsetValue);
        }
      } else if (this.operation === 'insert' || this.operation === 'upsert') {
        const rows = Array.isArray(this.values) ? this.values : [this.values];
        if (!rows.length || !Object.keys(rows[0] ?? {}).length) {
          throw new Error('No values');
        }
        const keys = Object.keys(rows[0]);
        if (
          rows.some(
            (row) =>
              Object.keys(row).length !== keys.length ||
              keys.some((key) => !(key in row)),
          )
        ) {
          throw new Error('Inconsistent insert values');
        }
        const placeholders = keys.map(() => '?').join(',');
        const ignoreDuplicates =
          this.operation === 'upsert' &&
          this.upsertOptions.ignoreDuplicates === true;
        sql = `INSERT${ignoreDuplicates ? ' IGNORE' : ''} INTO ${id(this.table)} (${keys.map(id).join(',')}) VALUES ${rows.map(() => `(${placeholders})`).join(',')}`;
        params.push(
          ...rows.flatMap((row) =>
            keys.map((key) => toExecuteValue(row[key])),
          ),
        );

        const [result] = await pool.execute(sql, params);
        const insertResult = result as ResultSetHeader;
        if (
          this.operation === 'upsert' &&
          ignoreDuplicates &&
          insertResult.affectedRows !== rows.length
        ) {
          return { data: [] as TResult, error: null };
        }
        return {
          data: {
            insertId: insertResult.insertId ?? null,
            affectedRows: insertResult.affectedRows ?? rows.length,
          } as TResult,
          error: null,
        };
      } else if (this.operation === 'update') {
        const keys = Object.keys(this.values);
        if (!keys.length) throw new Error('No update values');
        sql = `UPDATE ${id(this.table)} SET ${keys.map((key) => `${id(key)}=?`).join(',')}${whereSql}`;
        const values = this.values as RowValues;
        params.unshift(...keys.map((key) => toExecuteValue(values[key])));
      } else {
        sql = `DELETE FROM ${id(this.table)}${whereSql}`;
      }

      const [rows] = await pool.execute(sql, params);
      if (this.operation === 'select' && this.countRequested) {
        const count =
          Array.isArray(rows) &&
          rows[0] &&
          'count' in rows[0] &&
          typeof rows[0].count === 'number'
            ? rows[0].count
            : 0;
        if (this.headOnly) {
          return { data: null, error: null, count };
        }
        return { data: rows as TResult, error: null, count };
      }
      if (single && Array.isArray(rows)) {
        return {
          data: (rows[0] ?? null) as TResult,
          error: null,
        };
      }
      return {
        data: rows as TResult,
        error: null,
        count: undefined,
      };
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error : new Error('MySQL query failed'),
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

export function mysqlAdmin() {
  return {
    from(table: string) {
      return new AdminQuery(table);
    },
    async rpc(name: string, args: Record<string, unknown> = {}) {
      try {
        if (name === 'match_ai_knowledge_fts') {
          const accountId = args.p_account_id;
          if (typeof accountId !== 'string' || !accountId) {
            throw new Error('An account id is required for knowledge search');
          }
          const query = typeof args.p_query === 'string' ? args.p_query.trim() : '';
          const requestedCount = Number(args.p_match_count) || 5;
          const matchCount = Math.max(
            1,
            Math.min(Math.trunc(requestedCount), MAX_KNOWLEDGE_MATCHES),
          );
          return {
            data: await searchKnowledgeFullText(accountId, query, matchCount),
            error: null,
          };
        }
        if (name === 'match_ai_knowledge_semantic') {
          return {
            data: null,
            error: new Error(
              'Semantic knowledge search is unavailable in the MySQL backend; configure a vector search service to enable it',
            ),
          };
        }
       if (name === 'bump_conversation_on_inbound' && args.p_conversation_id && args.p_account_id) {
  await pool.execute(
    `UPDATE conversations SET unread_count=COALESCE(unread_count,0)+1,
     last_message_at=CURRENT_TIMESTAMP(3),last_message_text=?
     WHERE id=? AND account_id=?`,
    [
      toSqlParam(args.p_last_message_text),
      toSqlParam(args.p_conversation_id),
      toSqlParam(args.p_account_id),
    ],
  );
  return { data: true, error: null };
}
        if (name === 'increment_flow_execution_count' && args.p_flow_id) {
          await pool.execute(
            `UPDATE flows SET execution_count=COALESCE(execution_count,0)+1
             WHERE id=? AND account_id=?`,
            [toSqlParam(args.p_flow_id), toSqlParam(args.p_account_id)],
          );
          return { data: true, error: null };
        }
        if (name === 'increment_automation_execution_count' && args.p_automation_id) {
          await pool.execute(
            `UPDATE automations SET execution_count=COALESCE(execution_count,0)+1
             WHERE id=? AND account_id=?`,
            [toSqlParam(args.p_automation_id), toSqlParam(args.p_account_id)],
          );
          return { data: true, error: null };
        }
        if (name === 'record_webhook_failure' && args.endpoint_id) {
          await pool.execute(
            `UPDATE webhook_endpoints SET failure_count=failure_count+1,
             last_delivery_at=CURRENT_TIMESTAMP(3)
             WHERE id=? AND account_id=?`,
            [toSqlParam(args.endpoint_id), toSqlParam(args.p_account_id)],
          );
          return { data: true, error: null };
        }
        return {
          data: null,
          error: new Error('Unsupported RPC operation'),
        };
      } catch (error) {
        return {
          data: null,
          error: error instanceof Error ? error : new Error('MySQL RPC failed'),
        };
      }
    },
  };
}
