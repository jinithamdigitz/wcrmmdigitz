import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  execute: vi.fn(),
  decrypt: vi.fn(),
  deleteMessageTemplate: vi.fn(),
  editMessageTemplate: vi.fn(),
  validateTemplatePayload: vi.fn(),
  buildMetaTemplatePayload: vi.fn(),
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
  deleteMessageTemplate: mocks.deleteMessageTemplate,
  editMessageTemplate: mocks.editMessageTemplate,
}));

vi.mock('@/lib/whatsapp/template-validators', () => ({
  validateTemplatePayload: mocks.validateTemplatePayload,
}));

vi.mock('@/lib/whatsapp/template-components', () => ({
  buildMetaTemplatePayload: mocks.buildMetaTemplatePayload,
}));

vi.mock('@/lib/whatsapp/template-header-handle', () => ({
  ensureMediaHeaderHandle: mocks.ensureMediaHeaderHandle,
}));

import { DELETE, PATCH } from './route';

const templateId = 'a9a8998c-5bf3-4d89-b96a-c6a7e8c1b3ab';
const templateRow = {
  id: templateId,
  name: 'welcome',
  status: 'APPROVED',
  meta_template_id: 'meta-template-1',
  language: 'en_US',
};
const ownerContext = {
  userId: 'owner-user',
  accountId: 'account-1',
  role: 'owner',
  account: { id: 'account-1', name: 'Acme' },
};
const params = { params: Promise.resolve({ id: templateId }) };

function templateRequest(method: 'PATCH' | 'DELETE', body?: unknown) {
  return new Request(`http://localhost/api/whatsapp/templates/${templateId}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv('WHATSAPP_TEMPLATES_DRY_RUN', 'true');
  mocks.requireRole.mockReset();
  mocks.execute.mockReset();
  mocks.decrypt.mockReset();
  mocks.deleteMessageTemplate.mockReset();
  mocks.editMessageTemplate.mockReset();
  mocks.validateTemplatePayload.mockReset();
  mocks.buildMetaTemplatePayload.mockReset();
  mocks.ensureMediaHeaderHandle.mockReset();
  mocks.requireRole.mockResolvedValue(ownerContext);
  mocks.decrypt.mockReturnValue('decrypted-meta-token');
  mocks.buildMetaTemplatePayload.mockReturnValue({ components: [] });
});

describe('WhatsApp message template lifecycle authorization', () => {
  it.each(['PATCH', 'DELETE'] as const)(
    "rejects a viewer's %s before reading or modifying template data",
    async (method) => {
      mocks.requireRole.mockRejectedValue(
        Object.assign(
          new Error("This action requires the 'admin' role or higher"),
          { status: 403 }
        )
      );

      const response =
        method === 'PATCH'
          ? await PATCH(templateRequest('PATCH', {}), params)
          : await DELETE(templateRequest('DELETE'), params);

      expect(response.status).toBe(403);
      expect(mocks.requireRole).toHaveBeenCalledWith('admin');
      expect(mocks.execute).not.toHaveBeenCalled();
      expect(mocks.editMessageTemplate).not.toHaveBeenCalled();
      expect(mocks.deleteMessageTemplate).not.toHaveBeenCalled();
    }
  );

  it('lets an admin edit an owned template and preserves the Meta edit', async () => {
    vi.stubEnv('WHATSAPP_TEMPLATES_DRY_RUN', 'false');
    const updatedTemplate = {
      ...templateRow,
      status: 'PENDING',
      body_text: 'Hello {{1}}',
    };
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT * FROM message_templates')) {
        return [[updatedTemplate], []];
      }
      if (sql.startsWith('SELECT id, name, status')) return [[templateRow], []];
      if (sql.includes('FROM whatsapp_config')) {
        return [[{ access_token: 'encrypted', waba_id: 'waba-1' }], []];
      }
      return [{ affectedRows: 1 }, []];
    });
    mocks.ensureMediaHeaderHandle.mockResolvedValue(undefined);
    mocks.editMessageTemplate.mockResolvedValue(undefined);
    mocks.validateTemplatePayload.mockReturnValue(undefined);

    const response = await PATCH(
      templateRequest('PATCH', {
        name: 'welcome',
        category: 'Marketing',
        language: 'en_US',
        body_text: 'Hello {{1}}',
      }),
      params
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.editMessageTemplate).toHaveBeenCalledWith({
      metaTemplateId: 'meta-template-1',
      accessToken: 'decrypted-meta-token',
      components: [],
    });
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('WHERE id = ? AND account_id = ?'),
      expect.arrayContaining([templateId, 'account-1'])
    );
    expect(body.template).toEqual(updatedTemplate);
  });

  it("lets an admin delete an owned template using its account's Meta config", async () => {
    vi.stubEnv('WHATSAPP_TEMPLATES_DRY_RUN', 'false');
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT id, name, status')) return [[templateRow], []];
      if (sql.includes('FROM whatsapp_config')) {
        return [[{ access_token: 'encrypted', waba_id: 'waba-1' }], []];
      }
      return [{ affectedRows: 1 }, []];
    });
    mocks.deleteMessageTemplate.mockResolvedValue(undefined);

    const response = await DELETE(templateRequest('DELETE'), params);

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.deleteMessageTemplate).toHaveBeenCalledWith({
      wabaId: 'waba-1',
      accessToken: 'decrypted-meta-token',
      name: 'welcome',
      metaTemplateId: 'meta-template-1',
    });
    expect(mocks.execute).toHaveBeenCalledWith(
      'DELETE FROM message_templates WHERE id = ? AND account_id = ?',
      [templateId, 'account-1']
    );
  });

  it('does not expose or operate on a template owned by another account', async () => {
    mocks.execute.mockResolvedValue([[], []]);

    const response = await DELETE(templateRequest('DELETE'), params);

    expect(response.status).toBe(404);
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('WHERE id = ? AND account_id = ?'),
      [templateId, 'account-1']
    );
    expect(mocks.deleteMessageTemplate).not.toHaveBeenCalled();
  });
});
