import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  headerGet: vi.fn(),
  execute: vi.fn(),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: mocks.cookieGet,
    set: mocks.cookieSet,
  }),
  headers: async () => ({ get: mocks.headerGet }),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute: mocks.execute },
}));

import { getCurrentSession, destroySession } from './mysql-session';

beforeEach(() => {
  mocks.cookieGet.mockReset();
  mocks.cookieSet.mockReset();
  mocks.headerGet.mockReset().mockReturnValue(null);
  mocks.execute.mockReset();
});

describe('MySQL session validation', () => {
  it('rejects a missing cookie', async () => {
    mocks.cookieGet.mockReturnValue(undefined);
    await expect(getCurrentSession()).resolves.toBeNull();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('rejects an expired or revoked session', async () => {
    mocks.cookieGet.mockReturnValue({ value: 'revoked-or-expired-token' });
    mocks.execute.mockResolvedValue([[], []]);
    await expect(getCurrentSession()).resolves.toBeNull();
  });

  it('validates a live session and records last-used time', async () => {
    mocks.cookieGet.mockReturnValue({ value: 'valid-token' });
    mocks.execute
      .mockResolvedValueOnce([
        [
          {
            session_id: 'session-1',
            user_id: 'user-1',
            email: 'owner@example.test',
          },
        ],
        [],
      ])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]);

    await expect(getCurrentSession()).resolves.toEqual({
      user: { id: 'user-1', email: 'owner@example.test' },
      sessionId: 'session-1',
    });
    expect(mocks.execute).toHaveBeenLastCalledWith(
      'UPDATE auth_sessions SET last_used_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
      ['session-1']
    );
  });

  it('returns not found for a restricted API menu', async () => {
    mocks.cookieGet.mockReturnValue({ value: 'valid-token' });
    mocks.headerGet.mockReturnValue('/contacts');
    mocks.execute
      .mockResolvedValueOnce([
        [
          {
            session_id: 'session-1',
            user_id: 'user-1',
            email: 'agent@example.test',
          },
        ],
        [],
      ])
      .mockResolvedValueOnce([
        [
          {
            account_id: 'account-1',
            account_role: 'agent',
          },
        ],
        [],
      ])
      .mockResolvedValueOnce([
        [
          {
            role: 'agent',
            menu_key: '/contacts',
            is_visible: 0,
          },
        ],
        [],
      ]);

    await expect(getCurrentSession()).rejects.toMatchObject({
      name: 'MenuVisibilityNotFoundError',
      status: 404,
    });
    expect(mocks.execute).toHaveBeenCalledTimes(3);
  });

  it('deletes the cookie token on logout', async () => {
    mocks.cookieGet.mockReturnValue({ value: 'logout-token' });
    mocks.execute.mockResolvedValue([{ affectedRows: 1 }, []]);

    await destroySession();
    expect(mocks.execute).toHaveBeenCalledWith(
      'DELETE FROM auth_sessions WHERE token_hash = ?',
      [expect.any(String)]
    );
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      'wcrm_session',
      '',
      expect.objectContaining({ path: '/' })
    );
  });
});
