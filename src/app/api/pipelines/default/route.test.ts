import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  toErrorResponse: vi.fn(),
  ensureAccountDefaultPipeline: vi.fn(),
}));

vi.mock("@/lib/auth/mysql-account", () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: mocks.toErrorResponse,
}));
vi.mock("@/lib/pipelines/ensure-contact-lead", () => ({
  ensureAccountDefaultPipeline: mocks.ensureAccountDefaultPipeline,
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireRole.mockResolvedValue({
    accountId: "account-1",
    userId: "user-1",
  });
  mocks.ensureAccountDefaultPipeline.mockResolvedValue("pipeline-1");
});

describe("POST /api/pipelines/default", () => {
  it("ensures an account-scoped default pipeline", async () => {
    const response = await POST();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      pipelineId: "pipeline-1",
    });
    expect(mocks.requireRole).toHaveBeenCalledWith("agent");
    expect(mocks.ensureAccountDefaultPipeline).toHaveBeenCalledWith(
      "account-1",
    );
  });

  it("returns an authentication error", async () => {
    const errorResponse = Response.json({ error: "Unauthorized" }, {
      status: 401,
    });
    mocks.requireRole.mockRejectedValue(new Error("Unauthorized"));
    mocks.toErrorResponse.mockReturnValue(errorResponse);

    expect(await POST()).toBe(errorResponse);
    expect(mocks.ensureAccountDefaultPipeline).not.toHaveBeenCalled();
  });
});
