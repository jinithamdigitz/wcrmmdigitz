import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  resumePendingExecution: vi.fn(),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute: mocks.execute },
}));

vi.mock('@/lib/automations/engine', () => ({
  resumePendingExecution: mocks.resumePendingExecution,
}));

import { GET } from './route';

function cronRequest(secret?: string) {
  return new Request('http://localhost/api/automations/cron', {
    method: 'GET',
    headers: secret ? { 'x-cron-secret': secret } : undefined,
  });
}

beforeEach(() => {
  mocks.execute.mockReset();
  mocks.resumePendingExecution.mockReset();
});

describe('/api/automations/cron', () => {
  it('returns 503 when the cron secret is not configured', async () => {
    delete process.env.AUTOMATION_CRON_SECRET;
    const response = await GET(cronRequest('anything'));
    expect(response.status).toBe(503);
  });

  it('rejects an unauthorized caller', async () => {
    process.env.AUTOMATION_CRON_SECRET = 'correct-secret';
    const response = await GET(cronRequest('wrong-secret'));
    expect(response.status).toBe(401);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('claims a due row once so repeated ticks do not execute it twice', async () => {
    process.env.AUTOMATION_CRON_SECRET = 'correct-secret';
    const dueRow = {
      id: 'pending-1', automation_id: 'automation-1', account_id: 'account-1',
      user_id: 'user-1', contact_id: 'contact-1', log_id: null,
      parent_step_id: null, branch: null, next_step_position: 2, context: {},
    };
    mocks.execute
      .mockResolvedValueOnce([[dueRow], []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []])
      .mockResolvedValueOnce([[dueRow], []])
      .mockResolvedValueOnce([{ affectedRows: 0 }, []]);

    const first = await GET(cronRequest('correct-secret'));
    const second = await GET(cronRequest('correct-secret'));

    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ processed: 1 });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ processed: 0 });
    expect(mocks.resumePendingExecution).toHaveBeenCalledTimes(1);
  });
});
