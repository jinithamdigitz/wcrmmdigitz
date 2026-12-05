import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execute, resolveAuditUserIdMySql, findOrCreateContactMySql } =
  vi.hoisted(() => ({
    execute: vi.fn(),
    resolveAuditUserIdMySql: vi.fn(),
    findOrCreateContactMySql: vi.fn(),
  }));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute },
}));
vi.mock('@/lib/whatsapp/mysql-contact', () => ({
  resolveAuditUserIdMySql,
  findOrCreateContactMySql,
}));

import { resolveConversationByPhone } from './resolve-conversation';

const ok = (rows: unknown[] = []) => [rows, []];

beforeEach(() => {
  vi.clearAllMocks();
  execute.mockResolvedValue(ok());
  resolveAuditUserIdMySql.mockResolvedValue('owner-1');
  findOrCreateContactMySql.mockResolvedValue({
    id: 'contact-1',
    created: false,
  });
});

describe('resolveConversationByPhone', () => {
  it('rejects invalid numbers before making any database call', async () => {
    await expect(
      resolveConversationByPhone('account-1', 'not-a-phone')
    ).rejects.toMatchObject({ code: 'bad_request', status: 400 });
    expect(execute).not.toHaveBeenCalled();
  });

  it('requires WhatsApp configuration before resolving account data', async () => {
    execute.mockResolvedValueOnce(ok([]));

    await expect(
      resolveConversationByPhone('account-1', '+14155550123')
    ).rejects.toMatchObject({
      code: 'whatsapp_not_configured',
      status: 400,
    });
    expect(execute.mock.calls[0][1]).toEqual(['account-1']);
    expect(resolveAuditUserIdMySql).not.toHaveBeenCalled();
  });

  it('surfaces a configuration lookup failure as a database error', async () => {
    execute.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(
      resolveConversationByPhone('account-1', '+14155550123')
    ).rejects.toMatchObject({ code: 'db_error', status: 500 });
  });

  it('returns an account-scoped existing conversation without creating one', async () => {
    execute
      .mockResolvedValueOnce(ok([{ id: 'whatsapp-config-1' }]))
      .mockResolvedValueOnce(ok([{ id: 'conversation-1' }]));

    await expect(
      resolveConversationByPhone('account-1', '+1 (415) 555-0123')
    ).resolves.toEqual({
      conversationId: 'conversation-1',
      contactId: 'contact-1',
      contactCreated: false,
    });

    expect(resolveAuditUserIdMySql).toHaveBeenCalledWith('account-1');
    expect(findOrCreateContactMySql).toHaveBeenCalledWith(
      'account-1',
      'owner-1',
      '14155550123',
      undefined
    );
    expect(execute.mock.calls[1][0]).toContain(
      'WHERE account_id = ? AND contact_id = ?'
    );
    expect(execute.mock.calls[1][1]).toEqual(['account-1', 'contact-1']);
  });

  it('creates a conversation with account and audit-owner scope', async () => {
    execute
      .mockResolvedValueOnce(ok([{ id: 'whatsapp-config-1' }]))
      .mockResolvedValueOnce(ok([]))
      .mockResolvedValueOnce(ok());
    findOrCreateContactMySql.mockResolvedValueOnce({
      id: 'contact-2',
      created: true,
    });

    const result = await resolveConversationByPhone(
      'account-1',
      '+14155550199',
      'Jane'
    );

    expect(result).toMatchObject({
      contactId: 'contact-2',
      contactCreated: true,
    });
    expect(execute.mock.calls[2][0]).toContain('INSERT INTO conversations');
    expect(execute.mock.calls[2][1]).toEqual([
      expect.any(String),
      'account-1',
      'owner-1',
      'contact-2',
    ]);
  });

  it('recovers from a concurrent conversation insert using an account-scoped lookup', async () => {
    const duplicate = Object.assign(new Error('duplicate'), {
      code: 'ER_DUP_ENTRY',
    });
    execute
      .mockResolvedValueOnce(ok([{ id: 'whatsapp-config-1' }]))
      .mockResolvedValueOnce(ok([]))
      .mockRejectedValueOnce(duplicate)
      .mockResolvedValueOnce(ok([{ id: 'winner-conversation' }]));

    await expect(
      resolveConversationByPhone('account-1', '+14155550123')
    ).resolves.toEqual({
      conversationId: 'winner-conversation',
      contactId: 'contact-1',
      contactCreated: false,
    });
    expect(execute.mock.calls[3][0]).toContain(
      'WHERE account_id = ? AND contact_id = ?'
    );
    expect(execute.mock.calls[3][1]).toEqual(['account-1', 'contact-1']);
  });

  it('surfaces a failed conversation insert as an explicit database error', async () => {
    execute
      .mockResolvedValueOnce(ok([{ id: 'whatsapp-config-1' }]))
      .mockResolvedValueOnce(ok([]))
      .mockRejectedValueOnce(new Error('database unavailable'));

    await expect(
      resolveConversationByPhone('account-1', '+14155550123')
    ).rejects.toMatchObject({ code: 'db_error', status: 500 });
  });

  it('surfaces a failed account-scoped conversation lookup', async () => {
    execute
      .mockResolvedValueOnce(ok([{ id: 'whatsapp-config-1' }]))
      .mockRejectedValueOnce(new Error('database unavailable'));

    await expect(
      resolveConversationByPhone('account-1', '+14155550123')
    ).rejects.toMatchObject({ code: 'db_error', status: 500 });
  });

  it('surfaces MySQL account-owner resolution failures as database errors', async () => {
    execute.mockResolvedValueOnce(ok([{ id: 'whatsapp-config-1' }]));
    resolveAuditUserIdMySql.mockRejectedValueOnce(
      new Error('owner query failed')
    );

    await expect(
      resolveConversationByPhone('account-1', '+14155550123')
    ).rejects.toMatchObject({ code: 'db_error', status: 500 });
    expect(resolveAuditUserIdMySql).toHaveBeenCalledOnce();
  });
});
