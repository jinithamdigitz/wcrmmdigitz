import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  decrypt: vi.fn(),
  sendReactionMessage: vi.fn(),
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

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: mocks.decrypt,
}));

vi.mock('@/lib/whatsapp/meta-api', () => ({
  sendReactionMessage: mocks.sendReactionMessage,
}));

import { POST } from './route';

const agentContext = {
  userId: 'agent-user',
  accountId: 'account-1',
  role: 'agent',
  account: { id: 'account-1', name: 'Acme' },
};

function request(messageId = 'message-1', emoji = '👍') {
  return new Request('http://localhost/api/whatsapp/react', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message_id: messageId, emoji }),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.decrypt.mockReset();
  mocks.sendReactionMessage.mockReset();
  mocks.requireRole.mockResolvedValue(agentContext);
  mocks.decrypt.mockReturnValue('access-token');
  mocks.sendReactionMessage.mockResolvedValue(undefined);
});

describe('/api/whatsapp/react', () => {
  it('looks up the message within the account and persists the reaction in MySQL', async () => {
    mocks.execute
      .mockResolvedValueOnce([
        [
          {
            id: 'message-1',
            message_id: 'meta-message-1',
            conversation_id: 'conversation-1',
            phone: '+15555550123',
            wa_user_id: null,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [{ phone_number_id: 'phone-number-1', access_token: 'encrypted' }],
      ])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('WHERE m.id = ? AND cv.account_id = ?'),
      ['message-1', 'account-1']
    );
    expect(mocks.sendReactionMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        phoneNumberId: 'phone-number-1',
        to: '15555550123',
        targetMessageId: 'meta-message-1',
        emoji: '👍',
      })
    );
    expect(mocks.execute).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('INSERT INTO message_reactions'),
      ['message-1', 'conversation-1', 'agent-user', '👍']
    );
  });

  it('does not send a reaction when the message is outside the account', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);

    const response = await POST(request());

    expect(response.status).toBe(404);
    expect(mocks.sendReactionMessage).not.toHaveBeenCalled();
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it('rejects viewers before looking up messages', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { status: 403 })
    );

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.sendReactionMessage).not.toHaveBeenCalled();
  });
});
