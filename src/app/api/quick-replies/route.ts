import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db/mysql";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/mysql-account";
import { validateInteractivePayload } from "@/lib/whatsapp/interactive";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const [rows] = await pool.execute(
      `SELECT id, account_id, user_id, title, kind, content_text,
              interactive_payload, created_at, updated_at
       FROM quick_replies WHERE account_id = ? ORDER BY created_at DESC`,
      [ctx.accountId],
    );
    return NextResponse.json({ quick_replies: rows });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (err) {
    return toErrorResponse(err);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const kind = body.kind === "interactive" ? "interactive" : "text";
  if (!title) return NextResponse.json({ error: "title is required" }, { status: 400 });

  let contentText: string | null = null;
  let interactivePayload: string | null = null;

  if (kind === "interactive") {
    const result = validateInteractivePayload(body.interactive_payload);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    interactivePayload = JSON.stringify(body.interactive_payload);
  } else {
    const text = typeof body.content_text === "string" ? body.content_text : "";
    if (!text.trim()) {
      return NextResponse.json({ error: "content_text is required for text quick replies" }, { status: 400 });
    }
    contentText = text;
  }

  const id = randomUUID();
  try {
    await pool.execute(
      `INSERT INTO quick_replies
       (id, account_id, user_id, title, kind, content_text, interactive_payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, ctx.accountId, ctx.userId, title, kind, contentText, interactivePayload],
    );
    const [rows] = await pool.execute(
      `SELECT id, account_id, user_id, title, kind, content_text,
              interactive_payload, created_at, updated_at
       FROM quick_replies WHERE id = ? AND account_id = ? LIMIT 1`,
      [id, ctx.accountId],
    );
    const quickReply = (rows as Array<Record<string, unknown>>)[0];
    return NextResponse.json({ quick_reply: quickReply }, { status: 201 });
  } catch (error) {
    console.error("[quick-replies] MySQL create error:", error);
    return NextResponse.json({ error: "Failed to create quick reply" }, { status: 500 });
  }
}
