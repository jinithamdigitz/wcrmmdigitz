import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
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
  default: { execute: mocks.execute },
}));

import { GET } from './route';

const adminContext = {
  userId: 'admin-user',
  accountId: 'account-1',
  role: 'admin',
  account: { id: 'account-1', name: 'Acme' },
};

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
});

describe('/api/ai/usage', () => {
  it('reads only the authorized account usage from MySQL', async () => {
    mocks.requireRole.mockResolvedValue(adminContext);
    mocks.execute.mockResolvedValue([
      [
        {
          created_at: new Date(),
          mode: 'draft',
          provider: 'openai',
          model: 'gpt-test',
          prompt_tokens: 2,
          completion_tokens: 3,
          total_tokens: 5,
        },
      ],
    ]);

    const response = await GET(
      new Request('http://localhost/api/ai/usage?days=30')
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('WHERE account_id = ? AND created_at >= ?'),
      ['account-1', expect.any(Date), 10_001]
    );
    expect(body.totals.total_tokens).toBe(5);
  });

  it('reports database failures instead of returning an empty success', async () => {
    mocks.requireRole.mockResolvedValue(adminContext);
    mocks.execute.mockRejectedValue(new Error('database unavailable'));

    const response = await GET(new Request('http://localhost/api/ai/usage'));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Failed to load usage' });
  });
});
