export interface DatabaseError {
  message: string;
  code?: string;
}

export interface DatabaseResult {
  data: unknown;
  error: DatabaseError | null;
  count?: number | null;
}

export interface DatabaseQuery extends PromiseLike<DatabaseResult> {
  select(
    columns?: string,
    options?: { count?: "exact" | "planned" | "estimated"; head?: boolean },
  ): DatabaseQuery;
  insert(
    values: Record<string, unknown> | Record<string, unknown>[],
    options?: unknown,
  ): DatabaseQuery;
  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    options?: unknown,
  ): DatabaseQuery;
  update(values: Record<string, unknown>): DatabaseQuery;
  delete(): DatabaseQuery;
  eq(column: string, value: unknown): DatabaseQuery;
  neq(column: string, value: unknown): DatabaseQuery;
  gte(column: string, value: unknown): DatabaseQuery;
  lt(column: string, value: unknown): DatabaseQuery;
  in(column: string, values: unknown[]): DatabaseQuery;
  is(column: string, value: unknown): DatabaseQuery;
  like(column: string, value: string): DatabaseQuery;
  order(column: string, options?: { ascending?: boolean }): DatabaseQuery;
  limit(count: number): DatabaseQuery;
  maybeSingle(): PromiseLike<DatabaseResult>;
  single(): PromiseLike<DatabaseResult>;
}

export interface DatabaseClient {
  from(table: string): DatabaseQuery;
  rpc(
    functionName: string,
    args?: Record<string, unknown>,
  ): PromiseLike<DatabaseResult>;
}
