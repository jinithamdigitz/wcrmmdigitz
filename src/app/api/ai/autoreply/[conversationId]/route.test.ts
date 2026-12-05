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

import { POST } from './route';

const agentContext = {
  userId: 'agent-user',
  accountId: 'account-1',
  role: 'agent',
  account: { id: 'account-1', name: 'Acme' },
};

function request(body: Record<string, unknown>) {
  return new Request('http://localhost/api/ai/autoreply/conversation-1', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const params = {
  params: Promise.resolve({ conversationId: 'conversation-1' }),
};

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
});

describe('/api/ai/autoreply/[conversationId]', () => {
  it('updates a conversation only within the authorized account', async () => {
    mocks.requireRole.mockResolvedValue(agentContext);
    mocks.execute
      .mockResolvedValueOnce([[{ id: 'conversation-1' }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const response = await POST(
      request({ paused: true, assign_to_me: true }),
      params
    );

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.execute).toHaveBeenNthCalledWith(
      1,
      'SELECT id FROM conversations WHERE id = ? AND account_id = ? LIMIT 1',
      ['conversation-1', 'account-1']
    );
    expect(mocks.execute).toHaveBeenNthCalledWith(
      2,
      'UPDATE conversations SET ai_autoreply_disabled = ?, assigned_agent_id = ? WHERE id = ? AND account_id = ?',
      [1, 'agent-user', 'conversation-1', 'account-1']
    );
  });

  it('does not modify a conversation outside the account', async () => {
    mocks.requireRole.mockResolvedValue(agentContext);
    mocks.execute.mockResolvedValueOnce([[]]);

    const response = await POST(request({ paused: false }), params);

    expect(response.status).toBe(404);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it('rejects viewers before querying conversation data', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { status: 403 })
    );

    const response = await POST(request({ paused: true }), params);

    expect(response.status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
