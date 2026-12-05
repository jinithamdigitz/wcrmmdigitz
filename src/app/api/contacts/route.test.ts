import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  getConnection: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-account', () => ({
  getCurrentAccount: vi.fn(),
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

import { DELETE } from './route';

const agentContext = {
  userId: 'agent-user',
  accountId: 'account-1',
  role: 'agent',
  account: { id: 'account-1', name: 'Acme' },
};

function deleteRequest(ids: string[]) {
  return new Request('http://localhost/api/contacts', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.getConnection.mockReset();
});

describe('DELETE /api/contacts', () => {
  it("allows an agent and scopes deletion to the agent's account", async () => {
    mocks.requireRole.mockResolvedValue(agentContext);
    const connection = {
      beginTransaction: vi.fn().mockResolvedValue(undefined),
      execute: vi.fn()
        .mockResolvedValueOnce([[{ id: 'contact-1' }], []])
        .mockResolvedValueOnce([{ affectedRows: 1 }, []])
        .mockResolvedValueOnce([{ affectedRows: 1 }, []]),
      commit: vi.fn().mockResolvedValue(undefined),
      rollback: vi.fn().mockResolvedValue(undefined),
      release: vi.fn(),
    };
    mocks.getConnection.mockResolvedValue(connection);

    const response = await DELETE(deleteRequest(['contact-1']));

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.getConnection).toHaveBeenCalledOnce();
    expect(connection.execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('WHERE account_id = ?'),
      ['account-1', 'contact-1']
    );
    expect(connection.execute).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('UPDATE flow_runs'),
      ['account-1', 'contact-1']
    );
    expect(connection.execute).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('WHERE account_id = ?'),
      ['account-1', 'contact-1']
    );
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });

  it('does not update flow runs when no requested contacts belong to the account', async () => {
    mocks.requireRole.mockResolvedValue(agentContext);
    const connection = {
      beginTransaction: vi.fn().mockResolvedValue(undefined),
      execute: vi.fn().mockResolvedValueOnce([[], []]),
      commit: vi.fn().mockResolvedValue(undefined),
      rollback: vi.fn().mockResolvedValue(undefined),
      release: vi.fn(),
    };
    mocks.getConnection.mockResolvedValue(connection);

    const response = await DELETE(deleteRequest(['contact-from-another-account']));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ success: true, deleted: 0 });
    expect(connection.execute).toHaveBeenCalledOnce();
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });

  it('rolls back contact unlinking if the delete fails', async () => {
    mocks.requireRole.mockResolvedValue(agentContext);
    const connection = {
      beginTransaction: vi.fn().mockResolvedValue(undefined),
      execute: vi.fn()
        .mockResolvedValueOnce([[{ id: 'contact-1' }], []])
        .mockResolvedValueOnce([{ affectedRows: 1 }, []])
        .mockRejectedValueOnce(new Error('delete failed')),
      commit: vi.fn().mockResolvedValue(undefined),
      rollback: vi.fn().mockResolvedValue(undefined),
      release: vi.fn(),
    };
    mocks.getConnection.mockResolvedValue(connection);

    const response = await DELETE(deleteRequest(['contact-1']));

    expect(response.status).toBe(500);
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledOnce();
  });

  it('rejects a viewer before issuing a delete query', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(
        new Error("This action requires the 'agent' role or higher"),
        {
          status: 403,
        }
      )
    );

    const response = await DELETE(deleteRequest(['contact-1']));

    expect(response.status).toBe(403);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });
});
