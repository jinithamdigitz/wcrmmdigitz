import { NextResponse } from 'next/server';
import { verify } from 'argon2';
import pool from '@/lib/db/mysql';
import { createSession } from '@/lib/auth/mysql-session';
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
  try {
    const ipLimit = checkRateLimit(
      `auth:login:ip:${getClientIp(request)}`,
      RATE_LIMITS.authAttempt
    );
    if (!ipLimit.success) return rateLimitResponse(ipLimit);

    const body = await request.json();
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password || email.length > 255 || password.length > 1024) {
      return NextResponse.json(
        { error: 'Invalid email or password' },
        { status: 400 }
      );
    }

    const emailLimit = checkRateLimit(
      `auth:login:email:${email}`,
      RATE_LIMITS.authAttempt
    );
    if (!emailLimit.success) return rateLimitResponse(emailLimit);

    const [rows] = await pool.execute(
      `SELECT id, password_hash
       FROM users
       WHERE email = ?
       LIMIT 1`,
      [email]
    );

    const users = rows as Array<{
      id: string;
      password_hash: string | null;
    }>;

    const user = users[0];

    // Use the same public error for unknown users and incorrect passwords.
    if (!user?.password_hash) {
      return NextResponse.json(
        { error: 'Invalid email or password' },
        { status: 401 }
      );
    }

    let passwordMatches = false;

    try {
      passwordMatches = await verify(user.password_hash, password);
    } catch {
      // A missing or invalid hash must never authenticate a user.
      passwordMatches = false;
    }

    if (!passwordMatches) {
      return NextResponse.json(
        { error: 'Invalid email or password' },
        { status: 401 }
      );
    }

    await createSession(user.id);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[auth/login] Login failed:', error);

    return NextResponse.json(
      { error: 'Unable to sign in right now' },
      { status: 500 }
    );
  }
}
