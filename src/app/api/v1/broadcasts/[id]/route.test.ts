import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execute, requireApiKey, ok, fail, toApiErrorResponse } = vi.hoisted(
  () => ({
    execute: vi.fn(),
    requireApiKey: vi.fn(),
    ok: vi.fn((_data: unknown, status = 200) => new Response(null, { status })),
    fail: vi.fn(
      (_code: string, _message: string, status = 400) =>
        new Response(null, { status })
    ),
    toApiErrorResponse: vi.fn(),
  })
);

vi.mock('@/lib/db/mysql', () => ({
  default: { execute },
}));
vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey,
}));
vi.mock('@/lib/api/v1/respond', () => ({
  ok,
  fail,
  toApiErrorResponse,
}));

import { GET } from './route';

const request = new Request('http://localhost/api/v1/broadcasts/broadcast-1');
const params = Promise.resolve({ id: 'broadcast-1' });

beforeEach(() => {
  vi.clearAllMocks();
  requireApiKey.mockResolvedValue({ accountId: 'account-1', supabase: {} });
  execute.mockResolvedValue([[{ id: 'broadcast-1', status: 'sent' }], []]);
});

describe('GET /api/v1/broadcasts/[id]', () => {
  it('uses the broadcasts API scope and returns the account-owned row', async () => {
    const response = await GET(request, { params });

    expect(response.status).toBe(200);
    expect(requireApiKey).toHaveBeenCalledWith(request, 'broadcasts:send', {
      includeSupabase: false,
    });
    expect(execute.mock.calls[0][0]).toContain(
      'WHERE id = ? AND account_id = ?'
    );
    expect(execute.mock.calls[0][1]).toEqual(['broadcast-1', 'account-1']);
  });

  it('returns not found for a broadcast outside the API key account', async () => {
    execute.mockResolvedValueOnce([[], []]);

    const response = await GET(request, { params });

    expect(response.status).toBe(404);
    expect(fail).toHaveBeenCalledWith('not_found', 'Broadcast not found', 404);
  });

  it('returns an explicit database failure response', async () => {
    execute.mockRejectedValueOnce(new Error('database unavailable'));

    const response = await GET(request, { params });

    expect(response.status).toBe(500);
    expect(fail).toHaveBeenCalledWith(
      'internal',
      'Failed to read broadcast',
      500
    );
  });
});
