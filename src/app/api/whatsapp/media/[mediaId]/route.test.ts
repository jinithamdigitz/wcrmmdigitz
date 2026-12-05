import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  decrypt: vi.fn(),
  getMediaUrl: vi.fn(),
  downloadMedia: vi.fn(),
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
  getMediaUrl: mocks.getMediaUrl,
  downloadMedia: mocks.downloadMedia,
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
  mocks.getMediaUrl.mockReset();
  mocks.downloadMedia.mockReset();
});

describe('GET /api/whatsapp/media/[mediaId]', () => {
  it('uses viewer MySQL session and only that account WhatsApp token', async () => {
    mocks.requireRole.mockResolvedValue(viewer);
    mocks.execute.mockResolvedValue([[{ access_token: 'encrypted-token' }]]);
    mocks.decrypt.mockReturnValue('token');
    mocks.getMediaUrl.mockResolvedValue({
      url: 'https://media.example/file',
      mimeType: 'image/jpeg',
    });
    mocks.downloadMedia.mockResolvedValue({
      buffer: new Uint8Array([1, 2]),
      contentType: 'image/jpeg',
    });

    const response = await GET(
      new Request('http://localhost/api/whatsapp/media/meta-id'),
      { params: Promise.resolve({ mediaId: 'meta-id' }) }
    );

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('viewer');
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('WHERE account_id = ?'),
      ['account-1']
    );
    expect(mocks.getMediaUrl).toHaveBeenCalledWith({
      mediaId: 'meta-id',
      accessToken: 'token',
    });
  });

  it('rejects unauthenticated requests before loading configuration', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(new Error('Unauthorized'), {
        name: 'UnauthorizedError',
        status: 401,
      })
    );

    const response = await GET(
      new Request('http://localhost/api/whatsapp/media/meta-id'),
      { params: Promise.resolve({ mediaId: 'meta-id' }) }
    );

    expect(response.status).toBe(401);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.getMediaUrl).not.toHaveBeenCalled();
  });
});
