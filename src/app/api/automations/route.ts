import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import pool from "@/lib/db/mysql";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/mysql-account";
import { getTemplate } from "@/lib/automations/templates";
import type { BuilderStepInput } from "@/lib/automations/steps-tree";
import {
  validateStepsForActivation,
  validateTriggerForActivation,
} from "@/lib/automations/validate";

function flattenSteps(
  automationId: string,
  input: BuilderStepInput[],
): Array<{
  id: string;
  automation_id: string;
  parent_step_id: string | null;
  branch: "yes" | "no" | null;
  step_type: string;
  step_config: string;
  position: number;
}> {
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
  walk(input, null, null);
  return rows;
}

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const [rows] = await pool.execute(
      `SELECT * FROM automations
       WHERE account_id = ? ORDER BY created_at DESC`,
      [ctx.accountId],
    );
    return NextResponse.json({ automations: rows });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (error) {
    return toErrorResponse(error);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { name, description, trigger_type, trigger_config, is_active, steps, template } = body;
  let effectiveSteps = Array.isArray(steps) ? steps as BuilderStepInput[] : undefined;
  let effectiveName = name;
  let effectiveDescription = description;
  let effectiveTriggerType = trigger_type;
  let effectiveTriggerConfig = trigger_config;

  if (template && (!effectiveSteps || effectiveSteps.length === 0)) {
    const t = getTemplate(template);
    if (t) {
      effectiveName ??= t.name;
      effectiveDescription ??= t.description;
      effectiveTriggerType ??= t.trigger_type;
      effectiveTriggerConfig ??= t.trigger_config;
      effectiveSteps = t.steps as unknown as BuilderStepInput[];
    }
  }

  if (typeof effectiveName !== "string" || !effectiveName.trim() ||
      typeof effectiveTriggerType !== "string" || !effectiveTriggerType.trim()) {
    return NextResponse.json({ error: "name and trigger_type are required" }, { status: 400 });
  }

  if (is_active) {
    const issues = [
      ...validateTriggerForActivation(effectiveTriggerType, effectiveTriggerConfig ?? {}),
      ...validateStepsForActivation((effectiveSteps ?? []) as unknown as { step_type: string; step_config: Record<string, unknown> }[]),
    ];
    if (issues.length) {
      return NextResponse.json({ error: "Cannot activate automation with invalid configuration", issues }, { status: 400 });
    }
  }

  const id = randomUUID();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO automations
       (id, user_id, account_id, name, description, trigger_type, trigger_config, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, ctx.userId, ctx.accountId, effectiveName.trim(),
        effectiveDescription ?? null, effectiveTriggerType,
        JSON.stringify(effectiveTriggerConfig ?? {}), !!is_active,
      ],
    );

    if (effectiveSteps?.length) {
      const rows = flattenSteps(id, effectiveSteps);
      for (const row of rows) {
        await connection.execute(
          `INSERT INTO automation_steps
           (id, automation_id, parent_step_id, branch, step_type, step_config, position)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [row.id, row.automation_id, row.parent_step_id, row.branch, row.step_type, row.step_config, row.position],
        );
      }
    }

    const [createdRows] = await connection.execute(
      "SELECT * FROM automations WHERE id = ? AND account_id = ? LIMIT 1",
      [id, ctx.accountId],
    );
    await connection.commit();
    return NextResponse.json({ automation: (createdRows as Array<Record<string, unknown>>)[0] }, { status: 201 });
  } catch (error) {
    await connection.rollback().catch(() => undefined);
    console.error("[automations] MySQL create error:", error);
    return NextResponse.json({ error: "Failed to create automation" }, { status: 500 });
  } finally {
    connection.release();
  }
}
