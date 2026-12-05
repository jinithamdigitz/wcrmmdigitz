import { NextResponse } from 'next/server';
import pool from '@/lib/db/mysql';
import { getCurrentSession } from '@/lib/auth/mysql-session';

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    fullName?: unknown;
    avatarUrl?: unknown;
  } | null;
  const fullName =
    typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const avatarUrl = body?.avatarUrl;

  if (!fullName || fullName.length > 120) {
    return NextResponse.json(
      { error: 'Display name must be between 1 and 120 characters' },
      { status: 400 }
    );
  }
  if (
    avatarUrl !== null &&
    (typeof avatarUrl !== 'string' || avatarUrl.length > 4096)
  ) {
    return NextResponse.json({ error: 'Invalid avatar URL' }, { status: 400 });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [profileRows] = await connection.execute(
      'SELECT id FROM profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [session.user.id]
    );
    if (!(profileRows as unknown[]).length) {
      await connection.rollback();
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    await connection.execute(
      `UPDATE profiles
       SET full_name = ?, avatar_url = ?, updated_at = CURRENT_TIMESTAMP(3)
       WHERE user_id = ?`,
      [fullName, avatarUrl, session.user.id]
    );

    await connection.execute(
      'UPDATE users SET full_name = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
      [fullName, session.user.id]
    );
    await connection.commit();
    return NextResponse.json({ success: true });
  } catch (error) {
    await connection.rollback().catch(() => undefined);
    console.error('[auth/profile] Profile update failed:', error);
    return NextResponse.json(
      { error: 'Unable to save your profile right now' },
      { status: 500 }
    );
  } finally {
    connection.release();
  }
}
