import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  decrypt: vi.fn(),
  validateAiCredentials: vi.fn(),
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

vi.mock('@/lib/ai/validate', () => ({
  validateAiCredentials: mocks.validateAiCredentials,
}));

import { POST } from './route';

const adminContext = {
  userId: 'admin-user',
  accountId: 'account-1',
  role: 'admin',
  account: { id: 'account-1', name: 'Acme' },
};

function request(body: Record<string, unknown>) {
  return new Request('http://localhost/api/ai/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.decrypt.mockReset();
  mocks.validateAiCredentials.mockReset();
});

describe('/api/ai/test', () => {
  it('loads a saved key from the caller account before testing it', async () => {
    mocks.requireRole.mockResolvedValue(adminContext);
    mocks.execute.mockResolvedValue([[{ api_key: 'encrypted-key' }]]);
    mocks.decrypt.mockReturnValue('plain-key');

    const response = await POST(
      request({ provider: 'openai', model: 'gpt-test' })
    );

    expect(response.status).toBe(200);
    expect(mocks.execute).toHaveBeenCalledWith(
      'SELECT api_key FROM ai_configs WHERE account_id = ? LIMIT 1',
      ['account-1']
    );
    expect(mocks.validateAiCredentials).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: 'plain-key' })
    );
  });

  it('returns an explicit error when the account config lookup fails', async () => {
    mocks.requireRole.mockResolvedValue(adminContext);
    mocks.execute.mockRejectedValue(new Error('database unavailable'));

    const response = await POST(
      request({ provider: 'openai', model: 'gpt-test' })
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'Failed to load the saved AI configuration.',
    });
    expect(mocks.validateAiCredentials).not.toHaveBeenCalled();
  });
});
