import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db/mysql";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/mysql-account";
import type { BuilderStepInput } from "@/lib/automations/steps-tree";
import {
  validateStepsForActivation,
  validateTriggerForActivation,
} from "@/lib/automations/validate";

type StepRow = RowDataPacket & {
  id: string;
  parent_step_id: string | null;
  branch: "yes" | "no" | null;
  step_type: string;
  step_config: Record<string, unknown> | string;
  position: number;
};

function parseConfig(value: Record<string, unknown> | string | null): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try { return JSON.parse(value) as Record<string, unknown>; } catch { return {}; }
  }
  return value;
}

async function loadStepsTree(automationId: string) {
  const [raw] = await pool.execute<StepRow[]>(
    `SELECT id, parent_step_id, branch, step_type, step_config, position
     FROM automation_steps WHERE automation_id = ? ORDER BY position ASC, created_at ASC`,
    [automationId],
  );
  const rows = raw.map((row) => ({ ...row, step_config: parseConfig(row.step_config) }));
  type Node = BuilderStepInput & { id: string; branches: { yes: Node[]; no: Node[] } };
  const byId = new Map<string, Node>();
  for (const row of rows) {
    byId.set(row.id, {
      id: row.id,
      step_type: row.step_type,
      step_config: row.step_config as Record<string, unknown>,
      branches: { yes: [], no: [] },
    });
  }
  const roots: Node[] = [];
  for (const row of rows) {
    const node = byId.get(row.id)!;
    if (row.parent_step_id) {
      const parent = byId.get(row.parent_step_id);
      if (parent) parent.branches[row.branch ?? "yes"].push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

function normalizeLegacyFlat(input: BuilderStepInput[]): BuilderStepInput[] {
  if (!input.some((step) => step.branch !== undefined || step.parent_index !== undefined)) return input;
  const nodes = input.map((step) => ({ ...step, branches: { yes: [] as BuilderStepInput[], no: [] as BuilderStepInput[] } }));
  const roots: BuilderStepInput[] = [];
  nodes.forEach((node, index) => {
    const source = input[index];
    if (source.parent_index == null) roots.push(node);
    else {
      const parent = nodes[source.parent_index];
      if (!parent) return;
      const branch = source.branch === "no" ? "no" : "yes";
      parent.branches[branch].push(node);
    }
  });
  return roots;
}

function flattenSteps(automationId: string, input: BuilderStepInput[]) {
  const rows: Array<{
    id: string; automation_id: string; parent_step_id: string | null;
    branch: "yes" | "no" | null; step_type: string; step_config: string; position: number;
  }> = [];
  function walk(steps: BuilderStepInput[], parentId: string | null, branch: "yes" | "no" | null) {
    steps.forEach((step, position) => {
      const id = step.id || randomUUID();
      rows.push({
        id, automation_id: automationId, parent_step_id: parentId, branch,
        step_type: step.step_type, step_config: JSON.stringify(step.step_config ?? {}), position,
      });
      if (step.step_type === "condition" && step.branches) {
        if (step.branches.yes) walk(step.branches.yes, id, "yes");
        if (step.branches.no) walk(step.branches.no, id, "no");
      }
    });
  }
  walk(normalizeLegacyFlat(input), null, null);
  return rows;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const ctx = await getCurrentAccount();
    const [rows] = await pool.execute<RowDataPacket[]>(
      "SELECT * FROM automations WHERE id = ? AND account_id = ? LIMIT 1",
      [id, ctx.accountId],
    );
    const automation = rows[0];
    if (!automation) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const steps = await loadStepsTree(id);
    return NextResponse.json({ automation, steps });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (error) {
    return toErrorResponse(error);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const [existingRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, is_active, trigger_type, trigger_config
       FROM automations WHERE id = ? AND account_id = ? LIMIT 1`,
      [id, ctx.accountId],
    );
    const existing = existingRows[0] as (RowDataPacket & {
      is_active: number | boolean; trigger_type: string;
      trigger_config: Record<string, unknown> | string;
    }) | undefined;
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const update: Record<string, unknown> = {};
    for (const key of ["name", "description", "trigger_type", "trigger_config", "is_active"] as const) {
      if (key in body) update[key] = body[key];
    }
    if ("name" in update && (typeof update.name !== "string" || !update.name.trim())) {
      return NextResponse.json({ error: "name is required" }, { status: 400 });
    }
    if ("trigger_type" in update && (typeof update.trigger_type !== "string" || !update.trigger_type.trim())) {
      return NextResponse.json({ error: "trigger_type is required" }, { status: 400 });
    }

    const willBeActive = typeof update.is_active === "boolean" ? update.is_active : Boolean(existing.is_active);
    const proposedSteps = Array.isArray(body.steps) ? body.steps as BuilderStepInput[] : await loadStepsTree(id);
    const mergedTriggerType = String(update.trigger_type ?? existing.trigger_type);
    const mergedTriggerConfig = update.trigger_config ?? parseConfig(existing.trigger_config);
    if (willBeActive) {
      const issues = [
        ...validateTriggerForActivation(mergedTriggerType, mergedTriggerConfig),
        ...validateStepsForActivation(proposedSteps),
      ];
      if (issues.length) {
        return NextResponse.json({ error: "Cannot keep automation active with invalid configuration", issues }, { status: 400 });
      }
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const keys = Object.keys(update);
      if (keys.length) {
        const columns = keys.map((key) => `\`${key}\` = ?`).join(", ");
        const values = keys.map((key) => key === "trigger_config" ? JSON.stringify(update[key]) : update[key]);
        await connection.query(
          `UPDATE automations SET ${columns}, updated_at = CURRENT_TIMESTAMP(3)
           WHERE id = ? AND account_id = ?`,
          [...values, id, ctx.accountId],
        );
      }
      if (Array.isArray(body.steps)) {
        await connection.execute("DELETE FROM automation_steps WHERE automation_id = ?", [id]);
        const rows = flattenSteps(id, body.steps as BuilderStepInput[]);
        for (const row of rows) {
          await connection.execute(
            `INSERT INTO automation_steps
             (id, automation_id, parent_step_id, branch, step_type, step_config, position)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [row.id, row.automation_id, row.parent_step_id, row.branch, row.step_type, row.step_config, row.position],
          );
        }
      }
      await connection.commit();
      return NextResponse.json({ ok: true });
    } catch (error) {
      await connection.rollback().catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("[automations] MySQL update error:", error);
    return NextResponse.json({ error: "Failed to update automation" }, { status: 500 });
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
  } catch (error) {
    return toErrorResponse(error);
  }
  try {
    const [result] = await pool.execute(
      "DELETE FROM automations WHERE id = ? AND account_id = ?",
      [id, ctx.accountId],
    );
    const affectedRows = (result as { affectedRows?: number }).affectedRows ?? 0;
    if (!affectedRows) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[automations] MySQL delete error:", error);
    return NextResponse.json({ error: "Failed to delete automation" }, { status: 500 });
  }
}
