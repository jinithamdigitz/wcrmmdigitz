import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db/mysql";
import { requireRole, toErrorResponse } from "@/lib/auth/mysql-account";

class ContactTagWriteError extends Error {
  readonly status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = "ContactTagWriteError";
    this.status = status;
  }
}

function errorResponse(error: ContactTagWriteError): NextResponse {
  return NextResponse.json({ error: error.message }, { status: error.status });
}

async function readTagId(request: Request): Promise<string | null> {
  const body = (await request.json().catch(() => null)) as { tag_id?: unknown } | null;
  return typeof body?.tag_id === "string" && body.tag_id.trim()
    ? body.tag_id.trim()
    : null;
}

async function assertOwnership(accountId: string, contactId: string, tagId: string) {
  const [contacts] = await pool.execute(
    "SELECT id FROM contacts WHERE id = ? AND account_id = ? LIMIT 1",
    [contactId, accountId],
  );
  if (!(contacts as unknown[]).length) throw new ContactTagWriteError("Contact not found", 404);

  const [tags] = await pool.execute(
    "SELECT id FROM tags WHERE id = ? AND account_id = ? LIMIT 1",
    [tagId, accountId],
  );
  if (!(tags as unknown[]).length) throw new ContactTagWriteError("Tag not found", 404);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("agent");
    const { id: contactId } = await params;
    const tagId = await readTagId(request);
    if (!tagId) return NextResponse.json({ error: "tag_id required" }, { status: 400 });

    await assertOwnership(ctx.accountId, contactId, tagId);

    const [existing] = await pool.execute(
      "SELECT id FROM contact_tags WHERE contact_id = ? AND tag_id = ? LIMIT 1",
      [contactId, tagId],
    );
    if ((existing as unknown[]).length) {
      return NextResponse.json({ ok: true, added: false, dispatched: false, reason: "duplicate" });
    }

    try {
      await pool.execute(
        "INSERT INTO contact_tags (id, contact_id, tag_id) VALUES (?, ?, ?)",
        [randomUUID(), contactId, tagId],
      );
    } catch (error) {
      // A concurrent request may have inserted the same tag.
      if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
        return NextResponse.json({ ok: true, added: false, dispatched: false, reason: "duplicate" });
      }
      throw error;
    }

    // Tag-added automation dispatch still depends on the Supabase-backed automation engine.
    // Do not claim it ran; this route safely performs the MySQL tag mutation.
    return NextResponse.json({ ok: true, added: true, dispatched: false });
  } catch (error) {
    if (error instanceof ContactTagWriteError) return errorResponse(error);
    return toErrorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("agent");
    const { id: contactId } = await params;
    const tagId = await readTagId(request);
    if (!tagId) return NextResponse.json({ error: "tag_id required" }, { status: 400 });

    await assertOwnership(ctx.accountId, contactId, tagId);
    await pool.execute(
      "DELETE FROM contact_tags WHERE contact_id = ? AND tag_id = ?",
      [contactId, tagId],
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ContactTagWriteError) return errorResponse(error);
    return toErrorResponse(error);
  }
}
