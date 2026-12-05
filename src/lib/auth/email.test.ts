import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createTransport, sendMail } = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('nodemailer', () => ({
  default: { createTransport },
}));

import {
  assertAuthEmailConfigured,
  EmailConfigurationError,
  escapeEmailHtml,
  getAuthActionUrl,
  sendAuthEmail,
} from './email';

beforeEach(() => {
  vi.stubEnv('SMTP_HOST', 'smtp.example.test');
  vi.stubEnv('SMTP_PORT', '587');
  vi.stubEnv('SMTP_FROM', 'WCRM <no-reply@example.test>');
  vi.stubEnv('SMTP_USER', 'test-user');
  vi.stubEnv('SMTP_PASSWORD', 'test-password');
  vi.stubEnv('SMTP_SECURE', '');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example.test');
  createTransport.mockReset();
  sendMail.mockReset().mockResolvedValue({});
  createTransport.mockReturnValue({ sendMail });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('auth email delivery', () => {
  it('requires SMTP settings and paired credentials', () => {
    vi.stubEnv('SMTP_PASSWORD', '');
    expect(() => assertAuthEmailConfigured()).toThrow(EmailConfigurationError);
  });

  it('builds links from the configured origin and encodes the token', () => {
    expect(getAuthActionUrl('/reset-password', 'a&b')).toBe(
      'https://crm.example.test/reset-password?token=a%26b'
    );
  });

  it('rejects unsupported public URL schemes', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'javascript:alert(1)');
    expect(() => getAuthActionUrl('/reset-password', 'token')).toThrow(
      EmailConfigurationError
    );
  });

  it('sends mail through the configured SMTP transport', async () => {
    await sendAuthEmail({
      to: 'user@example.test',
      subject: 'Reset your password',
      text: 'Reset link',
      html: '<p>Reset link</p>',
    });

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.test',
        port: 587,
        secure: false,
        auth: { user: 'test-user', pass: 'test-password' },
      })
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'WCRM <no-reply@example.test>',
        to: 'user@example.test',
        subject: 'Reset your password',
      })
    );
  });

  it('escapes user-controlled values in HTML email content', () => {
    expect(escapeEmailHtml(`<script a="b">&'`)).toBe(
      '&lt;script a=&quot;b&quot;&gt;&amp;&#39;'
    );
  });
});
