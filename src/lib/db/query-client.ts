import type { ExecuteValues } from 'mysql2';
import { randomUUID } from 'node:crypto';
import pool from '@/lib/db/mysql';
import { CONVERSATION_SELECT } from '@/lib/inbox/conversations';

export interface QueryFilter { column: string; op: 'eq'|'neq'|'gt'|'gte'|'lt'|'lte'|'in'|'is'|'like'|'ilike'; value: unknown }
export interface QueryRequest {
  table: string; operation?: 'select'|'insert'|'update'|'upsert'|'delete';
  columns?: string; count?: boolean; returning?: string; filters?: QueryFilter[]; values?: Record<string, unknown> | Record<string, unknown>[];
  anyOf?: QueryFilter[][][];
  order?: { column: string; ascending?: boolean }[]; limit?: number; offset?: number;
}

const ACCOUNT_SCOPED = new Set([
  'accounts','contacts','conversations','pipelines','deals','custom_fields','custom_field_values','tags','contact_notes','automations','automation_steps','automation_logs','flows','flow_runs','broadcasts','broadcast_recipients','notifications','webhook_endpoints','ai_configs','ai_knowledge_documents','ai_knowledge_chunks','ai_usage_log','member_presence','quick_replies','message_templates','whatsapp_config','whatsapp_templates','account_invitations','api_keys'
]);
const PARENT_ACCOUNT_SCOPED = new Map([
  ['messages', { parentTable: 'conversations', foreignKey: 'conversation_id' }],
  ['pipeline_stages', { parentTable: 'pipelines', foreignKey: 'pipeline_id' }],
  ['contact_tags', { parentTable: 'contacts', foreignKey: 'contact_id' }],
  ['contact_custom_values', { parentTable: 'contacts', foreignKey: 'contact_id' }],
]);
const USER_SCOPED = new Set(['profiles','auth_sessions']);
const SUPPORTED_TABLES = new Set([...ACCOUNT_SCOPED, ...PARENT_ACCOUNT_SCOPED.keys(), ...USER_SCOPED]);
const IDENTIFIER = new RegExp('^[A-Za-z_][A-Za-z0-9_]*$');

export class AccountScopedQueryError extends Error { constructor(message:string){ super(message); this.name='AccountScopedQueryError'; } }

function ident(value:string){ if(!IDENTIFIER.test(value)) throw new AccountScopedQueryError('Invalid SQL identifier'); return '`'+value+'`'; }

function returningScope(
  table: string,
  ids: string[],
  accountId: string,
  userId?: string,
): { where: string[]; params: ExecuteValues[] } {
  const where = [`${ident('id')} IN (${ids.map(() => '?').join(',')})`];
  const params: ExecuteValues[] = ids.map(sqlValue);
  if(ACCOUNT_SCOPED.has(table) && table!=='accounts'){
    where.push(`${ident('account_id')} = ?`);
    params.push(accountId);
  }
  const parentScope = PARENT_ACCOUNT_SCOPED.get(table);
  if(parentScope){
    where.push(`EXISTS (SELECT 1 FROM ${ident(parentScope.parentTable)} AS ${ident('_account_parent')} WHERE ${ident('_account_parent')}.${ident('id')} = ${ident(table)}.${ident(parentScope.foreignKey)} AND ${ident('_account_parent')}.${ident('account_id')} = ?)`);
    params.push(accountId);
  }
  if(table==='profiles' && userId){
    where.push(`${ident('user_id')} = ?`);
    params.push(userId);
  }
  return {where,params};
}

function sqlValue(value: unknown): ExecuteValues {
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
  if (Array.isArray(value)) return value.map(sqlValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, sqlValue(item)]),
    );
  }
  throw new AccountScopedQueryError('Unsupported SQL value');
}

