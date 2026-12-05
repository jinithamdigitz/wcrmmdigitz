
import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import {
  getCurrentAccount,
  toErrorResponse,
} from "@/lib/auth/mysql-account";

const priorities = ["low", "medium", "high", "urgent"] as const;

export async function GET(request: Request) {
  try {
    const account = await getCurrentAccount();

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
      WHERE t.assigned_to = ?
    `;

    const values: (string | number)[] = [account.userId];

    if (search) {
      sql += " AND (t.title LIKE ? OR t.description LIKE ?)";
      values.push(`%${search}%`, `%${search}%`);
    }

    if (projectId) {
      if (!/^\d+$/.test(projectId)) {
        return NextResponse.json(
          { error: "Invalid project ID" },
          { status: 400 }
        );
      }

      sql += " AND t.project_id = ?";
      values.push(projectId);
    }

    if (statusId) {
      if (!/^\d+$/.test(statusId)) {
        return NextResponse.json(
          { error: "Invalid status ID" },
          { status: 400 }
        );
      }

      sql += " AND t.status_id = ?";
      values.push(statusId);
    }

    if (priority) {
      if (!priorities.includes(priority as (typeof priorities)[number])) {
        return NextResponse.json(
          { error: "Invalid priority" },
          { status: 400 }
        );
      }

      sql += " AND t.priority = ?";
      values.push(priority);
    }

    sql += " ORDER BY t.created_at DESC, t.id DESC LIMIT 500";

    const [rows] = await pool.execute(sql, values);

    return NextResponse.json(
      { tasks: rows },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
