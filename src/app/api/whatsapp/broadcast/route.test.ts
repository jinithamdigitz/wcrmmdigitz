import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  decrypt: vi.fn(),
  resolveTemplateRowMySql: vi.fn(),
  sendTemplateMessage: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? 'Internal server error' },
      { status: error.status ?? 500 }
    ),
}));
vi.mock('@/lib/db/mysql', () => ({ default: { execute: mocks.execute } }));
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: mocks.decrypt }));
vi.mock('@/lib/whatsapp/template-body-mysql', () => ({
  resolveTemplateRowMySql: mocks.resolveTemplateRowMySql,
}));
vi.mock('@/lib/whatsapp/meta-api', () => ({
  sendTemplateMessage: mocks.sendTemplateMessage,
}));

import { POST } from './route';

const agent = {
  userId: 'agent-1',
  accountId: 'account-1',
  role: 'agent',
  account: { id: 'account-1', name: 'Acme' },
};

function request() {
  return new Request('http://localhost/api/whatsapp/broadcast', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      template_name: 'welcome',
      recipients: [{ phone: '+15551234567', params: ['A'] }],
    }),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.decrypt.mockReset();
  mocks.resolveTemplateRowMySql.mockReset();
  mocks.sendTemplateMessage.mockReset();
  mocks.requireRole.mockResolvedValue(agent);
  mocks.execute.mockResolvedValue([
    [{ phone_number_id: 'phone-1', access_token: 'encrypted' }],
  ]);
  mocks.decrypt.mockReturnValue('token');
  mocks.resolveTemplateRowMySql.mockResolvedValue({
    row: null,
    malformed: false,
    language: 'en_US',
  });
  mocks.sendTemplateMessage.mockResolvedValue({ messageId: 'wamid-1' });
});

describe('POST /api/whatsapp/broadcast', () => {
  it('uses account-scoped MySQL configuration before sending to Meta', async () => {
    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ success: true, total: 1, sent: 1, failed: 0 });
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('WHERE account_id = ?'),
      ['account-1']
    );
    expect(mocks.resolveTemplateRowMySql).toHaveBeenCalledWith(
      'account-1',
      'welcome',
      undefined
    );
    expect(mocks.sendTemplateMessage).toHaveBeenCalled();
  });

  it('rejects viewers before any Meta side effect', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { status: 403 })
    );

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.sendTemplateMessage).not.toHaveBeenCalled();
  });
});
