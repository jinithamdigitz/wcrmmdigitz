import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/mysql-account";

function parseStatus(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const statusName = typeof input.status_name === "string" ? input.status_name.trim() : "";
  const description = input.description == null ? null : typeof input.description === "string" ? input.description.trim() || null : undefined;
  const color = input.color == null ? null : typeof input.color === "string" && /^#[\da-f]{3,8}$/i.test(input.color) ? input.color : undefined;
  if (!statusName || statusName.length > 100 || description === undefined || color === undefined) return null;
  return { statusName, description, color };
}

export async function GET() {
  try {
    await getCurrentAccount();
    const [rows] = await pool.execute("SELECT id, status_name, description, color, created_at, updated_at FROM task_status ORDER BY status_name ASC, id ASC");
    return NextResponse.json({ statuses: rows });
  } catch (error) { return toErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    await requireRole("agent");
    const status = parseStatus(await request.json().catch(() => null));
    if (!status) return NextResponse.json({ error: "Invalid task status details" }, { status: 400 });
    const [result] = await pool.execute("INSERT INTO task_status (status_name, description, color) VALUES (?, ?, ?)", [status.statusName, status.description, status.color]);
    return NextResponse.json({ id: String((result as { insertId: number }).insertId) }, { status: 201 });
  } catch (error) { return toErrorResponse(error); }
}
