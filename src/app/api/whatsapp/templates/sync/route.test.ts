import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  decrypt: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-account', () => ({
  ForbiddenError: class ForbiddenError extends Error {
    readonly status = 403;
  },
  UnauthorizedError: class UnauthorizedError extends Error {
    readonly status = 401;
  },
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? 'Internal server error' },
      { status: error.status ?? 500 }
    ),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute: mocks.execute },
}));

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: mocks.decrypt,
}));

import { ForbiddenError } from '@/lib/auth/mysql-account';
import { POST } from './route';

const adminContext = {
  userId: 'admin-user',
  accountId: 'account-1',
  role: 'admin',
  account: { id: 'account-1', name: 'Acme' },
};

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.decrypt.mockReset();
  mocks.requireRole.mockResolvedValue(adminContext);
  mocks.decrypt.mockReturnValue('access-token');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('/api/whatsapp/templates/sync', () => {
  it('syncs Meta templates into account-scoped MySQL rows', async () => {
    mocks.execute
      .mockResolvedValueOnce([
        [
          {
            waba_id: 'waba-1',
            phone_number_id: 'phone-1',
            access_token: 'encrypted-token',
          },
        ],
      ])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          data: [
            {
              id: 'meta-template-1',
              name: 'welcome',
              language: 'en_US',
              status: 'APPROVED',
              category: 'UTILITY',
              components: [{ type: 'BODY', text: 'Hello' }],
            },
          ],
        })
      )
    );

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      total: 1,
      inserted: 1,
      updated: 0,
    });
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('FROM whatsapp_config WHERE account_id = ?'),
      ['account-1']
    );
    expect(mocks.execute).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining(
        'WHERE account_id = ? AND name = ? AND language = ?'
      ),
      ['account-1', 'welcome', 'en_US']
    );
    expect(mocks.execute.mock.calls[2][1]).toEqual(
      expect.arrayContaining(['account-1', 'admin-user', 'welcome'])
    );
  });

  it('does not contact Meta or query configuration for a viewer', async () => {
    mocks.requireRole.mockRejectedValue(new ForbiddenError('Forbidden'));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST();

    expect(response.status).toBe(403);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
