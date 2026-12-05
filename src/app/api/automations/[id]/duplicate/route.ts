import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db/mysql";
import { requireRole, toErrorResponse } from "@/lib/auth/mysql-account";

type AutomationRow = RowDataPacket & {
  id: string;
  user_id: string;
  account_id: string;
  name: string;
  description: string | null;
  trigger_type: string;
  trigger_config: Record<string, unknown> | string;
  execution_count: number;
  last_executed_at: Date | string | null;
};

type StepRow = RowDataPacket & {
  id: string;
  parent_step_id: string | null;
  branch: "yes" | "no" | null;
  step_type: string;
  step_config: Record<string, unknown> | string;
  position: number;
};

function jsonValue(value: Record<string, unknown> | string): string {
  if (typeof value === "string") return value;
  return JSON.stringify(value ?? {});
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (error) {
    return toErrorResponse(error);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [automationRows] = await connection.execute<AutomationRow[]>(
      "SELECT * FROM automations WHERE id = ? AND account_id = ? LIMIT 1 FOR UPDATE",
      [id, ctx.accountId],
    );
    const original = automationRows[0];
    if (!original) {
      await connection.rollback();
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const copyId = randomUUID();
    await connection.execute(
      `INSERT INTO automations
       (id, user_id, account_id, name, description, trigger_type, trigger_config, is_active,
        execution_count, last_executed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, NULL)`,
      [
        copyId,
        ctx.userId,
        ctx.accountId,
        `${original.name} (Copy)`,
        original.description,
        original.trigger_type,
        jsonValue(original.trigger_config),
      ],
    );

    const [stepRows] = await connection.execute<StepRow[]>(
      `SELECT id, parent_step_id, branch, step_type, step_config, position
       FROM automation_steps WHERE automation_id = ? ORDER BY created_at ASC, position ASC`,
      [id],
    );

    if (stepRows.length) {
      const idMap = new Map<string, string>();
      for (const row of stepRows) idMap.set(row.id, randomUUID());

      // Insert parents before children so the self-referencing FK is satisfied.
      const pending = [...stepRows];
      const inserted = new Set<string>();
      while (pending.length) {
        const index = pending.findIndex(
          (row) => !row.parent_step_id || inserted.has(row.parent_step_id),
        );
        if (index < 0) {
          throw new Error("Automation steps contain an invalid parent reference");
        }
        const row = pending.splice(index, 1)[0];
        await connection.execute(
          `INSERT INTO automation_steps
           (id, automation_id, parent_step_id, branch, step_type, step_config, position)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            idMap.get(row.id)!,
            copyId,
            row.parent_step_id ? idMap.get(row.parent_step_id) ?? null : null,
            row.branch,
            row.step_type,
            jsonValue(row.step_config),
            row.position,
          ],
        );
        inserted.add(row.id);
      }
    }

    const [copyRows] = await connection.execute<RowDataPacket[]>(
      "SELECT * FROM automations WHERE id = ? AND account_id = ? LIMIT 1",
      [copyId, ctx.accountId],
    );
    await connection.commit();
    return NextResponse.json({ automation: copyRows[0] }, { status: 201 });
  } catch (error) {
    await connection.rollback().catch(() => undefined);
    console.error("[automations] MySQL duplicate error:", error);
    return NextResponse.json({ error: "Failed to duplicate automation" }, { status: 500 });
  } finally {
    connection.release();
  }
}
