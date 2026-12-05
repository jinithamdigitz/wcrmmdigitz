import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execute, resolveTemplateRowMySql } = vi.hoisted(() => ({
  execute: vi.fn(),
  resolveTemplateRowMySql: vi.fn(),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute },
}));
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (value: string) => `decrypted:${value}`,
}));
vi.mock('@/lib/whatsapp/template-body-mysql', () => ({
  resolveTemplateRowMySql,
}));

import { BroadcastError } from './broadcast-core';
import {
  claimBroadcastDelivery,
  DELIVERY_LOCK_STALE_MS,
  markBroadcastSending,
  planBroadcastResume,
  releaseBroadcastDelivery,
  RESUME_MAX_PER_REQUEST,
} from './broadcast-resume';

const ok = (affectedRows = 1) => [{ affectedRows }, []];
const broadcastRows = [
  {
    id: 'broadcast-1',
    template_name: 'order_update',
    template_language: 'en_US',
  },
];
const recipient = (
  id: string,
  phone: string | null,
  params: unknown = ['Ada']
) => ({
  id,
  phone,
  template_params: params,
});

beforeEach(() => {
  vi.clearAllMocks();
  execute.mockResolvedValue(ok());
  resolveTemplateRowMySql.mockResolvedValue({
    row: null,
    malformed: false,
    language: 'en_US',
  });
});

