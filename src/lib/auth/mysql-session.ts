import 'server-only';

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import pool from '@/lib/db/mysql';
import { isAccountRole } from '@/lib/auth/roles';
import {
  canAccessAnyMenuRoute,
  MenuVisibilityNotFoundError,
} from '@/lib/menu-visibility-store';

const SESSION_COOKIE = 'wcrm_session';
const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 7; // 7 days

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface AuthenticatedUser {
  id: string;
  email: string;
}

export interface MySqlSession {
  user: AuthenticatedUser;
  sessionId: string;
}

/**
 * Creates a session and sets a secure, HTTP-only cookie.
 * Call only after successfully verifying the user's password.
 */
export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const sessionId = randomUUID();

  const expiresAt = new Date(Date.now() + SESSION_DURATION_SECONDS * 1000);

  await pool.execute(
    `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
     VALUES (?, ?, ?, ?)`,
    [sessionId, userId, tokenHash, expiresAt]
  );

  const cookieStore = await cookies();

  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

/**
 * Validates the current session against MySQL.
 * Returns null when the session is missing, expired, or invalid.
 */
export async function getCurrentSession(): Promise<MySqlSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;

  if (!token || token.length > 128) {
    return null;
  }

  const tokenHash = hashToken(token);

  const [rows] = await pool.execute(
    `SELECT
       s.id AS session_id,
       u.id AS user_id,
       u.email
     FROM auth_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?
       AND s.expires_at > CURRENT_TIMESTAMP(3)
     LIMIT 1`,
    [tokenHash]
  );

  const sessions = rows as Array<{
    session_id: string;
    user_id: string;
    email: string;
  }>;

  const session = sessions[0];

  if (!session) {
    return null;
  }

  const requiredMenus = (await headers())
    .get('x-wcrm-required-menus')
    ?.split(',')
    .filter(Boolean);
  if (requiredMenus?.length) {
    const [profileRows] = await pool.execute(
      `SELECT account_id, account_role
       FROM profiles
       WHERE user_id = ?
       LIMIT 1`,
      [session.user_id]
    );
    const profile = (
      profileRows as Array<{
        account_id: string | null;
        account_role: string | null;
      }>
    )[0];
    if (
      !profile?.account_id ||
      !isAccountRole(profile.account_role) ||
      (profile.account_role !== 'owner' &&
        !(await canAccessAnyMenuRoute(
          profile.account_id,
          profile.account_role,
          requiredMenus
        )))
    ) {
      throw new MenuVisibilityNotFoundError();
    }
  }

  await pool.execute(
    'UPDATE auth_sessions SET last_used_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
    [session.session_id]
  );

  return {
    user: {
      id: session.user_id,
      email: session.email,
    },
    sessionId: session.session_id,
  };
}

/**
 * Deletes the current session and clears the browser cookie.
 */
export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;

  if (token && token.length <= 128) {
    await pool.execute('DELETE FROM auth_sessions WHERE token_hash = ?', [
      hashToken(token),
    ]);
  }

  await clearSessionCookie();
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: new Date(0),
  });
}
