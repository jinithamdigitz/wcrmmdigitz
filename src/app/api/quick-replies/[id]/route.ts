import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { requireRole, toErrorResponse } from "@/lib/auth/mysql-account";
import { validateInteractivePayload } from "@/lib/whatsapp/interactive";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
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

  const fields: string[] = [];
  const values: unknown[] = [];

  if (typeof body.title === "string") {
    const title = body.title.trim();
    if (!title) return NextResponse.json({ error: "title cannot be empty" }, { status: 400 });
    fields.push("title = ?");
    values.push(title);
  }

  if ("kind" in body) {
    if (body.kind !== "text" && body.kind !== "interactive") {
      return NextResponse.json({ error: 'kind must be "text" or "interactive"' }, { status: 400 });
    }
    fields.push("kind = ?");
    values.push(body.kind);
    if (body.kind === "interactive") {
      const result = validateInteractivePayload(body.interactive_payload);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
      fields.push("interactive_payload = ?", "content_text = NULL");
      values.push(JSON.stringify(body.interactive_payload));
    } else {
      const text = typeof body.content_text === "string" ? body.content_text : "";
      if (!text.trim()) {
        return NextResponse.json({ error: "content_text is required for text quick replies" }, { status: 400 });
      }
      fields.push("content_text = ?", "interactive_payload = NULL");
      values.push(text);
    }
  } else {
    if ("content_text" in body) {
      fields.push("content_text = ?");
      values.push(body.content_text == null ? null : String(body.content_text));
    }
    if ("interactive_payload" in body) {
      if (body.interactive_payload != null) {
        const result = validateInteractivePayload(body.interactive_payload);
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
      }
      fields.push("interactive_payload = ?");
      values.push(body.interactive_payload == null ? null : JSON.stringify(body.interactive_payload));
    }
  }

  if (fields.length === 0) return NextResponse.json({ ok: true });

  try {
    const [result] = await pool.query(
      `UPDATE quick_replies SET ${fields.join(", ")}
       WHERE id = ? AND account_id = ?`,
      [...values, id, ctx.accountId],
    );
    const affectedRows = (result as { affectedRows?: number }).affectedRows ?? 0;
    if (affectedRows === 0) {
      const [rows] = await pool.execute(
        "SELECT id FROM quick_replies WHERE id = ? AND account_id = ? LIMIT 1",
        [id, ctx.accountId],
      );
      if (!(rows as unknown[]).length) return NextResponse.json({ error: "Quick reply not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[quick-replies] MySQL update error:", error);
    return NextResponse.json({ error: "Failed to update quick reply" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (err) {
    return toErrorResponse(err);
  }

  try {
    const [result] = await pool.execute(
      "DELETE FROM quick_replies WHERE id = ? AND account_id = ?",
      [id, ctx.accountId],
    );
    const affectedRows = (result as { affectedRows?: number }).affectedRows ?? 0;
    if (!affectedRows) return NextResponse.json({ error: "Quick reply not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[quick-replies] MySQL delete error:", error);
    return NextResponse.json({ error: "Failed to delete quick reply" }, { status: 500 });
  }
}
