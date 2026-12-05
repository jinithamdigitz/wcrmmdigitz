import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  decrypt: vi.fn(),
  verifyPhoneNumber: vi.fn(),
  getSubscribedApps: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? 'Internal server error' },
      { status: error.status ?? 500 }
    ),
}));
vi.mock('@/lib/db/mysql', () => ({ default: { execute: mocks.execute } }));
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: mocks.decrypt }));
vi.mock('@/lib/whatsapp/meta-api', () => ({
  verifyPhoneNumber: mocks.verifyPhoneNumber,
  getSubscribedApps: mocks.getSubscribedApps,
}));

import { GET } from './route';

const viewer = {
  userId: 'user-1',
  accountId: 'account-1',
  role: 'viewer',
  account: { id: 'account-1', name: 'Acme' },
};

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.decrypt.mockReset();
  mocks.verifyPhoneNumber.mockReset();
  mocks.getSubscribedApps.mockReset();
});

describe('GET /api/whatsapp/config/verify-registration', () => {
  it('loads account-scoped registration data and performs Meta checks', async () => {
    mocks.requireRole.mockResolvedValue(viewer);
    mocks.execute.mockResolvedValue([
      [
        {
          access_token: 'encrypted-token',
          phone_number_id: 'phone-1',
          waba_id: 'waba-1',
          registered_at: new Date(),
          last_registration_error: null,
          subscribed_apps_at: new Date(),
        },
      ],
    ]);
    mocks.decrypt.mockReturnValue('token');
    mocks.verifyPhoneNumber.mockResolvedValue(undefined);
    mocks.getSubscribedApps.mockResolvedValue([{ id: 'app-1' }]);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.live).toBe(true);
    expect(mocks.requireRole).toHaveBeenCalledWith('viewer');
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('FROM whatsapp_config WHERE account_id = ?'),
      ['account-1']
    );
    expect(mocks.verifyPhoneNumber).toHaveBeenCalledWith({
      phoneNumberId: 'phone-1',
      accessToken: 'token',
    });
  });

  it('returns 403 for an account-less profile and does not query Meta', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(new Error('Profile is not linked to an account'), {
        name: 'ForbiddenError',
        status: 403,
      })
    );

    const response = await GET();

    expect(response.status).toBe(403);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.verifyPhoneNumber).not.toHaveBeenCalled();
  });
});