function addFilter(where: string[], params: ExecuteValues[], filter: QueryFilter): void {
  if (!IDENTIFIER.test(filter.column)) throw new AccountScopedQueryError('Invalid filter column');
  const col = ident(filter.column);
  switch (filter.op) {
    case 'eq': where.push(`${col} = ?`); params.push(sqlValue(filter.value)); break;
    case 'neq': where.push(`${col} <> ?`); params.push(sqlValue(filter.value)); break;
    case 'gt': where.push(`${col} > ?`); params.push(sqlValue(filter.value)); break;
    case 'gte': where.push(`${col} >= ?`); params.push(sqlValue(filter.value)); break;
    case 'lt': where.push(`${col} < ?`); params.push(sqlValue(filter.value)); break;
    case 'lte': where.push(`${col} <= ?`); params.push(sqlValue(filter.value)); break;
    case 'in': {
      const values = Array.isArray(filter.value) ? filter.value : [];
      if (!values.length) where.push('1=0');
      else {
        where.push(`${col} IN (${values.map(() => '?').join(',')})`);
        params.push(...values.map(sqlValue));
      }
      break;
    }
    case 'is':
      where.push(filter.value === null ? `${col} IS NULL` : `${col} IS ?`);
      if (filter.value !== null) params.push(sqlValue(filter.value));
      break;
    case 'like':
    case 'ilike':
      where.push(`${col} LIKE ?`);
      params.push(String(filter.value));
      break;
    default:
      throw new AccountScopedQueryError('Unsupported filter operation');
  }
}

