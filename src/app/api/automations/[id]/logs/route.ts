import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db/mysql";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/mysql-account";

type LogRow = RowDataPacket & {
  steps_executed: unknown;
  contact_id: string | null;
  contact_name: string | null;
  contact_phone: string | null;
};

function parseJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const ctx = await getCurrentAccount();
    const [automationRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, user_id, account_id, name, description, trigger_type, trigger_config,
              is_active, execution_count, last_executed_at, created_at, updated_at
       FROM automations WHERE id = ? AND account_id = ? LIMIT 1`,
      [id, ctx.accountId],
    );
    const automation = automationRows[0];
    if (!automation) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const [rows] = await pool.execute<LogRow[]>(
      `SELECT l.*, c.name AS contact_name, c.phone AS contact_phone
       FROM automation_logs l
       LEFT JOIN contacts c ON c.id = l.contact_id AND c.account_id = ?
       WHERE l.automation_id = ? AND l.user_id = ?
       ORDER BY l.created_at DESC
       LIMIT 100`,
      [ctx.accountId, id, ctx.userId],
    );

    const logs = rows.map((row) => {
      const { contact_name, contact_phone, steps_executed, ...log } = row;
      return {
        ...log,
        steps_executed: parseJsonArray(steps_executed),
        contact: row.contact_id
          ? { id: row.contact_id, name: contact_name, phone: contact_phone }
          : null,
      };
    });
    return NextResponse.json({ automation, logs });
  } catch (error) {
    return toErrorResponse(error);
  }
}
