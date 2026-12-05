import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getConnection: vi.fn(),
  hash: vi.fn(),
}));

vi.mock("argon2", () => ({ hash: mocks.hash }));
vi.mock("@/lib/db/mysql", () => ({
  default: { getConnection: mocks.getConnection },
}));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(() => ({ success: true })),
  rateLimitResponse: vi.fn(),
  RATE_LIMITS: { authAttempt: { limit: 10, windowMs: 60_000 } },
}));

import { POST } from "./route";

function signupRequest(body: Record<string, unknown> = {}) {
  return new Request("http://localhost/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Invitee",
      email: "invitee@example.test",
      password: "password123",
      ...body,
    }),
  });
}

function mockConnection(inviteRows: Array<{ id: string }> = []) {
  const connection = {
    beginTransaction: vi.fn().mockResolvedValue(undefined),
    execute: vi
      .fn()
      .mockResolvedValueOnce([inviteRows, []])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]),
    commit: vi.fn().mockResolvedValue(undefined),
    rollback: vi.fn().mockResolvedValue(undefined),
    release: vi.fn(),
  };
  mocks.getConnection.mockResolvedValue(connection);
  return connection;
}

beforeEach(() => {
  process.env.OWNER_SIGNUP_ENABLED = "false";
  mocks.getConnection.mockReset();
  mocks.hash.mockReset().mockResolvedValue("hashed-password");
});

describe("POST /api/auth/signup", () => {
  it("rejects public registration when disabled without opening a DB connection", async () => {
    const response = await POST(signupRequest());

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error:
        "Account registration is currently disabled. Please contact your administrator.",
    });
    expect(mocks.getConnection).not.toHaveBeenCalled();
    expect(mocks.hash).not.toHaveBeenCalled();
  });

  it("allows public registration when explicitly enabled", async () => {
    process.env.OWNER_SIGNUP_ENABLED = "true";
    const connection = mockConnection();

    const response = await POST(signupRequest());

    expect(response.status).toBe(201);
    expect(connection.execute).toHaveBeenCalledTimes(4);
    expect(connection.execute.mock.calls[0][0]).toContain(
      "SELECT id FROM users WHERE email = ?"
    );
    expect(connection.commit).toHaveBeenCalledOnce();
  });

  it("rejects invalid or expired invitation tokens", async () => {
    const connection = mockConnection();

    const response = await POST(
      signupRequest({ inviteToken: "invalid-token" })
    );

    expect(response.status).toBe(403);
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.execute).toHaveBeenCalledOnce();
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });

  it("allows registration with a valid pending invitation when public signup is disabled", async () => {
    const connection = mockConnection([{ id: "invite-1" }]);

    const response = await POST(
      signupRequest({ inviteToken: "valid-token" })
    );

    expect(response.status).toBe(201);
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.execute).toHaveBeenCalledTimes(5);
    expect(mocks.hash).toHaveBeenCalledWith("password123");
    expect(connection.release).toHaveBeenCalledOnce();
  });
});
