import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { requireRole, toErrorResponse } from "@/lib/auth/mysql-account";
import { isAccountRole } from "@/lib/auth/roles";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ctx = await requireRole("admin");
    const limit = checkRateLimit(`admin:memberRole:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;
    if (userId === ctx.userId) {
      return NextResponse.json({ error: "Cannot change your own role" }, { status: 400 });
    }

    const body = (await request.json().catch(() => null)) as { role?: unknown } | null;
    const role = body?.role;
    if (!isAccountRole(role)) {
      return NextResponse.json({ error: "'role' must be one of owner, admin, agent, viewer" }, { status: 400 });
    }
    if (role === "owner") {
      return NextResponse.json({ error: "Use POST /api/account/transfer-ownership to promote a member to owner" }, { status: 400 });
    }

    const [rows] = await pool.execute(
      "SELECT account_id, account_role FROM profiles WHERE user_id = ? LIMIT 1",
      [userId],
    );
    const target = (rows as Array<{ account_id: string | null; account_role: string | null }>)[0];
    if (!target?.account_id) {
      return NextResponse.json({ error: "Target user not found" }, { status: 400 });
    }
    if (target.account_id !== ctx.accountId) {
      return NextResponse.json({ error: "Target user is not a member of your account" }, { status: 403 });
    }
    if (target.account_role === "owner") {
      return NextResponse.json({ error: "Use transfer ownership to demote an owner" }, { status: 400 });
    }

    await pool.execute(
      "UPDATE profiles SET account_role = ? WHERE user_id = ? AND account_id = ? AND account_role <> 'owner'",
      [role, userId, ctx.accountId],
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  const connection = await pool.getConnection();
  try {
    const ctx = await requireRole("admin");
    const limit = checkRateLimit(`admin:memberRemove:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;
    if (userId === ctx.userId) {
      return NextResponse.json({ error: "Cannot remove yourself; transfer ownership or leave the account instead" }, { status: 400 });
    }

    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT p.account_id, p.account_role, p.full_name, p.email
       FROM profiles p WHERE p.user_id = ? FOR UPDATE`,
      [userId],
    );
    const target = (rows as Array<{ account_id: string | null; account_role: string | null; full_name: string | null; email: string | null }>)[0];

    if (!target?.account_id) {
      await connection.rollback();
      return NextResponse.json({ error: "Target user not found" }, { status: 400 });
    }
    if (target.account_id !== ctx.accountId) {
      await connection.rollback();
      return NextResponse.json({ error: "Target user is not a member of your account" }, { status: 403 });
    }
    if (target.account_role === "owner") {
      await connection.rollback();
      return NextResponse.json({ error: "Cannot remove the account owner; transfer ownership first" }, { status: 400 });
    }

    const newAccountId = crypto.randomUUID();
    const accountName = (target.full_name || "").trim() || target.email || "My account";
    await connection.execute(
      "INSERT INTO accounts (id, name, owner_user_id) VALUES (?, ?, ?)",
      [newAccountId, accountName, userId],
    );
    await connection.execute(
      "UPDATE profiles SET account_id = ?, account_role = 'owner' WHERE user_id = ?",
      [newAccountId, userId],
    );
    await connection.commit();
    return NextResponse.json({ ok: true, newPersonalAccountId: newAccountId });
  } catch (err) {
    await connection.rollback().catch(() => undefined);
    return toErrorResponse(err);
  } finally {
    connection.release();
  }
}
