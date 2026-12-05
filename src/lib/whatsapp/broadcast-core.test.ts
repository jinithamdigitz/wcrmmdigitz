import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  execute,
  getConnection,
  sendTemplateMessage,
  findOrCreateContactMySql,
} = vi.hoisted(() => ({
  execute: vi.fn(),
  getConnection: vi.fn(),
  sendTemplateMessage: vi.fn(),
  findOrCreateContactMySql: vi.fn(),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute, getConnection },
}));
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: () => 'plain-access-token',
}));
vi.mock('@/lib/whatsapp/template-body-mysql', () => ({
  resolveTemplateRowMySql: vi.fn(async () => ({
    row: null,
    malformed: false,
    language: 'en_US',
  })),
}));
vi.mock('@/lib/whatsapp/mysql-contact', () => ({
  findOrCreateContactMySql,
}));
vi.mock('@/lib/whatsapp/meta-api', () => ({
  MetaApiError: class MetaApiError extends Error {
    httpStatus: number;
    constructor(message: string, fields: { httpStatus: number }) {
      super(message);
      this.httpStatus = fields.httpStatus;
    }
  },
  sendTemplateMessage,
}));

import {
  BroadcastError,
  createBroadcast,
  deliverBroadcast,
  finalizeBroadcastStatus,
} from './broadcast-core';
import { MetaApiError } from '@/lib/whatsapp/meta-api';

const result = (affectedRows = 1) => [{ affectedRows }, []];

function transaction() {
  const connection = {
    beginTransaction: vi.fn(async () => undefined),
    execute: vi.fn(async () => result()),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(),
  };
  getConnection.mockResolvedValue(connection);
  return connection;
}

function plan(overrides: Record<string, unknown> = {}) {
  return {
    accountId: 'account-1',
    broadcastId: 'broadcast-1',
    templateName: 'promo',
    templateLanguage: 'en_US',
    phoneNumberId: 'phone-number-1',
    accessToken: 'access-token',
    templateRow: null,
    planned: [
      { recipientRowId: 'recipient-1', phone: '14155550123', params: [] },
    ],
    rejected: 0,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  execute.mockResolvedValue(result());
  findOrCreateContactMySql.mockResolvedValue({
    id: 'contact-1',
    created: false,
  });
  sendTemplateMessage.mockResolvedValue({ messageId: 'wamid.1' });
});

describe('createBroadcast', () => {
  it('validates required input before database access', async () => {
    await expect(
      createBroadcast('account-1', 'user-1', {
        templateName: '',
        recipients: [{ to: '+14155550123' }],
      })
    ).rejects.toMatchObject({ code: 'bad_request', status: 400 });
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects empty and oversized recipient sets', async () => {
    await expect(
      createBroadcast('account-1', 'user-1', {
        templateName: 'promo',
        recipients: [],
      })
    ).rejects.toBeInstanceOf(BroadcastError);
    await expect(
      createBroadcast('account-1', 'user-1', {
        templateName: 'promo',
        recipients: Array.from({ length: 1001 }, () => ({
          to: '+14155550123',
        })),
      })
    ).rejects.toMatchObject({ status: 400 });
  });

  it('persists parent and recipients in one account-scoped transaction', async () => {
    const connection = transaction();
    execute.mockResolvedValueOnce([
      [{ phone_number_id: 'pn-1', access_token: 'encrypted' }],
      [],
    ]);
    findOrCreateContactMySql
      .mockResolvedValueOnce({ id: 'contact-1', created: false })
      .mockResolvedValueOnce({ id: 'contact-2', created: false });

    const created = await createBroadcast('account-1', 'user-1', {
      templateName: 'promo',
      recipients: [
        { to: '+14155550123', params: ['Ada'] },
        { to: '+14155550124', params: ['Grace'] },
      ],
    });

    expect(connection.beginTransaction).toHaveBeenCalledOnce();
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(connection.execute).toHaveBeenCalledTimes(3);
    const connectionCalls = connection.execute.mock.calls as unknown as [
      string,
      unknown[],
    ][];
    expect(connectionCalls[0][0]).toContain('account_id');
    expect(connectionCalls[0][1]).toContain('account-1');
    expect(connectionCalls[1][0]).toContain('broadcast_recipients');
    expect(created.accountId).toBe('account-1');
    expect(created.planned).toHaveLength(2);
  });

  it('rolls back persistence failures and returns an explicit failure', async () => {
    const connection = transaction();
    connection.execute.mockRejectedValueOnce(
      new Error('recipient insert failed')
    );
    execute.mockResolvedValueOnce([
      [{ phone_number_id: 'pn-1', access_token: 'encrypted' }],
      [],
    ]);

    await expect(
      createBroadcast('account-1', 'user-1', {
        templateName: 'promo',
        recipients: [{ to: '+14155550123' }],
      })
    ).rejects.toMatchObject({ code: 'internal', status: 500 });
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });
});

