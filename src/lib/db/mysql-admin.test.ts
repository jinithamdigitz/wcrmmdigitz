import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute, query: vi.fn() },
}));

import { mysqlAdmin } from './mysql-admin';

describe('mysqlAdmin query modifiers', () => {
  beforeEach(() => {
    execute.mockReset();
    execute.mockResolvedValue([[], []]);
  });

  it('applies ordering and inclusive range pagination', async () => {
    await mysqlAdmin()
      .from('ai_knowledge_chunks')
      .select('id,content')
      .eq('account_id', 'account-1')
      .order('created_at', { ascending: false })
      .order('id')
      .limit(25)
      .range(10, 14);

    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain('ORDER BY `created_at` DESC, `id` ASC');
    expect(sql).toContain('LIMIT ? OFFSET ?');
    expect(params).toEqual(['account-1', 5, 10]);
  });

  it('chains LIKE filters after equality filters with parameterized values', async () => {
    await mysqlAdmin()
      .from('contacts')
      .select('id')
      .eq('account_id', 'account-1')
      .like('phone', '%12345678');

    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain(
      'WHERE `account_id` = ? AND `phone` LIKE ?',
    );
    expect(sql).not.toContain('%12345678');
    expect(params).toEqual(['account-1', '%12345678']);
  });

  it('supports an offset without a limit', async () => {
    await mysqlAdmin().from('ai_knowledge_chunks').select('id').range(4, 8);

    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain('LIMIT ? OFFSET ?');
    expect(params).toEqual([5, 4]);
  });

  it('rejects invalid pagination instead of silently changing it', () => {
    expect(() => mysqlAdmin().from('ai_knowledge_chunks').limit(-1)).toThrow(
      'limit must be a non-negative integer',
    );
    expect(() =>
      mysqlAdmin().from('ai_knowledge_chunks').range(3, 2),
    ).toThrow('range end must not precede range start');
  });
});

describe('mysqlAdmin knowledge RPCs', () => {
  beforeEach(() => {
    execute.mockReset();
    execute.mockResolvedValue([[], []]);
  });

  it('returns account-scoped MySQL full-text matches', async () => {
    const rows = [{ id: 'chunk-1', document_id: 'doc-1', content: 'hello world' }];
    execute.mockResolvedValueOnce([rows, []]);

    const result = await mysqlAdmin().rpc('match_ai_knowledge_fts', {
      p_account_id: 'account-1',
      p_query: 'hello world',
      p_match_count: 7,
    });

    expect(result).toEqual({ data: rows, error: null });
    expect(execute.mock.calls[0][0]).toContain(
      'MATCH(content) AGAINST (? IN NATURAL LANGUAGE MODE)',
    );
    expect(execute.mock.calls[0][0]).toContain('WHERE account_id = ?');
    expect(execute.mock.calls[0][1]).toEqual([
      'account-1',
      'hello world',
      'hello world',
      7,
    ]);
  });

  it('falls back to scoped substring matching when FTS has no hits', async () => {
    const rows = [{ id: 'chunk-2', document_id: 'doc-2', content: 'Useful hello notes' }];
    execute.mockResolvedValueOnce([[], []]).mockResolvedValueOnce([rows, []]);

    const result = await mysqlAdmin().rpc('match_ai_knowledge_fts', {
      p_account_id: 'account-1',
      p_query: 'hello world',
    });

    expect(result).toEqual({ data: rows, error: null });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[1][0]).toContain('WHERE account_id = ?');
    expect(execute.mock.calls[1][0]).toContain("content LIKE ? ESCAPE '!'");
    expect(execute.mock.calls[1][1]).toEqual([
      'account-1',
      '%hello%',
      '%world%',
      5,
    ]);
  });

  it('reports semantic search as unavailable instead of returning fake results', async () => {
    const result = await mysqlAdmin().rpc('match_ai_knowledge_semantic', {
      p_account_id: 'account-1',
    });

    expect(result.data).toBeNull();
    expect(result.error?.message).toContain('vector search service');
    expect(execute).not.toHaveBeenCalled();
  });
});
