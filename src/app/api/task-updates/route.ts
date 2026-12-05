
import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import {
  getCurrentAccount,
  toErrorResponse,
} from "@/lib/auth/mysql-account";

export async function GET(request: Request) {
  try {
    await getCurrentAccount();

    const { searchParams } = new URL(request.url);
    const taskId = Number(searchParams.get("task_id"));

    if (!Number.isInteger(taskId) || taskId <= 0) {
      return NextResponse.json(
        { error: "A valid task_id is required" },
        { status: 400 }
      );
    }

    const [rows] = await pool.execute(
      `SELECT id, task_id, description, created_at
       FROM task_updates
       WHERE task_id = ?
       ORDER BY created_at DESC, id DESC`,
      [taskId]
    );

    return NextResponse.json({ updates: rows });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    await getCurrentAccount();

    const body = await request.json();
    const taskId = Number(body.task_id);
    const description = String(body.description || "").trim();

    if (!Number.isInteger(taskId) || taskId <= 0) {
      return NextResponse.json(
        { error: "A valid task_id is required" },
        { status: 400 }
      );
    }

    if (!description) {
      return NextResponse.json(
        { error: "Update description is required" },
        { status: 400 }
      );
    }

    const [result]: any = await pool.execute(
      `INSERT INTO task_updates (task_id, description)
       VALUES (?, ?)`,
      [taskId, description]
    );

    return NextResponse.json(
      {
        message: "Task update created successfully",
        id: result.insertId,
      },
      { status: 201 }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