describe('deliverBroadcast claims and retry safety', () => {
  it('does not send when the recipient claim is absent or belongs to another account', async () => {
    execute.mockImplementation(async (sql: string) =>
      sql.includes("SET br.status = 'sending'")
        ? result(0)
        : [[{ outstanding: 1, failed: 0, total: 1 }], []]
    );

    await deliverBroadcast(plan() as never);

    expect(execute.mock.calls[0][0]).toContain('b.account_id = ?');
    expect(execute.mock.calls[0][1]).toContain('account-1');
    expect(execute.mock.calls[0][0]).toContain(
      'br.whatsapp_message_id IS NULL'
    );
    expect(sendTemplateMessage).not.toHaveBeenCalled();
  });

  it('only one concurrent worker sends a claimed recipient', async () => {
    let available = true;
    execute.mockImplementation(async (sql: string) => {
      if (sql.includes("SET br.status = 'sending'")) {
        if (!available) return result(0);
        available = false;
        return result(1);
      }
      if (sql.includes('SUM(status')) {
        return [[{ outstanding: 0, failed: 0, total: 1 }], []];
      }
      return result();
    });

    await Promise.all([
      deliverBroadcast(plan() as never),
      deliverBroadcast(plan() as never),
    ]);

    expect(sendTemplateMessage).toHaveBeenCalledOnce();
  });

  it('keeps uncertain network failures in sending so a retry cannot duplicate', async () => {
    let claimAvailable = true;
    execute.mockImplementation(async (sql: string) => {
      if (sql.includes("SET br.status = 'sending'")) {
        if (!claimAvailable) return result(0);
        claimAvailable = false;
        return result(1);
      }
      if (sql.includes('SUM(status')) {
        return [[{ outstanding: 1, failed: 0, total: 1 }], []];
      }
      return result();
    });
    sendTemplateMessage.mockRejectedValueOnce(
      new TypeError('connection reset')
    );

    await deliverBroadcast(plan() as never);
    await deliverBroadcast(plan() as never);

    expect(sendTemplateMessage).toHaveBeenCalledOnce();
    expect(
      execute.mock.calls.filter(([sql]) =>
        String(sql).includes("SET br.status = 'failed'")
      )
    ).toHaveLength(0);
  });

  it.each([408, 503])(
    'treats Meta %s responses as indeterminate rather than retryable failures',
    async (status) => {
      execute.mockImplementation(async (sql: string) => {
        if (sql.includes('SUM(status')) {
          return [[{ outstanding: 1, failed: 0, total: 1 }], []];
        }
        return result(1);
      });
      sendTemplateMessage.mockRejectedValueOnce(
        new MetaApiError('Meta request uncertain', { httpStatus: status })
      );

      await deliverBroadcast(plan() as never);

      expect(sendTemplateMessage).toHaveBeenCalledOnce();
      expect(
        execute.mock.calls.some(([sql]) =>
          String(sql).includes("SET br.status = 'failed'")
        )
      ).toBe(false);
    }
  );

  it('does not complete a delivery if the recipient claim was lost before Meta success', async () => {
    execute.mockImplementation(async (sql: string) => {
      if (sql.includes("SET br.status = 'sending'")) return result(1);
      if (sql.includes("SET br.status = 'sent'")) return result(0);
      return result();
    });

    await expect(deliverBroadcast(plan() as never)).rejects.toThrow(
      'lost its delivery claim'
    );
    expect(sendTemplateMessage).toHaveBeenCalledOnce();
  });

  it('marks definitive Meta rejection failed and permits a later retry', async () => {
    execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SUM(status')) {
        return [[{ outstanding: 0, failed: 0, total: 1 }], []];
      }
      return result(1);
    });
    sendTemplateMessage
      .mockRejectedValueOnce(
        new MetaApiError('invalid recipient', { httpStatus: 400 })
      )
      .mockResolvedValueOnce({ messageId: 'wamid.retry' });

    await deliverBroadcast(plan() as never);
    await deliverBroadcast(plan() as never);

    expect(sendTemplateMessage).toHaveBeenCalledTimes(2);
    expect(
      execute.mock.calls.some(([sql]) =>
        String(sql).includes("SET br.status = 'failed'")
      )
    ).toBe(true);
    expect(
      execute.mock.calls.some(([sql]) =>
        String(sql).includes("SET br.status = 'sent'")
      )
    ).toBe(true);
  });

  it('does not retry a failed recipient that already has a Meta message id', async () => {
    execute.mockImplementation(async (sql: string) =>
      sql.includes("SET br.status = 'sending'")
        ? result(0)
        : [[{ outstanding: 1, failed: 0, total: 1 }], []]
    );

    await deliverBroadcast(plan() as never);

    expect(sendTemplateMessage).not.toHaveBeenCalled();
    expect(execute.mock.calls[0][0]).toContain(
      'br.whatsapp_message_id IS NULL'
    );
  });

  it('surfaces persistence failure after Meta acceptance without marking the attempt retryable', async () => {
    execute
      .mockResolvedValueOnce(result(1))
      .mockRejectedValueOnce(new Error('write failed after Meta acceptance'));

    await expect(deliverBroadcast(plan() as never)).rejects.toThrow(
      'write failed after Meta acceptance'
    );
    expect(sendTemplateMessage).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0]).toContain("SET br.status = 'sending'");
  });

  it('keeps terminal status account-scoped and waits on unresolved attempts', async () => {
    execute.mockResolvedValueOnce([
      [{ outstanding: 1, failed: 0, total: 1 }],
      [],
    ]);
    await finalizeBroadcastStatus('account-1', 'broadcast-1');
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0]).toContain('b.account_id = ?');
    expect(execute.mock.calls[0][1]).toEqual(['broadcast-1', 'account-1']);
  });

  it('finalizes a fully failed broadcast only within its account', async () => {
    execute
      .mockResolvedValueOnce([[{ outstanding: 0, failed: 2, total: 2 }], []])
      .mockResolvedValueOnce(result());

    await finalizeBroadcastStatus('account-1', 'broadcast-1');

    expect(execute.mock.calls[1][0]).toContain(
      'WHERE id = ? AND account_id = ?'
    );
    expect(execute.mock.calls[1][1]).toEqual([
      'failed',
      'broadcast-1',
      'account-1',
    ]);
  });
});
