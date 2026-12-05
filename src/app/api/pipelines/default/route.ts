import { NextResponse } from "next/server";
import {
  requireRole,
  toErrorResponse,
} from "@/lib/auth/mysql-account";
import { ensureAccountDefaultPipeline } from "@/lib/pipelines/ensure-contact-lead";

export async function POST() {
  try {
    const { accountId } = await requireRole("agent");
    const pipelineId = await ensureAccountDefaultPipeline(accountId);
    return NextResponse.json({ pipelineId });
  } catch (error) {
    return toErrorResponse(error);
  }
}
