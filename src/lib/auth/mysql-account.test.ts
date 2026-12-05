import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentSession: vi.fn(),
  execute: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-session', () => ({
  getCurrentSession: mocks.getCurrentSession,
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute: mocks.execute },
}));

import { requireRole, ForbiddenError } from './mysql-account';

beforeEach(() => {
  mocks.getCurrentSession.mockReset();
  mocks.execute.mockReset();
  mocks.getCurrentSession.mockResolvedValue({
    user: { id: 'user-1', email: 'user@example.test' },
    sessionId: 'session-1',
  });
});

describe('MySQL account role authorization', () => {
  it.each(['owner', 'admin', 'agent'] as const)(
    'allows %s to resume account broadcasts',
    async (role) => {
      mocks.execute.mockResolvedValue([
        [{ account_id: 'account-1', account_role: role, account_name: 'Acme' }],
        [],
      ]);

      await expect(requireRole('agent')).resolves.toMatchObject({
        accountId: 'account-1',
        role,
      });
    }
  );

  it('rejects viewers from resuming account broadcasts', async () => {
    mocks.execute.mockResolvedValue([
      [
        {
          account_id: 'account-1',
          account_role: 'viewer',
          account_name: 'Acme',
        },
      ],
      [],
    ]);

    await expect(requireRole('agent')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each(['owner', 'admin'] as const)(
    'allows %s to perform admin-only account actions',
    async (role) => {
      mocks.execute.mockResolvedValue([
        [{ account_id: 'account-1', account_role: role, account_name: 'Acme' }],
        [],
      ]);

      const context = await requireRole('admin');

      expect(context).toMatchObject({
        userId: 'user-1',
        accountId: 'account-1',
        role,
      });
    }
  );

  it.each(['agent', 'viewer'] as const)(
    'rejects %s from admin-only account actions',
    async (role) => {
      mocks.execute.mockResolvedValue([
        [{ account_id: 'account-1', account_role: role, account_name: 'Acme' }],
        [],
      ]);

      await expect(requireRole('admin')).rejects.toBeInstanceOf(ForbiddenError);
    }
  );
});
