import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { getCurrentSession } from "@/lib/auth/mysql-session";
import { hashInviteToken } from "@/lib/auth/invitations";
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import type { PoolConnection } from "mysql2/promise";

function getClientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  const xri = request.headers.get("x-real-ip");
  if (xri) return xri.trim();
  return "unknown";
}

async function hasAccountData(connection: PoolConnection, accountId: string): Promise<boolean> {
  // Match the original redeem RPC's data-loss guard. Check only tables that exist
  // and have account_id; never silently orphan a populated personal account.
  const tables = [
    "contacts", "conversations", "broadcasts", "automations", "flows",
    "pipelines", "message_templates", "tags", "custom_fields",
    "contact_notes", "whatsapp_config",
  ];
  for (const table of tables) {
    const [existsRows] = await connection.execute(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'account_id'
       LIMIT 1`,
      [table],
    );
    if (!(existsRows as unknown[]).length) continue;
    const [rows] = await connection.execute(
      `SELECT 1 FROM \`${table}\` WHERE account_id = ? LIMIT 1`,
      [accountId],
    );
    if ((rows as unknown[]).length) return true;
  }
  return false;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const limit = checkRateLimit(`redeem:${getClientIp(request)}`, RATE_LIMITS.invitationRedeem);
  if (!limit.success) return rateLimitResponse(limit);

  const { token } = await params;
  if (!token || typeof token !== "string" || token.length > 256) {
    return NextResponse.json({ error: "Missing invitation token" }, { status: 400 });
  }

  const session = await getCurrentSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [inviteRows] = await connection.execute(
      `SELECT id, account_id, role, accepted_at, expires_at
       FROM account_invitations
       WHERE token_hash = ?
       LIMIT 1 FOR UPDATE`,
      [hashInviteToken(token)],
    );
    const invite = (inviteRows as Array<{
      id: string;
      account_id: string;
      role: "admin" | "agent" | "viewer";
      accepted_at: Date | string | null;
      expires_at: Date | string;
    }>)[0];

    if (!invite) {
      await connection.rollback();
      return NextResponse.json({ error: "Invitation not found" }, { status: 400 });
    }
    if (invite.accepted_at) {
      await connection.rollback();
      return NextResponse.json({ error: "Invitation has already been redeemed" }, { status: 400 });
    }
    if (new Date(invite.expires_at).getTime() <= Date.now()) {
      await connection.rollback();
      return NextResponse.json({ error: "Invitation has expired" }, { status: 400 });
    }

    const [profileRows] = await connection.execute(
      `SELECT p.user_id, p.account_id, p.account_role, a.owner_user_id
       FROM profiles p JOIN accounts a ON a.id = p.account_id
       WHERE p.user_id = ? LIMIT 1 FOR UPDATE`,
      [session.user.id],
    );
    const profile = (profileRows as Array<{
      user_id: string;
      account_id: string;
      account_role: string;
      owner_user_id: string;
    }>)[0];

    if (!profile?.account_id) {
      await connection.rollback();
      return NextResponse.json({ error: "Caller has no account profile" }, { status: 401 });
    }
    if (profile.account_id === invite.account_id) {
      await connection.rollback();
      return NextResponse.json({ error: "You are already a member of this account" }, { status: 409 });
    }
    if (profile.owner_user_id !== session.user.id) {
      await connection.rollback();
      return NextResponse.json({
        error: "You are already in a shared account; use a different account to join this invitation",
      }, { status: 409 });
    }
    if (await hasAccountData(connection, profile.account_id)) {
      await connection.rollback();
      return NextResponse.json({
        error: "Your account already contains data; use a different account to join this invitation",
      }, { status: 409 });
    }

    await connection.execute(
      "UPDATE profiles SET account_id = ?, account_role = ? WHERE user_id = ?",
      [invite.account_id, invite.role, session.user.id],
    );
    await connection.execute(
      "UPDATE account_invitations SET accepted_at = CURRENT_TIMESTAMP(3), accepted_by_user_id = ? WHERE id = ? AND accepted_at IS NULL",
      [session.user.id, invite.id],
    );
    await connection.execute("DELETE FROM accounts WHERE id = ?", [profile.account_id]);

    await connection.commit();
    return NextResponse.json({ ok: true, accountId: invite.account_id });
  } catch (error) {
    await connection.rollback().catch(() => undefined);
    console.error("[redeem] MySQL error:", error);
    return NextResponse.json({ error: "Failed to redeem invitation" }, { status: 500 });
  } finally {
    connection.release();
  }
}
