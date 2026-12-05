import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { requireRole, toErrorResponse } from "@/lib/auth/mysql-account";

const validId = (id: string) => /^[1-9]\d{0,19}$/.test(id);
function parseStatus(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const statusName = typeof input.status_name === "string" ? input.status_name.trim() : "";
  const description = input.description == null ? null : typeof input.description === "string" ? input.description.trim() || null : undefined;
  const color = input.color == null ? null : typeof input.color === "string" && /^#[\da-f]{3,8}$/i.test(input.color) ? input.color : undefined;
  if (!statusName || statusName.length > 100 || description === undefined || color === undefined) return null;
  return { statusName, description, color };
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireRole("agent");
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: "Task status not found" }, { status: 404 });
    const status = parseStatus(await request.json().catch(() => null));
    if (!status) return NextResponse.json({ error: "Invalid task status details" }, { status: 400 });
    const [result] = await pool.execute("UPDATE task_status SET status_name = ?, description = ?, color = ? WHERE id = ?", [status.statusName, status.description, status.color, id]);
    if (!(result as { affectedRows: number }).affectedRows) return NextResponse.json({ error: "Task status not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) { return toErrorResponse(error); }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireRole("agent");
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: "Task status not found" }, { status: 404 });
    const [result] = await pool.execute("DELETE FROM task_status WHERE id = ?", [id]);
    if (!(result as { affectedRows: number }).affectedRows) return NextResponse.json({ error: "Task status not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) { return toErrorResponse(error); }
}
