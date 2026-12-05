import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2';

import pool from '@/lib/db/mysql';
import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/mysql-account';
import { generateApiKey } from '@/lib/api-keys/keys';
import { normalizeScopes } from '@/lib/api-keys/scopes';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const MAX_NAME_LEN = 80;
const MAX_EXPIRY_DAYS = 365;
const SAFE_COLUMNS =
  'id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at';

interface ApiKeyDbRow extends RowDataPacket {
  id: string;
  name: string;
  key_prefix: string;
  scopes: unknown;
  last_used_at: Date | string | null;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
  created_at: Date | string;
}

function serializeKey(row: ApiKeyDbRow) {
  let scopes = row.scopes;
  if (typeof scopes === 'string') scopes = JSON.parse(scopes) as unknown;
  if (
    !Array.isArray(scopes) ||
    !scopes.every((scope): scope is string => typeof scope === 'string')
  ) {
    throw new Error('Invalid scopes value stored for API key');
  }
  return { ...row, scopes };
}

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const [rows] = await pool.execute<ApiKeyDbRow[]>(
      `SELECT ${SAFE_COLUMNS} FROM api_keys
       WHERE account_id = ? ORDER BY created_at DESC`,
      [ctx.accountId]
    );
    return NextResponse.json({ keys: rows.map(serializeKey) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(
      `admin:apiKeyCreate:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
      scopes?: unknown;
      expiresInDays?: unknown;
    } | null;
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > MAX_NAME_LEN) {
      return NextResponse.json(
        { error: `Name must be between 1 and ${MAX_NAME_LEN} characters` },
        { status: 400 }
      );
    }

    const scopes = normalizeScopes(body?.scopes ?? []);
    if (scopes === null) {
      return NextResponse.json(
        { error: "'scopes' must be an array of known scope strings" },
        { status: 400 }
      );
    }

    let expiresAt: Date | null = null;
    const rawExpiry = body?.expiresInDays;
    if (
      typeof rawExpiry === 'number' &&
      Number.isFinite(rawExpiry) &&
      rawExpiry > 0
    ) {
      const days = Math.min(Math.floor(rawExpiry), MAX_EXPIRY_DAYS);
      expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    }

    const { plaintext, hash, prefix } = generateApiKey();
    const id = randomUUID();
    const connection = await pool.getConnection();
    let created: ApiKeyDbRow | undefined;
    try {
      await connection.beginTransaction();
      await connection.execute(
        `INSERT INTO api_keys
          (id, account_id, created_by, name, key_prefix, key_hash, scopes, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          ctx.accountId,
          ctx.userId,
          name,
          prefix,
          hash,
          JSON.stringify(scopes),
          expiresAt,
        ]
      );
      const [rows] = await connection.execute<ApiKeyDbRow[]>(
        `SELECT ${SAFE_COLUMNS} FROM api_keys
         WHERE id = ? AND account_id = ? LIMIT 1`,
        [id, ctx.accountId]
      );
      created = rows[0];
      if (!created) throw new Error('Inserted API key could not be read');
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }

    return NextResponse.json(
      { key: serializeKey(created), plaintext },
      { status: 201 }
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
