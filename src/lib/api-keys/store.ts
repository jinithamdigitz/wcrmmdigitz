import 'server-only';

import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db/mysql';

export interface ApiKeyRow {
  id: string;
  account_id: string;
  created_by: string | null;
  name: string;
  scopes: string[];
  expires_at: string | null;
  revoked_at: string | null;
}

interface ApiKeyDbRow extends RowDataPacket {
  id: string;
  account_id: string;
  created_by: string | null;
  name: string;
  scopes: unknown;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
}

function parseScopes(value: unknown): string[] {
  let scopes = value;
  if (typeof scopes === 'string') {
    try {
      scopes = JSON.parse(scopes) as unknown;
    } catch {
      throw new Error('Invalid scopes JSON stored for API key');
    }
  }
  if (
    !Array.isArray(scopes) ||
    !scopes.every((scope): scope is string => typeof scope === 'string')
  ) {
    throw new Error('Invalid scopes value stored for API key');
  }
  return scopes;
}

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

export async function findActiveKeyByHash(
  hash: string
): Promise<ApiKeyRow | null> {
  const [rows] = await pool.execute<ApiKeyDbRow[]>(
    `SELECT id, account_id, created_by, name, scopes, expires_at, revoked_at
     FROM api_keys
     WHERE key_hash = ?
       AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP(3))
     LIMIT 1`,
    [hash]
  );
  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    account_id: row.account_id,
    created_by: row.created_by,
    name: row.name,
    scopes: parseScopes(row.scopes),
    expires_at: toIso(row.expires_at),
    revoked_at: toIso(row.revoked_at),
  };
}

export async function getAccountName(
  accountId: string
): Promise<string | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT name FROM accounts WHERE id = ? LIMIT 1',
    [accountId]
  );
  const account = rows[0] as { name: string } | undefined;
  return account?.name ?? null;
}

export function touchLastUsed(id: string): void {
  void pool
    .execute(
      'UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
      [id]
    )
    .catch((error: unknown) => {
      console.warn('[api-keys/store] last_used_at update failed:', error);
    });
}
