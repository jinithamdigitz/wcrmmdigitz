import { NextResponse } from "next/server";
import pool from "@/lib/db/mysql";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/mysql-account";

const PROJECT_STATUSES = ["pending", "in_progress", "finished"] as const;
type ProjectStatus = (typeof PROJECT_STATUSES)[number];

function validDate(value: unknown): value is string | null {
  return value === null ||
    (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function parseProject(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description =
    input.description === null || input.description === undefined
      ? null
      : typeof input.description === "string"
        ? input.description.trim() || null
        : undefined;
  const status = input.status ?? "pending";
  const startDate = input.start_date ?? null;
  const endDate = input.end_date ?? null;

  if (
    !title || title.length > 255 ||
    description === undefined ||
    typeof status !== "string" ||
    !PROJECT_STATUSES.includes(status as ProjectStatus) ||
    !validDate(startDate) ||
    !validDate(endDate)
  ) return null;

  return { title, description, status: status as ProjectStatus, startDate, endDate };
}

export async function GET() {
  try {
    await getCurrentAccount();
    const [rows] = await pool.execute(
      `SELECT id, title, description, status, start_date, end_date,
              created_at, updated_at
       FROM projects
       ORDER BY created_at DESC, id DESC`,
    );
    return NextResponse.json({ projects: rows });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("agent");
    const project = parseProject(await request.json().catch(() => null));
    if (!project) {
      return NextResponse.json({ error: "Invalid project details" }, { status: 400 });
    }

    const [result] = await pool.execute(
      `INSERT INTO projects (title, description, status, start_date, end_date)
       VALUES (?, ?, ?, ?, ?)`,
      [project.title, project.description, project.status, project.startDate, project.endDate],
    );
    return NextResponse.json(
      { id: String((result as { insertId: number }).insertId) },
      { status: 201 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
