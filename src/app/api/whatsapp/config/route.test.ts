import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  verifyPhoneNumber: vi.fn(),
  listWabaPhoneNumbers: vi.fn(),
  registerPhoneNumber: vi.fn(),
  subscribeWabaToApp: vi.fn(),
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

vi.mock('@/lib/auth/mysql-session', () => ({
  getCurrentSession: vi.fn(),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute: mocks.execute },
}));

vi.mock('@/lib/whatsapp/meta-api', () => ({
  getSubscribedApps: mocks.getSubscribedApps,
  listWabaPhoneNumbers: mocks.listWabaPhoneNumbers,
  registerPhoneNumber: mocks.registerPhoneNumber,
  subscribeWabaToApp: mocks.subscribeWabaToApp,
  verifyPhoneNumber: mocks.verifyPhoneNumber,
}));

import { DELETE, POST } from './route';

const adminContext = {
  userId: 'admin-user',
  accountId: 'account-1',
  role: 'admin',
  account: { id: 'account-1', name: 'Acme' },
};

function postRequest() {
  return new Request('http://localhost/api/whatsapp/config', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.verifyPhoneNumber.mockReset();
  mocks.listWabaPhoneNumbers.mockReset();
  mocks.registerPhoneNumber.mockReset();
  mocks.subscribeWabaToApp.mockReset();
  mocks.getSubscribedApps.mockReset();
});

describe('/api/whatsapp/config account-wide writes', () => {
  it('requires admin or owner before saving configuration', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(
        new Error("This action requires the 'admin' role or higher"),
        {
          status: 403,
        }
      )
    );

    const response = await POST(postRequest());

    expect(response.status).toBe(403);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.verifyPhoneNumber).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('requires admin or owner before deleting account configuration', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(
        new Error("This action requires the 'admin' role or higher"),
        {
          status: 403,
        }
      )
    );

    const response = await DELETE();

    expect(response.status).toBe(403);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('allows an admin to delete only their account configuration', async () => {
    mocks.requireRole.mockResolvedValue(adminContext);
    mocks.execute.mockResolvedValue([{ affectedRows: 1 }]);

    const response = await DELETE();

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.execute).toHaveBeenCalledWith(
      'DELETE FROM whatsapp_config WHERE account_id = ?',
      ['account-1']
    );
  });
});
