
import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import {
  getCurrentAccount,
  toErrorResponse,
} from "@/lib/auth/mysql-account";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    await getCurrentAccount();

    const { id } = await context.params;
    const updateId = Number(id);

    if (!Number.isInteger(updateId) || updateId <= 0) {
      return NextResponse.json({ error: "Invalid update ID" }, { status: 400 });
    }

    const [rows]: any = await pool.execute(
      `SELECT id, task_id, description, created_at
       FROM task_updates
       WHERE id = ?
       LIMIT 1`,
      [updateId]
    );

    if (!rows.length) {
      return NextResponse.json({ error: "Update not found" }, { status: 404 });
    }

    return NextResponse.json({ update: rows[0] });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    await getCurrentAccount();

    const { id } = await context.params;
    const updateId = Number(id);

    if (!Number.isInteger(updateId) || updateId <= 0) {
      return NextResponse.json({ error: "Invalid update ID" }, { status: 400 });
    }

    const body = await request.json();
    const description = String(body.description || "").trim();

    if (!description) {
      return NextResponse.json(
        { error: "Update description is required" },
        { status: 400 }
      );
    }

    const [result]: any = await pool.execute(
      `UPDATE task_updates
       SET description = ?
       WHERE id = ?`,
      [description, updateId]
    );

    if (result.affectedRows === 0) {
      return NextResponse.json({ error: "Update not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Task update saved successfully" });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    await getCurrentAccount();

    const { id } = await context.params;
    const updateId = Number(id);

    if (!Number.isInteger(updateId) || updateId <= 0) {
      return NextResponse.json({ error: "Invalid update ID" }, { status: 400 });
    }

    const [result]: any = await pool.execute(
      `DELETE FROM task_updates WHERE id = ?`,
      [updateId]
    );

    if (result.affectedRows === 0) {
      return NextResponse.json({ error: "Update not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Task update deleted successfully" });
  } catch (error) {
    return toErrorResponse(error);
  }
}
