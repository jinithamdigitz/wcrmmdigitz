import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute },
}));

import {
  findOrCreateContactMySql,
  resolveAuditUserIdMySql,
} from './mysql-contact';

const rows = (data: unknown[]) => [data, []];
const ok = (affectedRows = 1) => [{ affectedRows }, []];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('resolveAuditUserIdMySql', () => {
  it('uses the account WhatsApp configuration owner first', async () => {
    execute.mockResolvedValueOnce(rows([{ user_id: 'config-owner' }]));

    await expect(resolveAuditUserIdMySql('account-1')).resolves.toBe(
      'config-owner'
    );
    expect(execute.mock.calls[0][1]).toEqual(['account-1']);
    expect(execute).toHaveBeenCalledOnce();
  });

  it('falls back to the owner of the same account', async () => {
    execute
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([{ owner_user_id: 'account-owner' }]));

    await expect(resolveAuditUserIdMySql('account-1')).resolves.toBe(
      'account-owner'
    );
    expect(execute.mock.calls[1][1]).toEqual(['account-1']);
  });

  it('fails explicitly when neither owner is available', async () => {
    execute.mockResolvedValueOnce(rows([])).mockResolvedValueOnce(rows([]));

    await expect(resolveAuditUserIdMySql('account-1')).rejects.toMatchObject({
      status: 500,
    });
  });
});

describe('findOrCreateContactMySql account isolation', () => {
  it('finds a phone only within the requested account', async () => {
    execute.mockResolvedValueOnce(
      rows([{ id: 'contact-1', phone: '+14155550123', name: 'Ada' }])
    );

    await expect(
      findOrCreateContactMySql('account-1', 'owner-1', '+14155550123', 'Ada')
    ).resolves.toMatchObject({ id: 'contact-1', created: false });

    expect(execute.mock.calls[0][0]).toContain('WHERE account_id = ?');
    expect(execute.mock.calls[0][1]).toEqual(['account-1', '%55550123']);
  });

  it('inserts new contacts with the requested account and audit owner', async () => {
    execute.mockResolvedValueOnce(rows([])).mockResolvedValueOnce(ok());

    const contact = await findOrCreateContactMySql(
      'account-1',
      'owner-1',
      '+14155550123'
    );

    expect(execute.mock.calls[1][0]).toContain('INSERT INTO contacts');
    expect(execute.mock.calls[1][1]).toEqual([
      expect.any(String),
      'account-1',
      'owner-1',
      '14155550123',
      '14155550123',
    ]);
    expect(contact.created).toBe(true);
  });

  it('re-resolves concurrent duplicate contact creation in the same account', async () => {
    execute
      .mockResolvedValueOnce(rows([]))
      .mockRejectedValueOnce(
        Object.assign(new Error('duplicate phone'), { code: 'ER_DUP_ENTRY' })
      )
      .mockResolvedValueOnce(
        rows([{ id: 'winner', phone: '14155550123', name: 'Ada' }])
      );

    await expect(
      findOrCreateContactMySql('account-1', 'owner-1', '+14155550123')
    ).resolves.toMatchObject({ id: 'winner', created: false });
    expect(execute.mock.calls[2][1]).toEqual(['account-1', '%55550123']);
  });

  it('rejects invalid input and propagates non-duplicate database failures', async () => {
    await expect(
      findOrCreateContactMySql('account-1', 'owner-1', 'invalid')
    ).rejects.toMatchObject({ status: 400 });

    execute.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(
      findOrCreateContactMySql('account-1', 'owner-1', '+14155550123')
    ).rejects.toThrow('database unavailable');
  });
});
