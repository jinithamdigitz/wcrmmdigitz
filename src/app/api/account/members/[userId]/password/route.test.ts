import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verify } from 'argon2';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  getConnection: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? 'Internal server error' },
      { status: error.status ?? 500 }
    ),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { getConnection: mocks.getConnection },
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(() => ({ success: true })),
  rateLimitResponse: vi.fn(),
  RATE_LIMITS: { adminAction: { limit: 30, windowMs: 60_000 } },
}));

import { PATCH } from './route';

const ownerContext = {
  userId: 'owner-user',
  accountId: 'account-1',
  role: 'owner',
  account: { id: 'account-1', name: 'Acme' },
};

function patchRequest(
  body: Record<string, unknown> = {
    newPassword: 'new-password-123',
    confirmPassword: 'new-password-123',
  }
) {
  return new Request('http://localhost/api/account/members/user-1/password', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function mockConnection(
  accountRole: string | null = 'admin',
  accountId: string | null = 'account-1'
) {
  const connection = {
    beginTransaction: vi.fn().mockResolvedValue(undefined),
    execute: vi
      .fn()
      .mockResolvedValueOnce([
        [{ account_role: accountRole, account_id: accountId }],
        [],
      ])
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
  mocks.requireRole.mockReset();
  mocks.requireRole.mockResolvedValue(ownerContext);
  mocks.getConnection.mockReset();
});

describe('PATCH /api/account/members/[userId]/password', () => {
  it.each(['admin', 'agent', 'viewer'])(
    'allows the owner to reset a %s password',
    async (role) => {
      const connection = mockConnection(role);

      const response = await PATCH(patchRequest(), {
        params: Promise.resolve({ userId: 'selected-user' }),
      });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ success: true });
      expect(mocks.requireRole).toHaveBeenCalledWith('owner');

      const [updateQuery, updateValues] = connection.execute.mock.calls[1];
      expect(updateQuery.replace(/\s+/g, ' ')).toContain(
        'UPDATE users SET password_hash = ?'
      );
      expect(updateValues[1]).toBe('selected-user');
      await expect(
        verify(updateValues[0] as string, 'new-password-123')
      ).resolves.toBe(true);
      expect(connection.execute).toHaveBeenNthCalledWith(
        4,
        'DELETE FROM auth_sessions WHERE user_id = ?',
        ['selected-user']
      );
      expect(connection.commit).toHaveBeenCalledOnce();
      expect(connection.release).toHaveBeenCalledOnce();
    }
  );

  it('does not allow resetting an owner password', async () => {
    const connection = mockConnection('owner');

    const response = await PATCH(patchRequest(), {
      params: Promise.resolve({ userId: 'another-owner' }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Owner passwords cannot be reset through this feature',
    });
    expect(connection.execute).toHaveBeenCalledOnce();
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
  });

  it('does not allow the owner to reset their own password through this endpoint', async () => {
    const response = await PATCH(patchRequest(), {
      params: Promise.resolve({ userId: ownerContext.userId }),
    });

    expect(response.status).toBe(400);
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });

  it('rejects non-owners before accessing the database', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(
        new Error("This action requires the 'owner' role or higher"),
        {
          status: 403,
        }
      )
    );

    const response = await PATCH(patchRequest(), {
      params: Promise.resolve({ userId: 'selected-user' }),
    });

    expect(response.status).toBe(403);
    expect(mocks.requireRole).toHaveBeenCalledWith('owner');
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });

  it.each([
    [
      { newPassword: 'short', confirmPassword: 'short' },
      'New password must be between 8 and 1024 characters',
    ],
    [
      {
        newPassword: 'new-password-123',
        confirmPassword: 'different-password',
      },
      'New password and confirmation do not match',
    ],
  ])('rejects invalid password input', async (body, error) => {
    const response = await PATCH(patchRequest(body), {
      params: Promise.resolve({ userId: 'selected-user' }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error });
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });

  it('rejects targets outside the owner account', async () => {
    const connection = mockConnection('admin', 'another-account');

    const response = await PATCH(patchRequest(), {
      params: Promise.resolve({ userId: 'external-user' }),
    });

    expect(response.status).toBe(403);
    expect(connection.execute).toHaveBeenCalledOnce();
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
  });
});
