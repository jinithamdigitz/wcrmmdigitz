
import { NextResponse } from "next/server";

import {
  requireRole,
  getCurrentAccount,
  toErrorResponse,
} from "@/lib/auth/mysql-account";
import pool from "@/lib/db/mysql";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();

    return NextResponse.json({
      account: ctx.account,
      role: ctx.role,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

const MAX_NAME_LEN = 80;

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `admin:rename:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );

    if (!limit.success) {
      return rateLimitResponse(limit);
    }

    const body = (await request.json().catch(() => null)) as
      | { name?: unknown }
      | null;

    const rawName = body?.name;

    if (typeof rawName !== "string") {
      return NextResponse.json(
        { error: "'name' must be a string" },
        { status: 400 },
      );
    }

    const name = rawName.trim();

    if (name.length === 0) {
      return NextResponse.json(
        { error: "Account name cannot be empty" },
        { status: 400 },
      );
    }

    if (name.length > MAX_NAME_LEN) {
      return NextResponse.json(
        {
          error: `Account name must be ${MAX_NAME_LEN} characters or fewer`,
        },
        { status: 400 },
      );
    }

    const [result] = await pool.execute(
      "UPDATE accounts SET name = ? WHERE id = ?",
      [name, ctx.accountId],
    );

    const [rows] = await pool.execute(
      "SELECT id, name FROM accounts WHERE id = ? LIMIT 1",
      [ctx.accountId],
    );

    const accounts = rows as Array<{ id: string; name: string }>;

    if (!accounts[0]) {
      console.error("[PATCH /api/account] Account not found after update");

      return NextResponse.json(
        { error: "Failed to update account" },
        { status: 500 },
      );
    }

    return NextResponse.json({ account: accounts[0] });
  } catch (err) {
    return toErrorResponse(err);
  }
}
