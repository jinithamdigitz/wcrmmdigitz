import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { requireRole, toErrorResponse } from "@/lib/auth/mysql-account";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("admin");
    const limit = checkRateLimit(`admin:inviteRevoke:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const [result] = await pool.execute(
      "DELETE FROM account_invitations WHERE id = ? AND account_id = ?",
      [id, ctx.accountId],
    );
    const affectedRows = (result as { affectedRows: number }).affectedRows;
    if (affectedRows === 0) {
      return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
