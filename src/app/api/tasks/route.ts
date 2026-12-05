import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from "@/lib/auth/mysql-account";

const priorities = ["low", "medium", "high", "urgent"] as const;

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

export async function GET(request: Request) {
  try {
    await getCurrentAccount();

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const projectId = searchParams.get("project_id");
    const statusId = searchParams.get("status_id");
    const priority = searchParams.get("priority");

    let sql = `
      SELECT
        t.id,
        t.title,
        t.description,
        t.image,
        t.project_id,
        t.status_id,
        t.assigned_to,
        t.priority,
        t.start_date,
        t.due_date,
        t.completed_at,
        t.created_at,
        t.updated_at,
        p.title AS project_title,
        s.status_name,
        s.color AS status_color
      FROM tasks t
      LEFT JOIN projects p ON p.id = t.project_id
      LEFT JOIN task_status s ON s.id = t.status_id
      WHERE 1 = 1
    `;

    const values: (string | number)[] = [];

    if (search) {
      sql += " AND (t.title LIKE ? OR t.description LIKE ?)";
      values.push(`%${search}%`, `%${search}%`);
    }

    if (projectId) {
      if (!/^\d+$/.test(projectId)) {
        return NextResponse.json({ error: "Invalid project ID" }, { status: 400 });
      }
      sql += " AND t.project_id = ?";
      values.push(projectId);
    }

    if (statusId) {
      if (!/^\d+$/.test(statusId)) {
        return NextResponse.json({ error: "Invalid status ID" }, { status: 400 });
      }
      sql += " AND t.status_id = ?";
      values.push(statusId);
    }

    if (priority) {
      if (!priorities.includes(priority as (typeof priorities)[number])) {
        return NextResponse.json({ error: "Invalid priority" }, { status: 400 });
      }
      sql += " AND t.priority = ?";
      values.push(priority);
    }

    sql += " ORDER BY t.created_at DESC, t.id DESC LIMIT 500";

    const [rows] = await pool.execute(sql, values);
    return NextResponse.json({ tasks: rows });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireRole("agent");

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid task details" }, { status: 400 });
    }

    const title = typeof body.title === "string" ? body.title.trim() : "";

    if (!title || title.length > 255) {
      return NextResponse.json(
        { error: "Task title is required and must be 255 characters or fewer" },
        { status: 400 }
      );
    }

    const description = nullableText(body.description);
    const image = nullableText(body.image);
    const projectId = nullableId(body.project_id);
    const statusId = nullableId(body.status_id);
    const assignedTo = nullableUserId(body.assigned_to);
    const startDate = validDate(body.start_date);
    const dueDate = validDate(body.due_date);
    const priority = body.priority ?? "medium";

    if (
      description === undefined ||
      image === undefined ||
      projectId === undefined ||
      statusId === undefined ||
      assignedTo === undefined ||
      startDate === undefined ||
      dueDate === undefined ||
      !priorities.includes(priority)
    ) {
      return NextResponse.json({ error: "Invalid task details" }, { status: 400 });
    }

    const [result] = await pool.execute(
      `INSERT INTO tasks
        (title, description, image, project_id, status_id, assigned_to,
         priority, start_date, due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        description,
        image,
        projectId,
        statusId,
        assignedTo,
        priority,
        startDate,
        dueDate,
      ]
    );

    return NextResponse.json(
      { id: String((result as { insertId: number }).insertId), message: "Task created successfully" },
      { status: 201 }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
