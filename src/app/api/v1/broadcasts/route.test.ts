import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireApiKey: vi.fn(),
  resolveAuditUserIdMySql: vi.fn(),
  createBroadcast: vi.fn(),
  deliverBroadcast: vi.fn(),
  finalizeBroadcastStatus: vi.fn(),
  after: vi.fn(),
  toApiErrorResponse: vi.fn(),
  ok: vi.fn((_data: unknown, status = 200) => new Response(null, { status })),
  fail: vi.fn(
    (_code: string, _message: string, status = 400) =>
      new Response(null, { status })
  ),
}));

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return { ...actual, after: mocks.after };
});
vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: mocks.requireApiKey,
}));
vi.mock('@/lib/whatsapp/mysql-contact', () => ({
  resolveAuditUserIdMySql: mocks.resolveAuditUserIdMySql,
  MySqlContactError: class MySqlContactError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));
vi.mock('@/lib/whatsapp/broadcast-core', () => ({
  BroadcastError: class BroadcastError extends Error {
    code: string;
    status: number;
    constructor(code: string, message: string, status: number) {
      super(message);
      this.code = code;
      this.status = status;
    }
  },
  createBroadcast: mocks.createBroadcast,
  deliverBroadcast: mocks.deliverBroadcast,
  finalizeBroadcastStatus: mocks.finalizeBroadcastStatus,
}));
vi.mock('@/lib/api/v1/respond', () => ({
  ok: mocks.ok,
  fail: mocks.fail,
  toApiErrorResponse: mocks.toApiErrorResponse,
}));

import { POST } from './route';

const request = (
  body: unknown = {
    template_name: 'promo',
    recipients: [{ to: '+14155550123', params: ['Ada'] }],
  }
) =>
  new Request('http://localhost/api/v1/broadcasts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const plan = {
  accountId: 'account-1',
  broadcastId: 'broadcast-1',
  planned: [{ recipientRowId: 'recipient-1' }],
  rejected: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireApiKey.mockResolvedValue({
    accountId: 'account-1',
    supabase: {},
  });
  mocks.resolveAuditUserIdMySql.mockResolvedValue('owner-1');
  mocks.createBroadcast.mockResolvedValue(plan);
  mocks.toApiErrorResponse.mockReturnValue(
    new Response('unauthorized', { status: 403 })
  );
});

describe('POST /api/v1/broadcasts', () => {
  it('requires the broadcast-send API scope and uses MySQL account ownership', async () => {
    const response = await POST(request());

    expect(response.status).toBe(202);
    expect(mocks.requireApiKey).toHaveBeenCalledWith(
      expect.any(Request),
      'broadcasts:send',
      { includeSupabase: false }
    );
    expect(mocks.resolveAuditUserIdMySql).toHaveBeenCalledWith('account-1');
    expect(mocks.createBroadcast).toHaveBeenCalledWith(
      'account-1',
      'owner-1',
      expect.objectContaining({
        templateName: 'promo',
        recipients: [{ to: '+14155550123', params: ['Ada'] }],
      })
    );
    expect(mocks.after).toHaveBeenCalledOnce();
  });

  it('does not create a broadcast when API-key scope authorization fails', async () => {
    mocks.requireApiKey.mockRejectedValue(new Error('missing scope'));

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(mocks.createBroadcast).not.toHaveBeenCalled();
    expect(mocks.resolveAuditUserIdMySql).not.toHaveBeenCalled();
  });

  it('validates the request body before database operations', async () => {
    const response = await POST(request(null));

    expect(response.status).toBe(400);
    expect(mocks.resolveAuditUserIdMySql).not.toHaveBeenCalled();
    expect(mocks.createBroadcast).not.toHaveBeenCalled();
  });
});