describe('parent delivery lease', () => {
  it('claims with a token and an account-scoped stale-lock condition', async () => {
    execute.mockResolvedValueOnce(ok(1));
    const now = new Date('2026-08-11T12:00:00Z');

    const token = await claimBroadcastDelivery('account-1', 'broadcast-1', now);

    expect(token).toMatch(/^[0-9a-f-]{36}$/i);
    expect(execute.mock.calls[0][0]).toContain('delivery_lock_token = ?');
    expect(execute.mock.calls[0][0]).toContain('account_id = ?');
    expect(execute.mock.calls[0][1]).toEqual([
      now,
      token,
      'broadcast-1',
      'account-1',
      new Date(now.getTime() - DELIVERY_LOCK_STALE_MS),
    ]);
  });

  it('allows only one concurrent resume request to claim the parent', async () => {
    let locked = false;
    execute.mockImplementation(async () => {
      if (locked) return ok(0);
      locked = true;
      return ok(1);
    });

    const tokens = await Promise.all([
      claimBroadcastDelivery('account-1', 'broadcast-1'),
      claimBroadcastDelivery('account-1', 'broadcast-1'),
    ]);

    expect(tokens.filter(Boolean)).toHaveLength(1);
  });

  it('returns no claim when another pass owns it', async () => {
    execute.mockResolvedValueOnce(ok(0));
    await expect(
      claimBroadcastDelivery('account-1', 'broadcast-1')
    ).resolves.toBeNull();
  });

  it('releases only the matching account and lock token', async () => {
    await releaseBroadcastDelivery('account-1', 'broadcast-1', 'lease-token');

    expect(execute.mock.calls[0][0]).toContain('account_id = ?');
    expect(execute.mock.calls[0][0]).toContain('delivery_lock_token = ?');
    expect(execute.mock.calls[0][1]).toEqual([
      'broadcast-1',
      'account-1',
      'lease-token',
    ]);
  });

  it('marks a broadcast sending only for its owning account', async () => {
    await markBroadcastSending('account-1', 'broadcast-1');

    expect(execute.mock.calls[0][0]).toContain(
      'WHERE id = ? AND account_id = ?'
    );
    expect(execute.mock.calls[0][1]).toEqual(['broadcast-1', 'account-1']);
  });

  it('accepts an unchanged sending status when the scoped row still exists', async () => {
    execute
      .mockResolvedValueOnce(ok(0))
      .mockResolvedValueOnce([[{ id: 'broadcast-1' }], []]);

    await expect(
      markBroadcastSending('account-1', 'broadcast-1')
    ).resolves.toBeUndefined();
    expect(execute.mock.calls[1][1]).toEqual(['broadcast-1', 'account-1']);
  });

  it('rejects when the broadcast disappears before the status update', async () => {
    execute.mockResolvedValueOnce(ok(0)).mockResolvedValueOnce([[], []]);

    await expect(
      markBroadcastSending('account-1', 'broadcast-1')
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('planBroadcastResume', () => {
  function databaseFixture(
    rows: Record<string, unknown>[] = [
      recipient('recipient-1', '+14155550123'),
    ],
    broadcasts: Record<string, unknown>[] = broadcastRows
  ) {
    execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id, template_name, template_language')) {
        return [broadcasts, []];
      }
      if (sql.includes('SELECT br.id, br.template_params, c.phone')) {
        return [rows, []];
      }
      if (sql.includes('SELECT phone_number_id, access_token')) {
        return [[{ phone_number_id: 'pn-1', access_token: 'encrypted' }], []];
      }
      if (sql.includes('SUM(status')) {
        return [[{ outstanding: 0, failed: 0, total: 0 }], []];
      }
      return ok();
    });
  }

  it('uses account-scoped joins and freezes string or JSON parameter arrays', async () => {
    databaseFixture([
      recipient('recipient-1', '+14155550123', '["Ada","Tomorrow"]'),
      recipient('recipient-2', '+14155550124', ['Grace']),
    ]);

    const { plan, remaining, unsendable } = await planBroadcastResume(
      'account-1',
      'broadcast-1',
      'pending'
    );

    expect(execute.mock.calls[0][0]).toContain('account_id = ?');
    expect(execute.mock.calls[0][1]).toEqual(['broadcast-1', 'account-1']);
    expect(execute.mock.calls[1][0]).toContain('c.account_id = b.account_id');
    expect(execute.mock.calls[1][1]).toEqual([
      'account-1',
      'broadcast-1',
      'pending',
    ]);
    expect(plan.accountId).toBe('account-1');
    expect(plan.planned.map((item) => item.params)).toEqual([
      ['Ada', 'Tomorrow'],
      ['Grace'],
    ]);
    expect(plan.accessToken).toBe('decrypted:encrypted');
    expect(remaining).toBe(0);
    expect(unsendable).toBe(0);
  });

  it('selects pending, failed, or both but excludes previously accepted messages', async () => {
    for (const [scope, expected] of [
      ['pending', ['pending']],
      ['failed', ['failed']],
      ['all', ['pending', 'failed']],
    ] as const) {
      databaseFixture();
      await planBroadcastResume('account-1', 'broadcast-1', scope);
      const [sql, values] = execute.mock.calls[1];
      expect(sql).toContain('br.status IN');
      expect(sql).toContain(
        "(br.status <> 'failed' OR br.whatsapp_message_id IS NULL)"
      );
      expect(values).toEqual(['account-1', 'broadcast-1', ...expected]);
      vi.clearAllMocks();
      execute.mockResolvedValue(ok());
      resolveTemplateRowMySql.mockResolvedValue({
        row: null,
        malformed: false,
        language: 'en_US',
      });
    }
  });

  it('marks invalid recipients failed without crossing account boundaries', async () => {
    databaseFixture([recipient('bad-recipient', null)]);

    await expect(
      planBroadcastResume('account-1', 'broadcast-1', 'pending')
    ).rejects.toMatchObject({ code: 'nothing_to_resume', status: 400 });

    expect(execute.mock.calls[2][0]).toContain('b.account_id = ?');
    expect(execute.mock.calls[2][0]).toContain("SET br.status = 'failed'");
    expect(execute.mock.calls[2][1]).toEqual([
      'bad-recipient',
      'broadcast-1',
      'account-1',
      'pending',
    ]);
  });

  it('limits each pass and reports the unplanned backlog', async () => {
    databaseFixture(
      Array.from({ length: RESUME_MAX_PER_REQUEST + 13 }, (_, index) =>
        recipient(`r-${index}`, `+1415555${String(index).padStart(4, '0')}`)
      )
    );

    const { plan, remaining } = await planBroadcastResume(
      'account-1',
      'broadcast-1',
      'pending'
    );

    expect(plan.planned).toHaveLength(RESUME_MAX_PER_REQUEST);
    expect(remaining).toBe(13);
  });

  it('returns 404 for a broadcast owned by another account', async () => {
    databaseFixture([], []);

    await expect(
      planBroadcastResume('foreign-account', 'broadcast-1', 'pending')
    ).rejects.toMatchObject({ status: 404 });
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][1]).toEqual([
      'broadcast-1',
      'foreign-account',
    ]);
  });

  it('does not retry a failed row that already has a Meta message ID', async () => {
    databaseFixture([]);

    await expect(
      planBroadcastResume('account-1', 'broadcast-1', 'failed')
    ).rejects.toBeInstanceOf(BroadcastError);
    expect(execute.mock.calls[1][0]).toContain(
      'br.whatsapp_message_id IS NULL'
    );
  });

  it('returns an explicit error if configuration or template resolution fails', async () => {
    execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id, template_name, template_language'))
        return [broadcastRows, []];
      if (sql.includes('SELECT br.id, br.template_params, c.phone')) {
        return [[recipient('r-1', '+14155550123')], []];
      }
      if (sql.includes('SELECT phone_number_id, access_token')) return [[], []];
      return ok();
    });

    await expect(
      planBroadcastResume('account-1', 'broadcast-1', 'pending')
    ).rejects.toMatchObject({ code: 'whatsapp_not_configured', status: 400 });
    expect(resolveTemplateRowMySql).not.toHaveBeenCalled();

    databaseFixture();
    resolveTemplateRowMySql.mockResolvedValueOnce({
      row: null,
      malformed: true,
      language: 'en_US',
    });
    await expect(
      planBroadcastResume('account-1', 'broadcast-1', 'pending')
    ).rejects.toMatchObject({ code: 'template_malformed', status: 500 });
  });
});
