import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('@/lib/db/mysql', () => ({ default: { execute: mocks.execute } }));

import { resolveTemplateRowMySql } from './template-body-mysql';

beforeEach(() => mocks.execute.mockReset());

describe('resolveTemplateRowMySql', () => {
  it('loads only the requested account and resolves base-language fallback', async () => {
    mocks.execute.mockResolvedValue([
      [
        {
          id: 'template-1',
          account_id: 'account-1',
          user_id: 'user-1',
          name: 'welcome',
          language: 'en',
          body_text: 'Hello {{1}}',
        },
      ],
    ]);

    const result = await resolveTemplateRowMySql(
      'account-1',
      'welcome',
      'en_US'
    );

    expect(mocks.execute).toHaveBeenCalledWith(
      'SELECT * FROM message_templates WHERE account_id = ? AND name = ?',
      ['account-1', 'welcome']
    );
    expect(result).toMatchObject({
      row: { id: 'template-1' },
      malformed: false,
      language: 'en_US',
    });
  });

  it('surfaces malformed local template rows instead of accepting them', async () => {
    mocks.execute.mockResolvedValue([
      [
        {
          id: 'bad-template',
          name: 'welcome',
          language: 'en_US',
          body_text: null,
        },
      ],
    ]);

    const result = await resolveTemplateRowMySql('account-1', 'welcome');

    expect(result.malformed).toBe(true);
    expect(result.row).toBeNull();
  });
});
