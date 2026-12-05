import { createHmac, timingSafeEqual } from 'node:crypto';
import path from 'node:path';

const PRIVATE_MEDIA_ROOT = path.resolve(
  process.cwd(),
  'private-uploads',
  'template-media'
);

function normalizeTemplateMediaPath(value: string): string {
  const normalized = value.replace(/\\/g, '/');
  const segments = normalized.split('/');
  if (
    !normalized.startsWith('account-') ||
    segments.length !== 3 ||
    !/^account-[a-zA-Z0-9-]+$/.test(segments[0]) ||
    segments[1] !== 'template-headers' ||
    !/^[a-zA-Z0-9_-]+\.(jpg|png|mp4|3gp|pdf|doc|docx|ppt|pptx|xls|xlsx|txt)$/i.test(
      segments[2]
    )
  ) {
    throw new Error('Invalid template media path.');
  }
  return normalized;
}

function getSigningKey(): Buffer {
  const value = process.env.ENCRYPTION_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error('ENCRYPTION_KEY must be a 32-byte hexadecimal value.');
  }
  return Buffer.from(value, 'hex');
}

function signPath(objectPath: string): string {
  return createHmac('sha256', getSigningKey())
    .update(`wcrm-template-media-v1\n${objectPath}`)
    .digest('hex');
}

export function getTemplateMediaFilePath(objectPath: string): string {
  const safePath = normalizeTemplateMediaPath(objectPath);
  const target = path.resolve(PRIVATE_MEDIA_ROOT, ...safePath.split('/'));
  if (!target.startsWith(`${PRIVATE_MEDIA_ROOT}${path.sep}`)) {
    throw new Error('Invalid template media path.');
  }
  return target;
}

export function createTemplateMediaPublicUrl(objectPath: string): string {
  const safePath = normalizeTemplateMediaPath(objectPath);
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configuredOrigin) {
    throw new Error(
      'NEXT_PUBLIC_SITE_URL must be set to an HTTPS origin to upload template media.'
    );
  }

  let origin: URL;
  try {
    origin = new URL(configuredOrigin);
  } catch {
    throw new Error('NEXT_PUBLIC_SITE_URL must be a valid HTTPS URL.');
  }
  if (
    origin.protocol !== 'https:' ||
    !origin.hostname ||
    origin.username ||
    origin.password
  ) {
    throw new Error('NEXT_PUBLIC_SITE_URL must be a valid HTTPS URL.');
  }

  const publicUrl = new URL('/api/whatsapp/templates/media', origin.origin);
  publicUrl.searchParams.set('path', safePath);
  publicUrl.searchParams.set('signature', signPath(safePath));
  return publicUrl.toString();
}

export function verifyTemplateMediaSignature(
  objectPath: string,
  signature: string
): boolean {
  let expected: string;
  try {
    expected = signPath(normalizeTemplateMediaPath(objectPath));
  } catch {
    return false;
  }
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;

  const expectedBytes = Buffer.from(expected, 'hex');
  const signatureBytes = Buffer.from(signature, 'hex');
  return (
    expectedBytes.length === signatureBytes.length &&
    timingSafeEqual(expectedBytes, signatureBytes)
  );
}
