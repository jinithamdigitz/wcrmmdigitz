import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  decrypt: vi.fn(),
  submitMessageTemplate: vi.fn(),
  ensureMediaHeaderHandle: vi.fn(),
}));

vi.mock('@/lib/auth/mysql-account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? 'Internal server error' },
      { status: error.status ?? 500 }
    ),
}));

vi.mock('@/lib/db/mysql', () => ({
  default: { execute: mocks.execute },
}));

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: mocks.decrypt,
}));

vi.mock('@/lib/whatsapp/meta-api', () => ({
  submitMessageTemplate: mocks.submitMessageTemplate,
}));

vi.mock('@/lib/whatsapp/template-header-handle', () => ({
  ensureMediaHeaderHandle: mocks.ensureMediaHeaderHandle,
}));

import { POST } from './route';

const adminContext = {
  userId: 'admin-user',
  accountId: 'account-1',
  role: 'admin',
  account: { id: 'account-1', name: 'Acme' },
};

const signedImageUrl =
  'https://crm.example.test/api/whatsapp/templates/media?path=account-1%2Ftemplate-headers%2Fsample.jpg&signature=abc';

function request(payload: unknown) {
  return new Request('https://crm.example.test/api/whatsapp/templates/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

function template(overrides: Record<string, unknown> = {}) {
  return {
    name: 'sample_template',
    category: 'Marketing',
    language: 'en_US',
    body_text: 'Hello there',
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubEnv('WHATSAPP_TEMPLATES_DRY_RUN', 'false');
  mocks.requireRole.mockReset().mockResolvedValue(adminContext);
  mocks.execute.mockReset().mockImplementation(async (sql: string) => {
    if (sql.includes('FROM whatsapp_config')) {
      return [[{ waba_id: 'waba-1', access_token: 'encrypted-token' }], []];
    }
    if (sql.startsWith('SELECT * FROM message_templates')) {
      return [[{ id: 'template-1', name: 'sample_template' }], []];
    }
    return [{ affectedRows: 1 }, []];
  });
  mocks.decrypt.mockReset().mockReturnValue('decrypted-token');
  mocks.submitMessageTemplate
    .mockReset()
    .mockResolvedValue({ id: 'meta-template-1', status: 'PENDING' });
  mocks.ensureMediaHeaderHandle
    .mockReset()
    .mockImplementation(async (payload: { header_handle?: string }) => {
      payload.header_handle = '4::sample-handle';
    });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/whatsapp/templates/submit', () => {
  it('submits an image template using a public HTTPS sample and Meta upload handle', async () => {
    const response = await POST(
      request(
        template({
          header_type: 'image',
          header_media_url: signedImageUrl,
        })
      )
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.ensureMediaHeaderHandle).toHaveBeenCalledWith(
      expect.objectContaining({
        header_type: 'image',
        header_media_url: signedImageUrl,
      }),
      'decrypted-token'
    );
    expect(mocks.submitMessageTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          components: expect.arrayContaining([
            expect.objectContaining({
              type: 'HEADER',
              example: { header_handle: ['4::sample-handle'] },
            }),
          ]),
        }),
      })
    );
    expect(body.success).toBe(true);
  });

  it.each([
    '/api/storage/file?bucket=chat-media&path=sample.jpg',
    'http://crm.example.test/sample.jpg',
    'not a URL',
  ])('rejects invalid media URL %s before Meta submission', async (url) => {
    const response = await POST(
      request(
        template({
          header_type: 'image',
          header_media_url: url,
        })
      )
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toMatch(/valid URL|public HTTPS URL/);
    expect(mocks.ensureMediaHeaderHandle).not.toHaveBeenCalled();
    expect(mocks.submitMessageTemplate).not.toHaveBeenCalled();
  });

  it('submits text-only templates without media upload or header components', async () => {
    const response = await POST(request(template()));

    expect(response.status).toBe(200);
    expect(mocks.submitMessageTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          components: [expect.objectContaining({ type: 'BODY' })],
        }),
      })
    );
  });
});
