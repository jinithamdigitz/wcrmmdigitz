import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTemplateMediaPublicUrl,
  getTemplateMediaFilePath,
  verifyTemplateMediaSignature,
} from './template-media';

const objectPath =
  'account-11111111-2222-3333-4444-555555555555/template-headers/sample.jpg';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('template media URLs', () => {
  it('creates an HTTPS capability URL for only the selected account media object', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example.test');
    const url = new URL(createTemplateMediaPublicUrl(objectPath));

    expect(url.origin).toBe('https://crm.example.test');
    expect(url.pathname).toBe('/api/whatsapp/templates/media');
    expect(url.searchParams.get('path')).toBe(objectPath);
    expect(
      verifyTemplateMediaSignature(
        objectPath,
        url.searchParams.get('signature') ?? ''
      )
    ).toBe(true);
    expect(
      verifyTemplateMediaSignature(
        objectPath.replace('account-111', 'account-222'),
        url.searchParams.get('signature') ?? ''
      )
    ).toBe(false);
  });

  it('rejects non-HTTPS public origins', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://crm.example.test');
    expect(() => createTemplateMediaPublicUrl(objectPath)).toThrow(/HTTPS URL/);
  });

  it('rejects paths outside the account-scoped template media folder', () => {
    expect(() =>
      createTemplateMediaPublicUrl('account-other/private/sample.jpg')
    ).toThrow(/Invalid template media path/);
    expect(verifyTemplateMediaSignature('../private.jpg', 'a'.repeat(64))).toBe(
      false
    );
  });

  it('stores template samples outside Next.js public assets', () => {
    const filePath = getTemplateMediaFilePath(objectPath);

    expect(filePath.replace(/\\/g, '/')).toContain(
      '/private-uploads/template-media/'
    );
    expect(filePath.replace(/\\/g, '/')).not.toContain('/public/');
  });
});
