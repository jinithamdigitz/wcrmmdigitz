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

import { DELETE, POST } from './route';

const context = {
  userId: 'agent-user',
  accountId: 'account-1',
  role: 'agent',
  account: { id: 'account-1', name: 'Acme' },
};

function request(method: 'POST' | 'DELETE', body: unknown) {
  return new Request('http://localhost/api/contacts/contact-1/tags', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const params = { params: Promise.resolve({ id: 'contact-1' }) };

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.requireRole.mockResolvedValue(context);
});

describe('/api/contacts/[id]/tags', () => {
  it('allows an agent and scopes contact/tag lookup to the account', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 'contact-1' }], []])
      .mockResolvedValueOnce([[{ id: 'tag-1' }], []])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]);

    const response = await POST(request('POST', { tag_id: 'tag-1' }), params);

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('contacts WHERE id = ? AND account_id = ?'),
      ['contact-1', 'account-1']
    );
    expect(mocks.execute).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('tags WHERE id = ? AND account_id = ?'),
      ['tag-1', 'account-1']
    );
  });

  it('rejects a viewer before performing contact or tag queries', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(
        new Error("This action requires the 'agent' role or higher"),
        {
          status: 403,
        }
      )
    );

    const response = await POST(request('POST', { tag_id: 'tag-1' }), params);

    expect(response.status).toBe(403);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('rejects a missing tag id before writing', async () => {
    const response = await POST(request('POST', {}), params);
    expect(response.status).toBe(400);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('removes a tag through account-scoped contact and tag checks', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 'contact-1' }], []])
      .mockResolvedValueOnce([[{ id: 'tag-1' }], []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]);

    const response = await DELETE(
      request('DELETE', { tag_id: 'tag-1' }),
      params
    );

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('agent');
    expect(mocks.execute).toHaveBeenLastCalledWith(
      'DELETE FROM contact_tags WHERE contact_id = ? AND tag_id = ?',
      ['contact-1', 'tag-1']
    );
  });
});
