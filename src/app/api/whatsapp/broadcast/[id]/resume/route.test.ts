import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  toErrorResponse: vi.fn(),
  after: vi.fn(),
  claimBroadcastDelivery: vi.fn(),
  planBroadcastResume: vi.fn(),
  markBroadcastSending: vi.fn(),
  releaseBroadcastDelivery: vi.fn(),
  deliverBroadcast: vi.fn(),
  finalizeBroadcastStatus: vi.fn(),
}));

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return { ...actual, after: mocks.after };
});
vi.mock('@/lib/auth/mysql-account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: mocks.toErrorResponse,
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
  deliverBroadcast: mocks.deliverBroadcast,
  finalizeBroadcastStatus: mocks.finalizeBroadcastStatus,
}));
vi.mock('@/lib/whatsapp/broadcast-resume', () => ({
  claimBroadcastDelivery: mocks.claimBroadcastDelivery,
  markBroadcastSending: mocks.markBroadcastSending,
  planBroadcastResume: mocks.planBroadcastResume,
  releaseBroadcastDelivery: mocks.releaseBroadcastDelivery,
  RESUME_SCOPES: ['pending', 'failed', 'all'],
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(() => ({ success: true })),
  rateLimitResponse: vi.fn(),
  RATE_LIMITS: { broadcast: {} },
}));

import { POST } from './route';

const request = (body: unknown = { scope: 'pending' }) =>
  new Request('http://localhost/api/whatsapp/broadcast/broadcast-1/resume', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireRole.mockResolvedValue({
    accountId: 'account-1',
    userId: 'user-1',
  });
  mocks.toErrorResponse.mockReturnValue(
    new Response('forbidden', { status: 403 })
  );
  mocks.claimBroadcastDelivery.mockResolvedValue('lock-token');
  mocks.planBroadcastResume.mockResolvedValue({
    plan: { accountId: 'account-1', broadcastId: 'broadcast-1', planned: [] },
    remaining: 0,
    unsendable: 0,
  });
});

describe('POST /api/whatsapp/broadcast/[id]/resume', () => {
  it('requires agent-level MySQL authorization before claiming delivery', async () => {
    mocks.requireRole.mockRejectedValue(new Error('viewer cannot send'));

    const response = await POST(request(), {
      params: Promise.resolve({ id: 'broadcast-1' }),
    });

    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(response.status).toBe(403);
    expect(mocks.claimBroadcastDelivery).not.toHaveBeenCalled();
  });

  it('passes the authenticated account to the claim and resume planner', async () => {
    const response = await POST(request({ scope: 'failed' }), {
      params: Promise.resolve({ id: 'broadcast-1' }),
    });

    expect(response.status).toBe(202);
    expect(mocks.claimBroadcastDelivery).toHaveBeenCalledWith(
      'account-1',
      'broadcast-1'
    );
    expect(mocks.planBroadcastResume).toHaveBeenCalledWith(
      'account-1',
      'broadcast-1',
      'failed'
    );
    expect(mocks.markBroadcastSending).toHaveBeenCalledWith(
      'account-1',
      'broadcast-1'
    );
    expect(mocks.after).toHaveBeenCalledOnce();
  });

  it('does not release another pass lock when a claim is lost', async () => {
    mocks.claimBroadcastDelivery.mockResolvedValue(null);

    const response = await POST(request(), {
      params: Promise.resolve({ id: 'broadcast-1' }),
    });

    expect(response.status).toBe(409);
    expect(mocks.releaseBroadcastDelivery).not.toHaveBeenCalled();
    expect(mocks.planBroadcastResume).not.toHaveBeenCalled();
  });

  it('releases only its own token if planning fails', async () => {
    mocks.planBroadcastResume.mockRejectedValue(new Error('planning failed'));

    const response = await POST(request(), {
      params: Promise.resolve({ id: 'broadcast-1' }),
    });

    expect(response.status).toBe(403);
    expect(mocks.releaseBroadcastDelivery).toHaveBeenCalledWith(
      'account-1',
      'broadcast-1',
      'lock-token'
    );
  });
});
