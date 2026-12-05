import { NextResponse } from 'next/server';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import pool from '@/lib/db/mysql';
import { hashInviteToken } from '@/lib/auth/invitations';
import { isOwnerSignupEnabled } from '@/lib/auth/owner-signup';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

function getClientIp(request: Request): string {
  const forwarded = request.headers
    .get('x-forwarded-for')
    ?.split(',')[0]
    ?.trim();
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown';
}

export async function POST(request: Request) {
  let connection;
  const ownerSignupEnabled = isOwnerSignupEnabled();

  try {
    const limit = checkRateLimit(
      `auth:signup:${getClientIp(request)}`,
      RATE_LIMITS.authAttempt
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json();
    const inviteToken =
      typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';

    if (!ownerSignupEnabled && !inviteToken) {
      return NextResponse.json(
        {
          error:
            'Account registration is currently disabled. Please contact your administrator.',
        },
        { status: 403 }
      );
    }

    const fullName =
      typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!fullName || fullName.length > 255) {
      return NextResponse.json(
        { error: 'Please enter a valid full name.' },
        { status: 400 }
      );
    }

    if (
      !email ||
      email.length > 255 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    if (password.length < 8 || password.length > 1024) {
      return NextResponse.json(
        { error: 'Password must be between 8 and 1024 characters.' },
        { status: 400 }
      );
    }

    const userId = randomUUID();
    const profileId = randomUUID();
    const accountId = randomUUID();

    connection = await pool.getConnection();
    await connection.beginTransaction();

    if (!ownerSignupEnabled) {
      const [invites] = await connection.execute(
        `SELECT id FROM account_invitations
         WHERE token_hash = ?
           AND accepted_at IS NULL
           AND expires_at > CURRENT_TIMESTAMP(3)
         LIMIT 1 FOR UPDATE`,
        [hashInviteToken(inviteToken)]
      );

      if (!(invites as Array<{ id: string }>).length) {
        await connection.rollback();
        return NextResponse.json(
          {
            error:
              'Account registration is currently disabled. Please contact your administrator.',
          },
          { status: 403 }
        );
      }
    }

    const [existingUsers] = await connection.execute(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email]
    );

    if ((existingUsers as Array<{ id: string }>).length > 0) {
      await connection.rollback();

      return NextResponse.json(
        { error: 'An account with this email already exists.' },
        { status: 409 }
      );
    }

    const passwordHash = await hash(password);

    await connection.execute(
      `INSERT INTO users
        (id, email, full_name, raw_user_meta_data, password_hash)
       VALUES (?, ?, ?, ?, ?)`,
      [
        userId,
        email,
        fullName,
        JSON.stringify({ full_name: fullName }),
        passwordHash,
      ]
    );

    await connection.execute(
      `INSERT INTO accounts
        (id, name, owner_user_id)
       VALUES (?, ?, ?)`,
      [accountId, fullName, userId]
    );

    await connection.execute(
      `INSERT INTO profiles
        (id, user_id, full_name, email, role, account_id, account_role)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [profileId, userId, fullName, email, 'user', accountId, 'owner']
    );

    await connection.commit();

    return NextResponse.json(
      {
        success: true,
        message: 'Account created successfully. You can now sign in.',
      },
      { status: 201 }
    );
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => undefined);
    }

    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ER_DUP_ENTRY'
    ) {
      return NextResponse.json(
        { error: 'An account with this email already exists.' },
        { status: 409 }
      );
    }

    console.error('[auth/signup] Signup failed:', error);

    return NextResponse.json(
      { error: 'Unable to create your account right now.' },
      { status: 500 }
    );
  } finally {
    connection?.release();
  }
}
