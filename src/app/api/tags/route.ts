import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/mysql-account";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();

    const [rows] = await pool.execute(
      `SELECT id, user_id, name, color, created_at, account_id
       FROM tags
       WHERE account_id = ?
       ORDER BY name ASC`,
      [ctx.accountId],
    );

    return NextResponse.json({ tags: rows });
  } catch (error) {
    return toErrorResponse(error);
  }
}
