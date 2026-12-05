import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  runAutomationsForTrigger: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? 'Internal server error' },
      { status: error.status ?? 500 }
    ),
}));

vi.mock('@/lib/automations/engine', () => ({
  runAutomationsForTrigger: mocks.runAutomationsForTrigger,
}));

import { POST } from './route';

const agentContext = {
  userId: 'agent-user',
  accountId: 'account-1',
  role: 'agent',
  account: { id: 'account-1', name: 'Acme' },
};

function request() {
  return new Request('http://localhost/api/automations/engine', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      trigger_type: 'keyword_match',
      contact_id: 'contact-1',
    }),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.runAutomationsForTrigger.mockReset();
});

describe('/api/automations/engine', () => {
  it('uses the MySQL account session and dispatches only for that account', async () => {
    mocks.requireRole.mockResolvedValue(agentContext);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.runAutomationsForTrigger).toHaveBeenCalledWith({
      accountId: 'account-1',
      triggerType: 'keyword_match',
      contactId: 'contact-1',
      context: {},
    });
  });

  it('does not dispatch for an unauthorized caller', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { status: 403 })
    );

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(mocks.runAutomationsForTrigger).not.toHaveBeenCalled();
  });
});
