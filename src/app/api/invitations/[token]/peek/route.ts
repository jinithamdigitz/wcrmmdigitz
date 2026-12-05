import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { hashInviteToken } from "@/lib/auth/invitations";
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

function getClientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  const xri = request.headers.get("x-real-ip");
  if (xri) return xri.trim();
  return "unknown";
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const limit = checkRateLimit(`peek:${getClientIp(request)}`, RATE_LIMITS.invitationPeek);
  if (!limit.success) return rateLimitResponse(limit);

  const { token } = await params;
  if (!token || typeof token !== "string" || token.length > 256) {
    return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT i.accepted_at, i.expires_at, i.role, a.name AS account_name
       FROM account_invitations i
       JOIN accounts a ON a.id = i.account_id
       WHERE i.token_hash = ?
       LIMIT 1`,
      [hashInviteToken(token)],
    );
    const invite = (rows as Array<{
      accepted_at: Date | string | null;
      expires_at: Date | string;
      role: string;
      account_name: string;
    }>)[0];

    if (!invite) return NextResponse.json({ ok: false, reason: "not_found" });
    if (invite.accepted_at) return NextResponse.json({ ok: false, reason: "used" });
    if (new Date(invite.expires_at).getTime() <= Date.now()) {
      return NextResponse.json({ ok: false, reason: "expired" });
    }

    return NextResponse.json({
      ok: true,
      account_name: invite.account_name,
      role: invite.role,
      expires_at: invite.expires_at,
    });
  } catch (error) {
    console.error("[peek] MySQL error:", error);
    return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  }
}
