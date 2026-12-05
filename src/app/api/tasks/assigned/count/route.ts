import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import {
  getCurrentAccount,
  toErrorResponse,
} from "@/lib/auth/mysql-account";

export async function GET() {
  try {
    const account = await getCurrentAccount();

    const [rows]: any = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM tasks
       WHERE assigned_to = ?`,
      [account.userId]
    );

    return NextResponse.json(
      { count: Number(rows[0]?.total ?? 0) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}