export async function executeAccountScopedQuery(req: QueryRequest, accountId: string, userId?: string): Promise<{data:unknown; count?:number}> {
  if (!IDENTIFIER.test(req.table)) throw new AccountScopedQueryError('Invalid table name');
  if (!SUPPORTED_TABLES.has(req.table)) throw new AccountScopedQueryError('Unsupported query table');
  const accountScoped = ACCOUNT_SCOPED.has(req.table);
  const parentScope = PARENT_ACCOUNT_SCOPED.get(req.table);
  const userScoped = USER_SCOPED.has(req.table);
  const operation = req.operation ?? 'select';
  const returningColumns = req.returning?.split(',').map((column) => column.trim());
  if(req.returning && (operation==='select' || !returningColumns?.length || (returningColumns.includes('*') ? returningColumns.length!==1 : !returningColumns.every((column)=>IDENTIFIER.test(column))))){
    throw new AccountScopedQueryError('Invalid mutation return columns');
  }
  const accountFilter = req.table === 'accounts'
    ? { column:'id', op:'eq' as const, value:accountId }
    : accountScoped ? { column:'account_id', op:'eq' as const, value:accountId } : null;
  const filters = [...(req.filters ?? [])];
  const anyOf = req.anyOf ?? [];
  if (parentScope && filters.some((filter) => filter.column === 'account_id')) {
    throw new AccountScopedQueryError('Account ownership is derived from the parent record');
  }
  if(accountFilter) filters.push(accountFilter);

  const where:string[]=[]; const params:ExecuteValues[]=[];
  for (const filter of filters) {
    addFilter(where, params, filter);
  }
  for (const alternatives of anyOf) {
    if (!alternatives.length || alternatives.some((conjunction) => !conjunction.length)) {
      throw new AccountScopedQueryError('OR filter groups must contain at least one predicate');
    }
    const orClauses = alternatives.map((conjunction) => {
      const andClauses: string[] = [];
      for (const filter of conjunction) addFilter(andClauses, params, filter);
      return `(${andClauses.join(' AND ')})`;
    });
    where.push(`(${orClauses.join(' OR ')})`);
  }
  if(parentScope){
    where.push(`EXISTS (SELECT 1 FROM ${ident(parentScope.parentTable)} AS ${ident('_account_parent')} WHERE ${ident('_account_parent')}.${ident('id')} = ${ident(req.table)}.${ident(parentScope.foreignKey)} AND ${ident('_account_parent')}.${ident('account_id')} = ?)`);
    params.push(accountId);
  }
  if (req.table === 'contact_custom_values') {
    where.push(`EXISTS (SELECT 1 FROM ${ident('custom_fields')} AS ${ident('_account_field')} WHERE ${ident('_account_field')}.${ident('id')} = ${ident(req.table)}.${ident('custom_field_id')} AND ${ident('_account_field')}.${ident('account_id')} = ?)`);
    params.push(accountId);
  }
  if(userScoped){
    if(req.table==='profiles' && userId){ filters.push({column:'user_id',op:'eq',value:userId}); where.push(`${ident('user_id')} = ?`); params.push(userId); }
  }
  const whereSql=where.length?` WHERE ${where.join(' AND ')}`:'';

  if(operation==='select'){
    const inboxConversationSelect =
      req.table === 'conversations' && req.columns === CONVERSATION_SELECT;
    if(!req.columns || req.columns==='*' || inboxConversationSelect) {
    } else if(!req.columns.split(',').every(v=>IDENTIFIER.test(v.trim()))) throw new AccountScopedQueryError('Invalid select columns');
    const select=inboxConversationSelect
      ? '`conversations`.*'
      : req.columns==='*'||!req.columns
        ? '*'
        : req.columns.split(',').map(v=>ident(v.trim())).join(',');
    let sql=`SELECT ${select} FROM ${ident(req.table)}${whereSql}`;
    if(req.order?.length) sql+=` ORDER BY ${req.order.map(o=>`${ident(o.column)} ${o.ascending===false?'DESC':'ASC'}`).join(', ')}`;
    if(typeof req.limit==='number' && req.limit>=0) sql+=` LIMIT ${Math.max(0,Math.min(req.limit,1000))}`;
    if(typeof req.offset==='number' && req.offset>=0) sql+=` OFFSET ${Math.max(0,req.offset)}`;
    const [rows] = await pool.execute(sql, params);
    let count: number | undefined;
    if (req.count) {
      const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS count FROM ${ident(req.table)}${whereSql}`,
        params,
      );
      const countValue = (countRows as { count?: unknown }[])[0]?.count;
      count = typeof countValue === 'number' ? countValue : Number(countValue ?? 0);
    }
    if (!inboxConversationSelect) return { data: rows, ...(count === undefined ? {} : { count }) };

    const conversations = rows as Record<string, unknown>[];
    const contactIds = [...new Set(
      conversations
        .map((conversation) => conversation.contact_id)
        .filter((id): id is string => typeof id === 'string'),
    )];
    if (!contactIds.length) {
      return {
        data: conversations.map((conversation) => ({ ...conversation, contact: null })),
      };
    }

    const placeholders = contactIds.map(() => '?').join(', ');
    const [contactRows] = await pool.execute(
      `SELECT * FROM \`contacts\`
       WHERE \`account_id\` = ? AND \`id\` IN (${placeholders})`,
      [accountId, ...contactIds],
    );
    const contacts = new Map<
      string,
      Record<string, unknown> & { contact_tags: { tags: Record<string, unknown> }[] }
    >();
    for (const contact of contactRows as Record<string, unknown>[]) {
      if (typeof contact.id === 'string') {
        contacts.set(contact.id, { ...contact, contact_tags: [] });
      }
    }

    const ownedContactIds = [...contacts.keys()];
    if (ownedContactIds.length) {
      const tagPlaceholders = ownedContactIds.map(() => '?').join(', ');
      const [tagRows] = await pool.execute(
        `SELECT ct.\`contact_id\`, t.*
         FROM \`contact_tags\` AS ct
         INNER JOIN \`tags\` AS t ON t.\`id\` = ct.\`tag_id\`
         WHERE t.\`account_id\` = ?
           AND ct.\`contact_id\` IN (${tagPlaceholders})`,
        [accountId, ...ownedContactIds],
      );
      for (const row of tagRows as Record<string, unknown>[]) {
        const contact = contacts.get(String(row.contact_id));
        if (!contact || typeof row.contact_id !== 'string') continue;
        const tag = { ...row };
        delete tag.contact_id;
        contact.contact_tags.push({ tags: tag });
      }
    }

    return {
      data: conversations.map((conversation) => ({
        ...conversation,
        contact:
          typeof conversation.contact_id === 'string'
            ? contacts.get(conversation.contact_id) ?? null
            : null,
      })),
      ...(count === undefined ? {} : { count }),
    };
  }

  const inputRows = Array.isArray(req.values) ? req.values : [req.values ?? {}];
  const rows=inputRows.map((row)=>{
    const values={...row};
    for(const key of Object.keys(values)){ if(!IDENTIFIER.test(key)) throw new AccountScopedQueryError('Invalid value column'); }
    if(accountScoped){
      if(req.table==='accounts'){
        if(values.id!==undefined && values.id!==accountId) throw new AccountScopedQueryError('Cross-account write blocked');
        values.id=accountId;
      } else {
        if(values.account_id!==undefined && values.account_id!==accountId) throw new AccountScopedQueryError('Cross-account write blocked');
        values.account_id=accountId;
      }
    }
    if(parentScope && values.account_id !== undefined){
      if(values.account_id !== accountId) throw new AccountScopedQueryError('Cross-account write blocked');
      delete values.account_id;
    }
    if(operation==='insert' && values.id===undefined) values.id=randomUUID();
    return values;
  });
  if(operation==='insert'||operation==='upsert'){
    if(!rows.length || !Object.keys(rows[0]).length) throw new AccountScopedQueryError('No insert values');
    const keys=Object.keys(rows[0]);
    if(rows.some((row)=>Object.keys(row).length!==keys.length || keys.some((key)=>!(key in row)))) throw new AccountScopedQueryError('Inconsistent insert values');
    if(parentScope){
      const providedParentIds = rows.map((row) => row[parentScope.foreignKey]);
      if(providedParentIds.some((id) => typeof id !== 'string' || id.length === 0)){
        throw new AccountScopedQueryError(`A valid ${parentScope.foreignKey} is required`);
      }
      const parentIds = [...new Set(providedParentIds.filter((id): id is string => typeof id === 'string'))];
      const [parentRows] = await pool.execute(
        `SELECT ${ident('id')} FROM ${ident(parentScope.parentTable)} WHERE ${ident('account_id')} = ? AND ${ident('id')} IN (${parentIds.map(() => '?').join(',')})`,
        [accountId, ...parentIds],
      );
      if((parentRows as {id:string}[]).length !== parentIds.length){
        throw new AccountScopedQueryError('Cross-account write blocked');
      }
      if (req.table === 'contact_custom_values') {
        const fieldIds = rows.map((row) => row.custom_field_id);
        if (fieldIds.some((id) => typeof id !== 'string' || id.length === 0)) {
          throw new AccountScopedQueryError('A valid custom_field_id is required');
        }
        const uniqueFieldIds = [...new Set(fieldIds as string[])];
        const [fieldRows] = await pool.execute(
          `SELECT ${ident('id')} FROM ${ident('custom_fields')} WHERE ${ident('account_id')} = ? AND ${ident('id')} IN (${uniqueFieldIds.map(() => '?').join(',')})`,
          [accountId, ...uniqueFieldIds],
        );
        if ((fieldRows as { id: string }[]).length !== uniqueFieldIds.length) {
          throw new AccountScopedQueryError('Cross-account write blocked');
        }
      }
      if(operation === 'upsert' && keys.includes('id')){
        const rowIds = [...new Set(rows.map((row) => row.id).filter((id): id is string => typeof id === 'string'))];
        if(rowIds.length !== rows.length){
          throw new AccountScopedQueryError('A valid id is required for child upserts');
        }
        const [existingRows] = await pool.execute(
          `SELECT ${ident(req.table)}.${ident('id')} AS ${ident('id')}, ${ident(parentScope.parentTable)}.${ident('account_id')} AS ${ident('account_id')} FROM ${ident(req.table)} LEFT JOIN ${ident(parentScope.parentTable)} ON ${ident(parentScope.parentTable)}.${ident('id')} = ${ident(req.table)}.${ident(parentScope.foreignKey)} WHERE ${ident(req.table)}.${ident('id')} IN (${rowIds.map(() => '?').join(',')})`,
          rowIds,
        );
        if((existingRows as {id:string;account_id:string|null}[]).some((row) => row.account_id !== accountId)){
          throw new AccountScopedQueryError('Cross-account write blocked');
        }
      }
    }
    const placeholders=keys.map(()=>'?').join(',');
    const params:ExecuteValues[]=rows.flatMap((row)=>keys.map((key)=>sqlValue(row[key])));
    let sql=`INSERT INTO ${ident(req.table)} (${keys.map(ident).join(', ')}) VALUES ${rows.map(()=>`(${placeholders})`).join(', ')}`;
    if(operation==='upsert'){
      const updateKeys=keys.filter((key)=>req.table==='accounts'?key!=='id':key!=='account_id'&&key!=='id');
      if(updateKeys.length) sql+=` ON DUPLICATE KEY UPDATE ${updateKeys.map((key)=>`${ident(key)}=VALUES(${ident(key)})`).join(', ')}`;
      else sql+=` ON DUPLICATE KEY UPDATE ${ident(keys[0])}=VALUES(${ident(keys[0])})`;
    }
    if(returningColumns && operation==='upsert' && rows.some((row)=>typeof row.id!=='string')){
      throw new AccountScopedQueryError('A valid id is required to return upserted rows');
    }
    const [result]=await pool.execute(sql,params);
    if(returningColumns){
      const rowIds: string[]=[];
      for(const row of rows){
        if(typeof row.id!=='string') throw new AccountScopedQueryError('A valid id is required to return inserted rows');
        rowIds.push(row.id);
      }
      const {where:returnWhere,params:returnParams}=returningScope(req.table,rowIds,accountId,userId);
      const select=returningColumns[0]==='*'?'*':returningColumns.map(ident).join(', ');
      const [returnedRows]=await pool.execute(
        `SELECT ${select} FROM ${ident(req.table)} WHERE ${returnWhere.join(' AND ')}`,
        returnParams,
      );
      return {data:returnedRows};
    }
    return {data:{insertedRows:(result as {affectedRows?:number}).affectedRows ?? rows.length}};
  }
  const values={...rows[0]};
  if(operation==='update'||operation==='delete'){
    let sql:string;
    if(operation==='update'){
      const updatedIds: string[] = [];
      if(returningColumns){
        const [matchingRows]=await pool.execute(`SELECT ${ident('id')} FROM ${ident(req.table)}${whereSql}`,params);
        for(const row of matchingRows as {id:unknown}[]){
          if(typeof row.id!=='string') throw new AccountScopedQueryError('A valid id is required to return updated rows');
          updatedIds.push(row.id);
        }
      }
      delete values.account_id; const keys=Object.keys(values); if(!keys.length) throw new AccountScopedQueryError('No update values');
      if(parentScope && values[parentScope.foreignKey] !== undefined){
        const parentId = values[parentScope.foreignKey];
        if(typeof parentId !== 'string' || parentId.length === 0){
          throw new AccountScopedQueryError(`A valid ${parentScope.foreignKey} is required`);
        }
        const [parentRows] = await pool.execute(
          `SELECT ${ident('id')} FROM ${ident(parentScope.parentTable)} WHERE ${ident('account_id')} = ? AND ${ident('id')} = ?`,
          [accountId, parentId],
        );
        if((parentRows as {id:string}[]).length !== 1){
          throw new AccountScopedQueryError('Cross-account write blocked');
        }
      }
      sql=`UPDATE ${ident(req.table)} SET ${keys.map(k=>`${ident(k)}=?`).join(', ')}${whereSql}`; params.unshift(...Object.values(values).map(sqlValue));
      const [result]=await pool.execute(sql,params);
      if(returningColumns && updatedIds.length){
        const {where:returnWhere,params:returnParams}=returningScope(req.table,updatedIds,accountId,userId);
        const select=returningColumns[0]==='*'?'*':returningColumns.map(ident).join(', ');
        const [returnedRows]=await pool.execute(
          `SELECT ${select} FROM ${ident(req.table)} WHERE ${returnWhere.join(' AND ')}`,
          returnParams,
        );
        return {data:returnedRows};
      }
      return {data: returningColumns ? [] : {affectedRows:(result as {affectedRows:number}).affectedRows}};
    } else {
      if(returningColumns){
        const select=returningColumns[0]==='*'?'*':returningColumns.map(ident).join(', ');
        const [rowsToReturn]=await pool.execute(`SELECT ${select} FROM ${ident(req.table)}${whereSql}`,params);
        await pool.execute(`DELETE FROM ${ident(req.table)}${whereSql}`,params);
        return {data:rowsToReturn};
      }
      sql=`DELETE FROM ${ident(req.table)}${whereSql}`;
      const [result]=await pool.execute(sql,params);
      return {data:{affectedRows:(result as {affectedRows:number}).affectedRows}};
    }
  }
  throw new AccountScopedQueryError('Unsupported operation');
}
