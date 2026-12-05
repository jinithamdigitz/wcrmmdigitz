import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readFile: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  readFile: mocks.readFile,
}));

import { GET } from './route';
import { createTemplateMediaPublicUrl } from '@/lib/storage/template-media';

const objectPath =
  'account-11111111-2222-3333-4444-555555555555/template-headers/sample.jpg';

beforeEach(() => {
  vi.stubEnv('ENCRYPTION_KEY', '1'.repeat(64));
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example.test');
  mocks.readFile.mockReset().mockResolvedValue(Buffer.from('sample-image'));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/whatsapp/templates/media', () => {
  it('serves the signed object with its image content type', async () => {
    const url = createTemplateMediaPublicUrl(objectPath);
    const response = await GET(new Request(url));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.text()).toBe('sample-image');
    expect(mocks.readFile).toHaveBeenCalledOnce();
  });

  it('rejects invalid signatures without reading storage', async () => {
    const url = new URL(createTemplateMediaPublicUrl(objectPath));
    url.searchParams.set('signature', '0'.repeat(64));
    const response = await GET(new Request(url));

    expect(response.status).toBe(404);
    expect(mocks.readFile).not.toHaveBeenCalled();
  });
});
