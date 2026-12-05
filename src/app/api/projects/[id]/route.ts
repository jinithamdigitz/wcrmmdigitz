import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { requireRole, toErrorResponse } from "@/lib/auth/mysql-account";

function validId(id: string): boolean {
  if (!/^[1-9]\d{0,19}$/.test(id)) return false;
  const max = "18446744073709551615";
  return id.length < max.length || (id.length === max.length && id <= max);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("agent");
    const { id } = await params;
    if (!validId(id)) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid project details" }, { status: 400 });
    }
    const input = body as Record<string, unknown>;
    const title = typeof input.title === "string" ? input.title.trim() : "";
    const statuses = ["pending", "in_progress", "finished"];
    const validDate = (value: unknown): value is string | null =>
  value === null ||
  (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value));

    if (!title || title.length > 255) {
      return NextResponse.json({ error: "Invalid project details" }, { status: 400 });
    }

    const fields: string[] = ["title = ?"];
    const values: (string | null)[] = [title];
    if (Object.hasOwn(input, "description")) {
      if (input.description !== null && typeof input.description !== "string") {
        return NextResponse.json({ error: "Invalid project details" }, { status: 400 });
      }
      fields.push("description = ?");
      values.push(typeof input.description === "string" ? input.description.trim() || null : null);
    }
    if (Object.hasOwn(input, "status")) {
      if (typeof input.status !== "string" || !statuses.includes(input.status)) {
        return NextResponse.json({ error: "Invalid project details" }, { status: 400 });
      }
      fields.push("status = ?");
      values.push(input.status);
    }
    for (const [key, column] of [["start_date", "start_date"], ["end_date", "end_date"]] as const) {
      if (!Object.hasOwn(input, key)) continue;
      const date = input[key];
      if (!validDate(date)) {
        return NextResponse.json({ error: "Invalid project details" }, { status: 400 });
      }
      fields.push(`${column} = ?`);
      values.push(date);
    }

    const [result] = await pool.execute(
      `UPDATE projects
       SET ${fields.join(", ")}
      WHERE id = ?`,
      [...values, id],
    );
    if ((result as { affectedRows: number }).affectedRows === 0) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("agent");
    const { id } = await params;
    if (!validId(id)) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const [result] = await pool.execute(
      "DELETE FROM projects WHERE id = ?",
      [id],
    );
    if ((result as { affectedRows: number }).affectedRows === 0) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}