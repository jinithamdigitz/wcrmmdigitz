import { NextResponse } from 'next/server';
import { hash, verify } from 'argon2';
import { ResultSetHeader, RowDataPacket } from 'mysql2';
import pool from '@/lib/db/mysql';
import { getCurrentSession } from '@/lib/auth/mysql-session';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 1024;

interface PasswordRow extends RowDataPacket {
  password_hash: string | null;
}

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    currentPassword?: unknown;
    newPassword?: unknown;
    confirmPassword?: unknown;
  } | null;
  const currentPassword = body?.currentPassword;
  const newPassword = body?.newPassword;
  const confirmPassword = body?.confirmPassword;

  if (
    typeof currentPassword !== 'string' ||
    currentPassword.length === 0 ||
    currentPassword.length > MAX_PASSWORD_LENGTH
  ) {
    return NextResponse.json(
      { error: 'Current password is required' },
      { status: 400 }
    );
  }

  if (
    typeof newPassword !== 'string' ||
    newPassword.length < MIN_PASSWORD_LENGTH ||
    newPassword.length > MAX_PASSWORD_LENGTH
  ) {
    return NextResponse.json(
      {
        error: `New password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`,
      },
      { status: 400 }
    );
  }

  if (typeof confirmPassword !== 'string' || newPassword !== confirmPassword) {
    return NextResponse.json(
      { error: 'New password and confirmation do not match' },
      { status: 400 }
    );
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<PasswordRow[]>(
      'SELECT password_hash FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
      [session.user.id]
    );
    const user = rows[0];

    if (!user?.password_hash) {
      await connection.rollback();
      return NextResponse.json(
        { error: 'Password authentication is not available for this account' },
        { status: 409 }
      );
    }

    let matches = false;
    try {
      matches = await verify(user.password_hash, currentPassword);
    } catch {
      matches = false;
    }
    if (!matches) {
      await connection.rollback();
      return NextResponse.json(
        { error: 'Current password is incorrect' },
        { status: 400 }
      );
    }

    const passwordHash = await hash(newPassword);
    await connection.execute<ResultSetHeader>(
      'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
      [passwordHash, session.user.id]
    );
    await connection.execute(
      'DELETE FROM auth_action_tokens WHERE user_id = ?',
      [session.user.id]
    );
    await connection.execute(
      'DELETE FROM auth_sessions WHERE user_id = ? AND id <> ?',
      [session.user.id, session.sessionId]
    );
    await connection.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    await connection.rollback().catch(() => undefined);
    console.error('[auth/password] Password update failed:', error);
    return NextResponse.json(
      { error: 'Unable to update your password right now' },
      { status: 500 }
    );
  } finally {
    connection.release();
  }
}
