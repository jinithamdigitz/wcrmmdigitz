import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? 'Internal server error' },
      { status: error.status ?? 500 }
    ),
}));

vi.mock('node:fs/promises', () => ({
  mkdir: mocks.mkdir,
  writeFile: mocks.writeFile,
}));

import { POST } from './route';

const accountId = '11111111-2222-3333-4444-555555555555';

function uploadRequest(file: File) {
  const form = new FormData();
  form.append('file', file);
  return new Request(
    'https://crm.example.test/api/whatsapp/templates/media/upload',
    { method: 'POST', body: form }
  );
}

beforeEach(() => {
  vi.stubEnv('ENCRYPTION_KEY', '1'.repeat(64));
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example.test');
  mocks.requireRole.mockReset().mockResolvedValue({
    accountId,
    userId: 'admin-user',
    role: 'admin',
  });
  mocks.mkdir.mockReset().mockResolvedValue(undefined);
  mocks.writeFile.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/whatsapp/templates/media/upload', () => {
  it('stores the sample privately and returns a signed HTTPS URL for that account', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'sample.jpg', {
      type: 'image/jpeg',
    });
    const response = await POST(uploadRequest(file));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(body.path).toMatch(
      new RegExp(`^account-${accountId}/template-headers/`)
    );
    expect(body.publicUrl).toMatch(
      /^https:\/\/crm\.example\.test\/api\/whatsapp\/templates\/media\?/
    );
    const target = mocks.writeFile.mock.calls[0][0] as string;
    expect(target.replace(/\\/g, '/')).toContain(
      '/private-uploads/template-media/'
    );
    expect(target.replace(/\\/g, '/')).not.toContain('/public/');
  });

  it('rejects unsupported media without writing a file', async () => {
    const file = new File(['not an image'], 'sample.txt', {
      type: 'application/octet-stream',
    });
    const response = await POST(uploadRequest(file));

    expect(response.status).toBe(415);
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });
});
