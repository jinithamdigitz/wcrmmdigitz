import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  requireMenuVisibility: vi.fn(async () => undefined),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute: mocks.execute, query: mocks.query },
}));
vi.mock('@/lib/auth/mysql-account', () => ({
  getCurrentAccount: vi.fn(async () => ({
    userId: 'user-1',
    accountId: 'account-1',
    role: 'owner',
  })),
  requireMenuVisibility: mocks.requireMenuVisibility,
  toErrorResponse: vi.fn(
    (error: unknown) =>
      new Response(JSON.stringify({ error: String(error) }), { status: 500 })
  ),
}));

import { POST } from './route';

describe('POST /api/mysql/rpc', () => {
  beforeEach(() => {
    mocks.execute.mockReset();
    mocks.query.mockReset();
    mocks.requireMenuVisibility.mockReset().mockResolvedValue(undefined);
  });

  it('filters contacts by tags with account scoping and pagination', async () => {
    mocks.query.mockResolvedValue([
      [{ id: 'contact-1', account_id: 'account-1', total_count: 1 }],
    ]);
    const request = new Request('http://localhost/api/mysql/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'filter_contacts_by_tags',
        args: {
          p_tag_ids: ['tag-1', 'tag-2'],
          p_search: 'Ada',
          p_limit: 25,
          p_offset: 0,
        },
      }),
    });

    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data).toEqual([
      { id: 'contact-1', account_id: 'account-1', total_count: 1 },
    ]);
    expect(mocks.query).toHaveBeenCalledOnce();
    expect(mocks.requireMenuVisibility).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'account-1' }),
      ['/contacts']
    );
    const [sql, params] = mocks.query.mock.calls[0];
    expect(sql).toContain('c.account_id=?');
    expect(sql).toContain('contact_tags');
    expect(sql).toContain('t.account_id=c.account_id');
    expect(params.slice(0, 3)).toEqual(['account-1', 'tag-1', 'tag-2']);
  });

  it('returns no tagged contacts for an empty tag list without crossing accounts', async () => {
    mocks.query.mockResolvedValue([
      [{ id: 'contact-1', account_id: 'account-1', total_count: 1 }],
    ]);
    const request = new Request('http://localhost/api/mysql/rpc', {
      method: 'POST',
      body: JSON.stringify({
        name: 'filter_contacts_by_tags',
        args: { p_tag_ids: [], p_limit: 25, p_offset: 0 },
      }),
    });

    await POST(request);
    const [sql, params] = mocks.query.mock.calls[0];
    expect(sql).toContain('WHERE c.account_id=?');
    expect(params[0]).toBe('account-1');
  });

  it('uses the authenticated account for knowledge full-text search', async () => {
    const rows = [
      { id: 'chunk-1', document_id: 'doc-1', content: 'hello world' },
    ];
    mocks.execute.mockResolvedValue([rows, []]);
    const request = new Request('http://localhost/api/mysql/rpc', {
      method: 'POST',
      body: JSON.stringify({
        name: 'match_ai_knowledge_fts',
        args: {
          p_account_id: 'other-account',
          p_query: 'hello',
          p_match_count: 3,
        },
      }),
    });

    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data).toEqual(rows);
    expect(mocks.execute.mock.calls[0][1][0]).toBe('account-1');
  });

  it('explicitly reports semantic search as unavailable', async () => {
    const request = new Request('http://localhost/api/mysql/rpc', {
      method: 'POST',
      body: JSON.stringify({
        name: 'match_ai_knowledge_semantic',
        args: { p_account_id: 'account-1' },
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(501);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
