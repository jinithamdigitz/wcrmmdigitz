import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import pool from '@/lib/db/mysql';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

interface EmailChangeRow extends RowDataPacket {
  id: string;
  user_id: string;
  pending_email: string;
  old_token_hash: string;
  new_token_hash: string;
  old_confirmed_at: Date | string | null;
  new_confirmed_at: Date | string | null;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    token?: unknown;
  } | null;
  const token = body?.token;
  if (typeof token !== 'string' || token.length < 32 || token.length > 128) {
    return NextResponse.json(
      { error: 'Invalid confirmation link' },
      { status: 400 }
    );
  }

  const tokenHash = hashToken(token);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<EmailChangeRow[]>(
      `SELECT id, user_id, pending_email, old_token_hash, new_token_hash,
              old_confirmed_at, new_confirmed_at
       FROM auth_email_changes
       WHERE (old_token_hash = ? OR new_token_hash = ?)
         AND expires_at > CURRENT_TIMESTAMP(3)
       LIMIT 1 FOR UPDATE`,
      [tokenHash, tokenHash]
    );
    const change = rows[0];
    if (!change) {
      await connection.rollback();
      return NextResponse.json(
        { error: 'This email confirmation link is invalid or expired' },
        { status: 400 }
      );
    }

    const isOldAddress = change.old_token_hash === tokenHash;
    if (isOldAddress) {
      await connection.execute(
        `UPDATE auth_email_changes SET old_confirmed_at = CURRENT_TIMESTAMP(3)
         WHERE id = ? AND old_confirmed_at IS NULL`,
        [change.id]
      );
    } else {
      await connection.execute(
        `UPDATE auth_email_changes SET new_confirmed_at = CURRENT_TIMESTAMP(3)
         WHERE id = ? AND new_confirmed_at IS NULL`,
        [change.id]
      );
    }

    const oldConfirmed = isOldAddress || Boolean(change.old_confirmed_at);
    const newConfirmed = !isOldAddress || Boolean(change.new_confirmed_at);
    let emailUpdated = false;

    if (oldConfirmed && newConfirmed) {
      const [duplicateRows] = await connection.execute(
        'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1 FOR UPDATE',
        [change.pending_email, change.user_id]
      );
      if ((duplicateRows as unknown[]).length) {
        await connection.execute(
          'DELETE FROM auth_email_changes WHERE id = ?',
          [change.id]
        );
        await connection.commit();
        return NextResponse.json(
          { error: 'This email address is already in use' },
          { status: 409 }
        );
      }

      await connection.execute<ResultSetHeader>(
        'UPDATE users SET email = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
        [change.pending_email, change.user_id]
      );
      await connection.execute(
        'DELETE FROM auth_action_tokens WHERE user_id = ?',
        [change.user_id]
      );
      const [profileResult] = await connection.execute<ResultSetHeader>(
        'UPDATE profiles SET email = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE user_id = ?',
        [change.pending_email, change.user_id]
      );
      if (profileResult.affectedRows === 0) {
        throw new Error('Profile missing for email change');
      }
      await connection.execute('DELETE FROM auth_email_changes WHERE id = ?', [
        change.id,
      ]);
      emailUpdated = true;
    }

    await connection.commit();
    return NextResponse.json({
      success: true,
      emailUpdated,
      confirmationRequired: !emailUpdated,
    });
  } catch (error) {
    await connection.rollback().catch(() => undefined);
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ER_DUP_ENTRY'
    ) {
      return NextResponse.json(
        { error: 'This email address is already in use' },
        { status: 409 }
      );
    }
    console.error('[auth/email-change/confirm] Confirmation failed:', error);
    return NextResponse.json(
      { error: 'Unable to confirm the email change right now' },
      { status: 500 }
    );
  } finally {
    connection.release();
  }
}
