import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2';
import pool from '@/lib/db/mysql';
import {
  assertAuthEmailConfigured,
  EmailConfigurationError,
  escapeEmailHtml,
  getAuthActionUrl,
  sendAuthEmail,
} from '@/lib/auth/email';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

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

function emailFailure(error: unknown): NextResponse {
  if (error instanceof EmailConfigurationError) {
    return NextResponse.json(
      { error: 'Password reset email is not configured' },
      { status: 503 }
    );
  }
  console.error('[auth/password-reset] Email delivery failed:', error);
  return NextResponse.json(
    { error: 'Unable to send a password reset email right now' },
    { status: 502 }
  );
}

interface UserRow extends RowDataPacket {
  id: string;
  email: string;
}

export async function POST(request: Request) {
  const ipLimit = checkRateLimit(
    `auth:password-reset:ip:${getClientIp(request)}`,
    RATE_LIMITS.passwordReset
  );
  if (!ipLimit.success) return rateLimitResponse(ipLimit);

  const body = (await request.json().catch(() => null)) as {
    email?: unknown;
  } | null;
  const email =
    typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (
    !email ||
    email.length > 255 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return NextResponse.json(
      { error: 'Enter a valid email address' },
      { status: 400 }
    );
  }

  const emailLimit = checkRateLimit(
    `auth:password-reset:email:${email}`,
    RATE_LIMITS.passwordReset
  );
  if (!emailLimit.success) return rateLimitResponse(emailLimit);

  try {
    assertAuthEmailConfigured();
    getAuthActionUrl('/reset-password', 'configuration-check');
    const [rows] = await pool.execute<UserRow[]>(
      'SELECT id, email FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    const user = rows[0];
    if (!user) {
      return NextResponse.json({
        success: true,
        message:
          'If an account exists for this email, a reset link will be sent.',
      });
    }

    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const tokenId = randomUUID();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const connection = await pool.getConnection();

    try {
      await connection.beginTransaction();
      await connection.execute(
        'DELETE FROM auth_action_tokens WHERE user_id = ?',
        [user.id]
      );
      await connection.execute(
        `INSERT INTO auth_action_tokens (id, user_id, token_hash, expires_at)
         VALUES (?, ?, ?, ?)`,
        [tokenId, user.id, tokenHash, expiresAt]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }

    const resetUrl = getAuthActionUrl('/reset-password', token);
    const safeUrl = escapeEmailHtml(resetUrl);
    try {
      await sendAuthEmail({
        to: user.email,
        subject: 'Reset your WCRM password',
        text: `Use this link to reset your password. It expires in one hour: ${resetUrl}`,
        html: `<p>Use this link to reset your WCRM password. It expires in one hour.</p><p><a href="${safeUrl}">Reset password</a></p>`,
      });
    } catch (error) {
      await pool
        .execute('DELETE FROM auth_action_tokens WHERE token_hash = ?', [
          tokenHash,
        ])
        .catch((cleanupError: unknown) => {
          console.error(
            '[auth/password-reset] Token cleanup failed:',
            cleanupError
          );
        });
      return emailFailure(error);
    }

    return NextResponse.json({
      success: true,
      message:
        'If an account exists for this email, a reset link will be sent.',
    });
  } catch (error) {
    if (error instanceof EmailConfigurationError) return emailFailure(error);
    console.error('[auth/password-reset] Request failed:', error);
    return NextResponse.json(
      { error: 'Unable to process the password reset request' },
      { status: 500 }
    );
  }
}
