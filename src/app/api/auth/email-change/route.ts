import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import pool from '@/lib/db/mysql';
import { getCurrentSession } from '@/lib/auth/mysql-session';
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function emailFailure(error: unknown): NextResponse {
  if (error instanceof EmailConfigurationError) {
    return NextResponse.json(
      { error: 'Email change confirmation is not configured' },
      { status: 503 }
    );
  }
  console.error('[auth/email-change] Confirmation delivery failed:', error);
  return NextResponse.json(
    { error: 'Unable to send email confirmation right now' },
    { status: 502 }
  );
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const limit = checkRateLimit(
    `auth:email-change:${session.user.id}`,
    RATE_LIMITS.emailChange
  );
  if (!limit.success) return rateLimitResponse(limit);

  const body = (await request.json().catch(() => null)) as {
    email?: unknown;
  } | null;
  const email =
    typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || email.length > 255 || !EMAIL_RE.test(email)) {
    return NextResponse.json(
      { error: 'Enter a valid email address' },
      { status: 400 }
    );
  }
  if (email === session.user.email.toLowerCase()) {
    return NextResponse.json(
      { error: 'This is already your current email address' },
      { status: 400 }
    );
  }

  let changeId = '';
  try {
    assertAuthEmailConfigured();
    const oldToken = randomBytes(32).toString('base64url');
    const newToken = randomBytes(32).toString('base64url');
    const oldConfirmUrl = getAuthActionUrl('/auth/confirm-email', oldToken);
    const newConfirmUrl = getAuthActionUrl('/auth/confirm-email', newToken);
    changeId = randomUUID();

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existingRows] = await connection.execute(
        'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1 FOR UPDATE',
        [email, session.user.id]
      );
      if ((existingRows as unknown[]).length) {
        await connection.rollback();
        return NextResponse.json(
          { error: 'An account with this email already exists' },
          { status: 409 }
        );
      }

      await connection.execute(
        'DELETE FROM auth_email_changes WHERE user_id = ?',
        [session.user.id]
      );
      await connection.execute(
        `INSERT INTO auth_email_changes
          (id, user_id, pending_email, old_token_hash, new_token_hash, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          changeId,
          session.user.id,
          email,
          hashToken(oldToken),
          hashToken(newToken),
          new Date(Date.now() + 24 * 60 * 60 * 1000),
        ]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }

    const safeOldUrl = escapeEmailHtml(oldConfirmUrl);
    const safeNewUrl = escapeEmailHtml(newConfirmUrl);
    try {
      await Promise.all([
        sendAuthEmail({
          to: session.user.email,
          subject: 'Confirm your WCRM email change',
          text: `A request was made to change your WCRM email to ${email}. Confirm that you initiated this change: ${oldConfirmUrl}`,
          html: `<p>A request was made to change your WCRM email address to <strong>${escapeEmailHtml(email)}</strong>.</p><p>Confirm that you initiated this change: <a href="${safeOldUrl}">confirm the change</a>.</p>`,
        }),
        sendAuthEmail({
          to: email,
          subject: 'Confirm your new WCRM email address',
          text: `Confirm this address for your WCRM account: ${newConfirmUrl}`,
          html: `<p>Confirm this address for your WCRM account: <a href="${safeNewUrl}">confirm email address</a>.</p>`,
        }),
      ]);
    } catch (error) {
      await pool
        .execute('DELETE FROM auth_email_changes WHERE id = ?', [changeId])
        .catch((cleanupError: unknown) => {
          console.error(
            '[auth/email-change] Token cleanup failed:',
            cleanupError
          );
        });
      return emailFailure(error);
    }

    return NextResponse.json(
      { success: true, emailChangePending: true },
      { status: 202 }
    );
  } catch (error) {
    if (error instanceof EmailConfigurationError) return emailFailure(error);
    console.error('[auth/email-change] Request failed:', error);
    return NextResponse.json(
      { error: 'Unable to process the email change right now' },
      { status: 500 }
    );
  }
}
