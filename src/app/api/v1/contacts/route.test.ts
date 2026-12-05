import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireApiKey: vi.fn(),
  resolveAuditUserId: vi.fn(),
  findOrCreateContact: vi.fn(),
  ensureContactPipelineLead: vi.fn(),
  getContactById: vi.fn(),
  setContactTags: vi.fn(),
}));

vi.mock("@/lib/auth/api-context", () => ({
  requireApiKey: mocks.requireApiKey,
}));

vi.mock("@/lib/pipelines/ensure-contact-lead", () => ({
  ensureContactPipelineLead: mocks.ensureContactPipelineLead,
}));

vi.mock("@/lib/api/v1/contacts", () => ({
  CONTACT_SELECT: "id",
  serializeContact: (contact: unknown) => contact,
  findOrCreateContact: mocks.findOrCreateContact,
  setContactTags: mocks.setContactTags,
  getContactById: mocks.getContactById,
  resolveAuditUserId: mocks.resolveAuditUserId,
  ContactError: class ContactError extends Error {
    status = 500;
  },
}));

vi.mock("@/lib/api/v1/respond", () => ({
  ok: (data: unknown, status = 200) =>
    Response.json({ data }, { status }),
  okList: vi.fn(),
  fail: (code: string, message: string, status: number) =>
    Response.json({ code, message }, { status }),
  toApiErrorResponse: (error: Error) =>
    Response.json({ error: error.message }, { status: 500 }),
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireApiKey.mockResolvedValue({
    accountId: "account-1",
    supabase: {},
  });
  mocks.resolveAuditUserId.mockResolvedValue("owner-1");
  mocks.findOrCreateContact.mockResolvedValue({
    id: "contact-1",
    created: true,
  });
  mocks.ensureContactPipelineLead.mockResolvedValue({
    dealId: "deal-1",
    pipelineId: "pipeline-1",
    stageId: "stage-1",
    created: true,
  });
  mocks.getContactById.mockResolvedValue({ id: "contact-1" });
});

describe("POST /api/v1/contacts", () => {
  it("adds newly created and existing integration contacts to the Pipeline", async () => {
    const request = new Request("http://localhost/api/v1/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "+14155550123", name: "Ada" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(201);
    expect(mocks.ensureContactPipelineLead).toHaveBeenCalledWith(
      "account-1",
      "owner-1",
      "contact-1",
    );
    expect(mocks.getContactById).toHaveBeenCalledWith(
      {},
      "account-1",
      "contact-1",
    );
  });

  it("does not report success when Pipeline lead creation fails", async () => {
    mocks.ensureContactPipelineLead.mockRejectedValue(
      new Error("Pipeline is unavailable"),
    );
    const request = new Request("http://localhost/api/v1/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "+14155550123" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Pipeline is unavailable",
    });
  });
});
