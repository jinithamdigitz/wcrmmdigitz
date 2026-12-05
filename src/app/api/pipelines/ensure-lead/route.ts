import { NextResponse } from "next/server";
import {
  requireRole,
  toErrorResponse,
} from "@/lib/auth/mysql-account";
import { ensureContactPipelineLead } from "@/lib/pipelines/ensure-contact-lead";

const CONTACT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CONTACTS = 250;

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole("agent");
    const body: unknown = await request.json().catch(() => null);
    if (
      typeof body !== "object" ||
      body === null ||
      !("contactIds" in body) ||
      !Array.isArray(body.contactIds) ||
      body.contactIds.length === 0 ||
      body.contactIds.length > MAX_CONTACTS ||
      !body.contactIds.every(
        (id): id is string => typeof id === "string" && CONTACT_ID.test(id),
      )
    ) {
      return NextResponse.json(
        { error: `Provide between 1 and ${MAX_CONTACTS} valid contact IDs` },
        { status: 400 },
      );
    }

    const results: Awaited<ReturnType<typeof ensureContactPipelineLead>>[] = [];
    const failures: { contactId: string; error: string }[] = [];
    for (const contactId of new Set(body.contactIds)) {
      try {
        results.push(
          await ensureContactPipelineLead(accountId, userId, contactId),
        );
      } catch (error) {
        console.error(
          `[pipeline-leads] Failed to ensure lead for contact ${contactId}:`,
          error,
        );
        failures.push({
          contactId,
          error:
            error instanceof Error
              ? error.message
              : "Failed to add contact to Pipeline",
        });
      }
    }

    return NextResponse.json(
      { results, failures },
      { status: failures.length > 0 ? 207 : 200 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
