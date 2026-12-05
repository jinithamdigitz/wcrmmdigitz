import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hash, verify } from 'argon2';

const mocks = vi.hoisted(() => ({
  getCurrentSession: vi.fn(),
  getConnection: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-session', () => ({
  getCurrentSession: mocks.getCurrentSession,
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { getConnection: mocks.getConnection },
}));

import { PATCH } from './route';

let currentPasswordHash: string;

function patchRequest(
  body: Record<string, unknown> = {
    currentPassword: 'current-password',
    newPassword: 'new-password-123',
    confirmPassword: 'new-password-123',
  }
) {
  return new Request('http://localhost/api/auth/password', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function mockConnection(passwordHash: string | null = currentPasswordHash) {
  const connection = {
    beginTransaction: vi.fn().mockResolvedValue(undefined),
    execute: vi
      .fn()
      .mockResolvedValueOnce([[{ password_hash: passwordHash }], []])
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

beforeAll(async () => {
  currentPasswordHash = await hash('current-password');
});

beforeEach(() => {
  mocks.getCurrentSession.mockReset();
  mocks.getConnection.mockReset();
});

describe('PATCH /api/auth/password', () => {
  it.each([
    ['owner', 'owner-user'],
    ['admin', 'admin-user'],
    ['staff (agent)', 'staff-user'],
    ['viewer', 'viewer-user'],
  ])('allows %s to change their own password', async (_role, userId) => {
    const sessionId = `${userId}-session`;
    mocks.getCurrentSession.mockResolvedValue({
      user: { id: userId, email: `${userId}@example.test` },
      sessionId,
    });
    const connection = mockConnection();

    const response = await PATCH(
      patchRequest({
        currentPassword: 'current-password',
        newPassword: 'new-password-123',
        confirmPassword: 'new-password-123',
        userId: 'another-user',
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });

    const [updateQuery, updateValues] = connection.execute.mock.calls[1];
    expect(updateQuery).toContain('UPDATE users SET password_hash = ?');
    expect(updateQuery).toContain('WHERE id = ?');
    expect(updateValues[1]).toBe(userId);
    expect(updateValues[1]).not.toBe('another-user');

    const changedPasswordHash = updateValues[0] as string;
    await expect(verify(changedPasswordHash, 'new-password-123')).resolves.toBe(
      true
    );
    expect(connection.execute).toHaveBeenNthCalledWith(
      4,
      'DELETE FROM auth_sessions WHERE user_id = ? AND id <> ?',
      [userId, sessionId]
    );
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });

  it('rejects unauthenticated requests without accessing the database', async () => {
    mocks.getCurrentSession.mockResolvedValue(null);

    const response = await PATCH(patchRequest());

    expect(response.status).toBe(401);
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });

  it('rejects a mismatched confirmation before accessing the database', async () => {
    mocks.getCurrentSession.mockResolvedValue({
      user: { id: 'user-1', email: 'user@example.test' },
      sessionId: 'session-1',
    });

    const response = await PATCH(
      patchRequest({
        currentPassword: 'current-password',
        newPassword: 'new-password-123',
        confirmPassword: 'different-password-123',
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'New password and confirmation do not match',
    });
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });

  it('rejects an incorrect current password without changing the hash', async () => {
    mocks.getCurrentSession.mockResolvedValue({
      user: { id: 'user-1', email: 'user@example.test' },
      sessionId: 'session-1',
    });
    const connection = mockConnection(await hash('different-password'));

    const response = await PATCH(
      patchRequest({
        currentPassword: 'incorrect-password',
        newPassword: 'new-password-123',
        confirmPassword: 'new-password-123',
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Current password is incorrect',
    });
    expect(connection.execute).toHaveBeenCalledOnce();
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });
});
