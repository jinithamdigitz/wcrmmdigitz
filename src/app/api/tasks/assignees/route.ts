import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/mysql-account";

export async function GET() {
  try {
    await getCurrentAccount();
    const [rows] = await pool.execute(
      `SELECT u.id, u.full_name, u.email
       FROM users u
       ORDER BY COALESCE(NULLIF(u.full_name, ''), u.email) ASC, u.id ASC`,
    );
    return NextResponse.json({ users: rows });
  } catch (error) {
    return toErrorResponse(error);
  }
}
