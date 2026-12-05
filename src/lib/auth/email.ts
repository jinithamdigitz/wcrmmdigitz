import 'server-only';

import nodemailer from 'nodemailer';

interface AuthEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export class EmailConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmailConfigurationError';
  }
}

interface SmtpConfig {
  host: string;
  port: number;
  from: string;
  username: string | undefined;
  password: string | undefined;
  secure: boolean;
}

function getSmtpConfig(): SmtpConfig {
  const host = process.env.SMTP_HOST?.trim();
  const rawPort = process.env.SMTP_PORT?.trim();
  const port = rawPort ? Number(rawPort) : 587;
  const from = process.env.SMTP_FROM?.trim();
  const username = process.env.SMTP_USER;
  const password = process.env.SMTP_PASSWORD;

  if (
    !host ||
    !from ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    Boolean(username) !== Boolean(password)
  ) {
    throw new EmailConfigurationError(
      'SMTP_HOST, SMTP_FROM, a valid SMTP_PORT, and paired SMTP credentials are required'
    );
  }

  const secureSetting = process.env.SMTP_SECURE?.trim().toLowerCase();
  if (secureSetting && !['true', 'false'].includes(secureSetting)) {
    throw new EmailConfigurationError(
      'SMTP_SECURE must be set to true or false'
    );
  }

  return {
    host,
    port,
    from,
    username,
    password,
    secure: secureSetting ? secureSetting === 'true' : port === 465,
  };
}

export function assertAuthEmailConfigured(): void {
  getSmtpConfig();
}

export function getAuthActionUrl(path: string, token: string): string {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configuredUrl) {
    throw new EmailConfigurationError(
      'NEXT_PUBLIC_SITE_URL must be set for account email links'
    );
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(configuredUrl);
  } catch {
    throw new EmailConfigurationError('NEXT_PUBLIC_SITE_URL is invalid');
  }

  if (
    !['http:', 'https:'].includes(baseUrl.protocol) ||
    baseUrl.username ||
    baseUrl.password
  ) {
    throw new EmailConfigurationError('NEXT_PUBLIC_SITE_URL is invalid');
  }

  return new URL(
    `${path}?token=${encodeURIComponent(token)}`,
    baseUrl.origin
  ).toString();
}

export async function sendAuthEmail(email: AuthEmail): Promise<void> {
  const config = getSmtpConfig();

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    auth:
      config.username && config.password
        ? { user: config.username, pass: config.password }
        : undefined,
  });

  await transporter.sendMail({
    from: config.from,
    to: email.to,
    subject: email.subject,
    text: email.text,
    html: email.html,
  });
}

export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}
