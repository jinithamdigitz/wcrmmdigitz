import { NextResponse } from 'next/server';
import { hash } from 'argon2';
import { ResultSetHeader, RowDataPacket } from 'mysql2';

import { requireRole, toErrorResponse } from '@/lib/auth/mysql-account';
import pool from '@/lib/db/mysql';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 1024;

interface TargetRow extends RowDataPacket {
  account_id: string | null;
  account_role: string | null;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const ctx = await requireRole('owner');
    const limit = checkRateLimit(
      `owner:memberPassword:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;
    if (userId === ctx.userId) {
      return NextResponse.json(
        { error: 'Use Personal Password Change to change your own password' },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      newPassword?: unknown;
      confirmPassword?: unknown;
    } | null;
    const newPassword = body?.newPassword;
    const confirmPassword = body?.confirmPassword;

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

    if (
      typeof confirmPassword !== 'string' ||
      newPassword !== confirmPassword
    ) {
      return NextResponse.json(
        { error: 'New password and confirmation do not match' },
        { status: 400 }
      );
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<TargetRow[]>(
        `SELECT account_id, account_role
         FROM profiles
         WHERE user_id = ?
         LIMIT 1
         FOR UPDATE`,
        [userId]
      );
      const target = rows[0];

      if (!target?.account_id) {
        await connection.rollback();
        return NextResponse.json(
          { error: 'Target user not found' },
          { status: 404 }
        );
      }
      if (target.account_id !== ctx.accountId) {
        await connection.rollback();
        return NextResponse.json(
          { error: 'Target user is not a member of your account' },
          { status: 403 }
        );
      }
      if (target.account_role === 'owner') {
        await connection.rollback();
        return NextResponse.json(
          { error: 'Owner passwords cannot be reset through this feature' },
          { status: 400 }
        );
      }

      const passwordHash = await hash(newPassword);
      await connection.execute<ResultSetHeader>(
        `UPDATE users
         SET password_hash = ?, updated_at = CURRENT_TIMESTAMP(3)
         WHERE id = ?`,
        [passwordHash, userId]
      );
      await connection.execute(
        'DELETE FROM auth_action_tokens WHERE user_id = ?',
        [userId]
      );
      await connection.execute('DELETE FROM auth_sessions WHERE user_id = ?', [
        userId,
      ]);
      await connection.commit();

      return NextResponse.json({ success: true });
    } catch (error) {
      await connection.rollback().catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    return toErrorResponse(error);
  }
}
