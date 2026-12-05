import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  getConnection: vi.fn(),
  sendMessageToConversation: vi.fn(),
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
  default: {
    execute: mocks.execute,
    getConnection: mocks.getConnection,
  },
}));
vi.mock('@/lib/whatsapp/send-message', () => ({
  SendMessageError: class SendMessageError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  sendMessageToConversation: mocks.sendMessageToConversation,
  validateSendMessageParams: vi.fn(),
}));

import { POST } from './route';

const agent = {
  userId: 'agent-1',
  accountId: 'account-1',
  role: 'agent',
  account: { id: 'account-1', name: 'Acme' },
};

function request(body: Record<string, unknown>) {
  return new Request('http://localhost/api/whatsapp/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.getConnection.mockReset();
  mocks.sendMessageToConversation.mockReset();
  mocks.requireRole.mockResolvedValue(agent);
  mocks.sendMessageToConversation.mockResolvedValue({
    messageId: 'message-1',
    whatsappMessageId: 'wamid-1',
  });
});

describe('POST /api/whatsapp/send', () => {
  it('authorizes agent and verifies an existing conversation by account', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 'conversation-1' }]]);

    const response = await POST(
      request({
        conversation_id: 'conversation-1',
        message_type: 'text',
        content_text: 'hello',
      })
    );

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.execute).toHaveBeenCalledWith(
      'SELECT id FROM conversations WHERE id = ? AND account_id = ? LIMIT 1',
      ['conversation-1', 'account-1']
    );
    expect(mocks.sendMessageToConversation).toHaveBeenCalledWith(
      'account-1',
      expect.objectContaining({
        conversationId: 'conversation-1',
        senderId: 'agent-1',
        messageType: 'text',
      })
    );
  });

  it('does not send when the conversation belongs to another account', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);

    const response = await POST(
      request({
        conversation_id: 'foreign-conversation',
        message_type: 'text',
        content_text: 'hello',
      })
    );

    expect(response.status).toBe(404);
    expect(mocks.sendMessageToConversation).not.toHaveBeenCalled();
  });

  it('rejects viewers before querying or sending', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { status: 403 })
    );

    const response = await POST(
      request({
        conversation_id: 'conversation-1',
        message_type: 'text',
        content_text: 'hello',
      })
    );

    expect(response.status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.sendMessageToConversation).not.toHaveBeenCalled();
  });
});
