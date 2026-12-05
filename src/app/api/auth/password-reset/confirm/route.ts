import { createHash } from 'node:crypto';
import { hash } from 'argon2';
import { NextResponse } from 'next/server';
import { ResultSetHeader, RowDataPacket } from 'mysql2';
import pool from '@/lib/db/mysql';
import { clearSessionCookie } from '@/lib/auth/mysql-session';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 1024;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function getClientIp(request: Request): string {
  const forwarded = request.headers
    .get('x-forwarded-for')
    ?.split(',')[0]
    ?.trim();
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown';
}

interface TokenRow extends RowDataPacket {
  id: string;
  user_id: string;
}

export async function POST(request: Request) {
  const limit = checkRateLimit(
    `auth:password-reset-confirm:${getClientIp(request)}`,
    RATE_LIMITS.passwordReset
  );
  if (!limit.success) return rateLimitResponse(limit);

  const body = (await request.json().catch(() => null)) as {
    token?: unknown;
    password?: unknown;
  } | null;
  const token = body?.token;
  const password = body?.password;

  if (
    typeof token !== 'string' ||
    token.length < 32 ||
    token.length > 128 ||
    typeof password !== 'string' ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return NextResponse.json(
      {
        error: `Invalid reset request; password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`,
      },
      { status: 400 }
    );
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<TokenRow[]>(
      `SELECT id, user_id FROM auth_action_tokens
       WHERE token_hash = ? AND expires_at > CURRENT_TIMESTAMP(3)
       LIMIT 1 FOR UPDATE`,
      [hashToken(token)]
    );
    const action = rows[0];
    if (!action) {
      await connection.rollback();
      return NextResponse.json(
        { error: 'This password reset link is invalid or expired' },
        { status: 400 }
      );
    }

    const passwordHash = await hash(password);
    await connection.execute<ResultSetHeader>(
      'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
      [passwordHash, action.user_id]
    );
    await connection.execute(
      'DELETE FROM auth_action_tokens WHERE user_id = ?',
      [action.user_id]
    );
    await connection.execute('DELETE FROM auth_sessions WHERE user_id = ?', [
      action.user_id,
    ]);
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => undefined);
    console.error('[auth/password-reset/confirm] Reset failed:', error);
    return NextResponse.json(
      { error: 'Unable to reset your password right now' },
      { status: 500 }
    );
  } finally {
    connection.release();
  }

  await clearSessionCookie();
  return NextResponse.json({ success: true });
}
