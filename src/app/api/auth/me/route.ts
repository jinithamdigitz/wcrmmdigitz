import { NextResponse } from 'next/server';
import pool from '@/lib/db/mysql';
import { getCurrentSession } from '@/lib/auth/mysql-session';

export async function GET() {
  try {
    const session = await getCurrentSession();

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const [rows] = await pool.execute(
      `SELECT
         p.id,
         p.user_id,
         p.full_name,
         p.email,
         p.avatar_url,
         p.role,
         p.beta_features,
         p.account_id,
         p.account_role,
         a.name AS account_name,
         u.created_at AS user_created_at
       FROM profiles p
       INNER JOIN users u ON u.id = p.user_id
       LEFT JOIN accounts a ON a.id = p.account_id
       WHERE p.user_id = ?
       LIMIT 1`,
      [session.user.id]
    );

    const profiles = rows as Array<{
      id: string;
      user_id: string;
      full_name: string | null;
      email: string;
      avatar_url: string | null;
      role: string | null;
      beta_features: string[] | null;
      account_id: string | null;
      account_role: string | null;
      account_name: string | null;
      user_created_at: Date | string;
    }>;

    const profile = profiles[0];

    if (!profile) {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    return NextResponse.json({
      user: {
        id: session.user.id,
        email: session.user.email,
        created_at:
          profile.user_created_at instanceof Date
            ? profile.user_created_at.toISOString()
            : profile.user_created_at,
      },
      profile: {
        id: profile.id,
        full_name: profile.full_name,
        email: profile.email,
        avatar_url: profile.avatar_url,
        role: profile.role,
        beta_features: profile.beta_features ?? [],
        account_id: profile.account_id,
        account_role: profile.account_role,
      },
      account: profile.account_id
        ? {
            id: profile.account_id,
            name: profile.account_name,
          }
        : null,
    });
  } catch (error) {
    console.error('[auth/me] Failed to load current user:', error);

    return NextResponse.json(
      { error: 'Unable to load your account' },
      { status: 500 }
    );
  }
}
