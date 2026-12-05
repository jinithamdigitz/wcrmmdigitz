
import "server-only";

import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { getCurrentSession } from "@/lib/auth/mysql-session";
import { mysqlAdmin } from "@/lib/db/mysql-admin";
import {
  canAccessAnyMenuRoute,
  MenuVisibilityNotFoundError,
} from "@/lib/menu-visibility-store";
import {
  hasMinRole,
  isAccountRole,
  type AccountRole,
} from "./roles";

export class UnauthorizedError extends Error {
  readonly status = 401 as const;

  constructor(message = "Unauthorized") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  readonly status = 403 as const;

  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function toErrorResponse(err: unknown): NextResponse {
  if (err instanceof MenuVisibilityNotFoundError) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }
  if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
    return NextResponse.json(
      { error: err.message },
      { status: err.status },
    );
  }

  console.error("[mysql-account] Uncategorized error:", err);

  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500 },
  );
}

export interface MySqlAccountContext {
  supabase: ReturnType<typeof mysqlAdmin>;
  userId: string;
  accountId: string;
  role: AccountRole;
  account: {
    id: string;
    name: string;
  };
}

interface AccountRow {
  account_id: string | null;
  account_role: string | null;
  account_name: string | null;
}

export async function getCurrentAccount(): Promise<MySqlAccountContext> {
  const session = await getCurrentSession();

  if (!session) {
    throw new UnauthorizedError();
  }

  const [rows] = await pool.execute(
    `SELECT
       p.account_id,
       p.account_role,
       a.name AS account_name
     FROM profiles p
     LEFT JOIN accounts a ON a.id = p.account_id
     WHERE p.user_id = ?
     LIMIT 1`,
    [session.user.id],
  );

  const profiles = rows as AccountRow[];
  const profile = profiles[0];

  if (
    !profile ||
    !profile.account_id ||
    !profile.account_role ||
    !profile.account_name
  ) {
    throw new ForbiddenError("Profile is not linked to an account");
  }

  if (!isAccountRole(profile.account_role)) {
    throw new ForbiddenError(
      `Unknown account role: ${profile.account_role}`,
    );
  }

  const account = {
    supabase: mysqlAdmin(),
    userId: session.user.id,
    accountId: profile.account_id,
    role: profile.account_role,
    account: {
      id: profile.account_id,
      name: profile.account_name,
    },
  };

  return account;
}

export async function requireMenuVisibility(
  account: MySqlAccountContext,
  menuHrefs: readonly string[],
): Promise<void> {
  if (
    account.role !== "owner" &&
    !(await canAccessAnyMenuRoute(
      account.accountId,
      account.role,
      menuHrefs,
    ))
  ) {
    throw new MenuVisibilityNotFoundError();
  }
}

export async function requireRole(
  min: AccountRole,
): Promise<MySqlAccountContext> {
  const ctx = await getCurrentAccount();

  if (!hasMinRole(ctx.role, min)) {
    throw new ForbiddenError(
      `This action requires the '${min}' role or higher`,
    );
  }

  return ctx;
}
