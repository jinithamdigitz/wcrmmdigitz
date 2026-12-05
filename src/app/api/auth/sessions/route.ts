import { NextResponse } from 'next/server';
import pool from '@/lib/db/mysql';
import {
  clearSessionCookie,
  getCurrentSession,
} from '@/lib/auth/mysql-session';

export async function DELETE() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    await pool.execute('DELETE FROM auth_sessions WHERE user_id = ?', [
      session.user.id,
    ]);
    await clearSessionCookie();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[auth/sessions] Session revocation failed:', error);
    return NextResponse.json(
      { error: 'Unable to sign out all devices right now' },
      { status: 500 }
    );
  }
}
