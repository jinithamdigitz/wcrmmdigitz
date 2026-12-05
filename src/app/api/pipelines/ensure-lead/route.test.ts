import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  ensureContactPipelineLead: vi.fn(),
}));

vi.mock("@/lib/auth/mysql-account", () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? "Internal server error" },
      { status: error.status ?? 500 },
    ),
}));

vi.mock("@/lib/pipelines/ensure-contact-lead", () => ({
  ensureContactPipelineLead: mocks.ensureContactPipelineLead,
}));

import { POST } from "./route";

const accountContext = { accountId: "account-1", userId: "agent-1" };
const contactId = "11111111-1111-4111-8111-111111111111";

function request(body: unknown) {
  return new Request("http://localhost/api/pipelines/ensure-lead", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.ensureContactPipelineLead.mockReset();
  mocks.requireRole.mockResolvedValue(accountContext);
});

describe("POST /api/pipelines/ensure-lead", () => {
  it("ensures each unique contact in the caller's account", async () => {
    mocks.ensureContactPipelineLead.mockResolvedValue({
      dealId: "deal-1",
      pipelineId: "pipeline-1",
      stageId: "stage-1",
      created: true,
    });

    const response = await POST(request({ contactIds: [contactId, contactId] }));

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith("agent");
    expect(mocks.ensureContactPipelineLead).toHaveBeenCalledOnce();
    expect(mocks.ensureContactPipelineLead).toHaveBeenCalledWith(
      "account-1",
      "agent-1",
      contactId,
    );
    await expect(response.json()).resolves.toMatchObject({
      results: [{ created: true }],
      failures: [],
    });
  });

  it("reports per-contact failures while preserving successful results", async () => {
    const failedContactId = "22222222-2222-4222-8222-222222222222";
    mocks.ensureContactPipelineLead
      .mockResolvedValueOnce({
        dealId: "deal-1",
        pipelineId: "pipeline-1",
        stageId: "stage-1",
        created: true,
      })
      .mockRejectedValueOnce(new Error("Database unavailable"));

    const response = await POST(
      request({ contactIds: [contactId, failedContactId] }),
    );

    expect(response.status).toBe(207);
    await expect(response.json()).resolves.toMatchObject({
      results: [{ created: true }],
      failures: [
        { contactId: failedContactId, error: "Database unavailable" },
      ],
    });
  });

  it("rejects malformed or oversized contact ID lists", async () => {
    const response = await POST(request({ contactIds: ["not-a-uuid"] }));

    expect(response.status).toBe(400);
    expect(mocks.ensureContactPipelineLead).not.toHaveBeenCalled();
  });
});
