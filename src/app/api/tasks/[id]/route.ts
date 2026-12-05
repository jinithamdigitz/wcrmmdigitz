import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from "@/lib/auth/mysql-account";

const priorities = ["low", "medium", "high", "urgent"] as const;

type RouteContext = {
  params: Promise<{ id: string }>;
};

function validId(value: string) {
  return /^\d+$/.test(value) && value !== "0";
}

function nullableId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;

  const id = String(value).trim();
  return /^\d+$/.test(id) && id !== "0" ? id : undefined;
}

function nullableUserId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ? id
    : undefined;
}

function nullableText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return typeof value === "string" ? value.trim() || null : undefined;
}

function validDate(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;

  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : undefined;
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    await getCurrentAccount();

    const { id } = await params;

    if (!validId(id)) {
      return NextResponse.json({ error: "Invalid task ID" }, { status: 400 });
    }

    const [rows] = await pool.execute(
      `SELECT
        t.*,
        p.title AS project_title,
        s.status_name,
        s.color AS status_color
       FROM tasks t
       LEFT JOIN projects p ON p.id = t.project_id
       LEFT JOIN task_status s ON s.id = t.status_id
       WHERE t.id = ?
       LIMIT 1`,
      [id]
    );

    const tasks = rows as Record<string, unknown>[];

    if (!tasks.length) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    return NextResponse.json({ task: tasks[0] });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    await requireRole("agent");

    const { id } = await params;

    if (!validId(id)) {
      return NextResponse.json({ error: "Invalid task ID" }, { status: 400 });
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid task details" }, { status: 400 });
    }

    const fields: string[] = [];
    const values: (string | null)[] = [];

    if ("title" in body) {
      const title = typeof body.title === "string" ? body.title.trim() : "";

      if (!title || title.length > 255) {
        return NextResponse.json({ error: "Invalid task title" }, { status: 400 });
      }

      fields.push("title = ?");
      values.push(title);
    }

    const textFields = ["description", "image"] as const;

    for (const field of textFields) {
      if (field in body) {
        const value = nullableText(body[field]);

        if (value === undefined) {
          return NextResponse.json({ error: `Invalid ${field}` }, { status: 400 });
        }

        fields.push(`${field} = ?`);
        values.push(value);
      }
    }

    const idFields = {
      project_id: "project_id",
      status_id: "status_id",
      assigned_to: "assigned_to",
    } as const;

    for (const [inputField, column] of Object.entries(idFields)) {
      if (inputField in body) {
        const value = inputField === "assigned_to"
          ? nullableUserId(body[inputField])
          : nullableId(body[inputField]);

        if (value === undefined) {
          return NextResponse.json({ error: `Invalid ${inputField}` }, { status: 400 });
        }

        fields.push(`${column} = ?`);
        values.push(value);
      }
    }

    const dateFields = {
      start_date: "start_date",
      due_date: "due_date",
    } as const;

    for (const [inputField, column] of Object.entries(dateFields)) {
      if (inputField in body) {
        const value = validDate(body[inputField]);

        if (value === undefined) {
          return NextResponse.json({ error: `Invalid ${inputField}` }, { status: 400 });
        }

        fields.push(`${column} = ?`);
        values.push(value);
      }
    }

    if ("priority" in body) {
      if (!priorities.includes(body.priority)) {
        return NextResponse.json({ error: "Invalid priority" }, { status: 400 });
      }

      fields.push("priority = ?");
      values.push(body.priority);
    }

    if (!fields.length) {
      return NextResponse.json({ error: "No task fields provided" }, { status: 400 });
    }

    values.push(id);

    const [result] = await pool.execute(
      `UPDATE tasks SET ${fields.join(", ")} WHERE id = ?`,
      values
    );

    if ((result as { affectedRows: number }).affectedRows === 0) {
      const [existing] = await pool.execute(
        "SELECT id FROM tasks WHERE id = ? LIMIT 1",
        [id]
      );

      if (!(existing as unknown[]).length) {
        return NextResponse.json({ error: "Task not found" }, { status: 404 });
      }
    }

    return NextResponse.json({ message: "Task updated successfully" });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    await requireRole("agent");

    const { id } = await params;

    if (!validId(id)) {
      return NextResponse.json({ error: "Invalid task ID" }, { status: 400 });
    }

    const [result] = await pool.execute("DELETE FROM tasks WHERE id = ?", [id]);

    if ((result as { affectedRows: number }).affectedRows === 0) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Task deleted successfully" });
  } catch (error) {
    return toErrorResponse(error);
  }
}
