import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { requireRole, toErrorResponse } from "@/lib/auth/mysql-account";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";

function looksLikeUuid(v: unknown): v is string {
  return typeof v === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

export async function POST(request: Request) {
  const connection = await pool.getConnection();
  try {
    const ctx = await requireRole("owner");
    const limit = checkRateLimit(`admin:transferOwnership:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as { newOwnerUserId?: unknown } | null;
    const newOwnerUserId = body?.newOwnerUserId;
    if (!looksLikeUuid(newOwnerUserId)) {
      return NextResponse.json({ error: "'newOwnerUserId' must be a valid UUID" }, { status: 400 });
    }
    if (newOwnerUserId === ctx.userId) {
      return NextResponse.json({ error: "You are already the owner" }, { status: 400 });
    }

    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT user_id, account_id, account_role
       FROM profiles
       WHERE user_id IN (?, ?)
       ORDER BY user_id
       FOR UPDATE`,
      [ctx.userId, newOwnerUserId],
    );
    const profiles = rows as Array<{ user_id: string; account_id: string | null; account_role: string | null }>;
    const current = profiles.find((p) => p.user_id === ctx.userId);
    const target = profiles.find((p) => p.user_id === newOwnerUserId);

    if (!current?.account_id || current.account_id !== ctx.accountId || current.account_role !== "owner") {
      await connection.rollback();
      return NextResponse.json({ error: "Only the account owner can transfer ownership" }, { status: 403 });
    }
    if (!target?.account_id) {
      await connection.rollback();
      return NextResponse.json({ error: "Target user not found" }, { status: 400 });
    }
    if (target.account_id !== ctx.accountId) {
      await connection.rollback();
      return NextResponse.json({ error: "Target user is not a member of your account" }, { status: 403 });
    }

    await connection.execute(
      "UPDATE profiles SET account_role = 'admin' WHERE user_id = ? AND account_id = ?",
      [ctx.userId, ctx.accountId],
    );
    await connection.execute(
      "UPDATE profiles SET account_role = 'owner' WHERE user_id = ? AND account_id = ?",
      [newOwnerUserId, ctx.accountId],
    );
    await connection.execute(
      "UPDATE accounts SET owner_user_id = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [newOwnerUserId, ctx.accountId],
    );
    await connection.commit();
    return NextResponse.json({ ok: true });
  } catch (err) {
    await connection.rollback().catch(() => undefined);
    return toErrorResponse(err);
  } finally {
    connection.release();
  }
}
