import { randomUUID } from 'node:crypto';
import mysqlPool from '@/lib/db/mysql';
import { normalizePhone, phonesMatch } from '@/lib/whatsapp/phone-utils';

export class MySqlContactError extends Error {
  readonly status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'MySqlContactError';
    this.status = status;
  }
}

export async function resolveAuditUserIdMySql(
  accountId: string
): Promise<string> {
  const [configRows] = await mysqlPool.execute(
    'SELECT user_id FROM whatsapp_config WHERE account_id = ? LIMIT 1',
    [accountId]
  );
  const configOwner = (configRows as Array<{ user_id: string }>)[0]?.user_id;
  if (configOwner) return configOwner;

  const [accountRows] = await mysqlPool.execute(
    'SELECT owner_user_id FROM accounts WHERE id = ? LIMIT 1',
    [accountId]
  );
  const owner = (accountRows as Array<{ owner_user_id: string }>)[0]
    ?.owner_user_id;
  if (!owner)
    throw new MySqlContactError('Account owner could not be resolved');
  return owner;
}

export async function findOrCreateContactMySql(
  accountId: string,
  auditUserId: string,
  phone: string,
  name?: string | null
): Promise<{
  id: string;
  created: boolean;
  phone: string;
  name: string | null;
}> {
  const normalized = normalizePhone(phone);
  if (!normalized) throw new MySqlContactError('Contact phone is invalid', 400);
  const suffix = normalized.length >= 8 ? normalized.slice(-8) : normalized;
  const [candidateRows] = await mysqlPool.execute(
    `SELECT id, phone, name FROM contacts
     WHERE account_id = ? AND phone LIKE ?
     ORDER BY created_at ASC`,
    [accountId, `%${suffix}`]
  );
  const existing = (
    candidateRows as Array<{ id: string; phone: string; name: string | null }>
  ).find((row) => phonesMatch(row.phone, normalized));
  if (existing) {
    if (name && name !== existing.name) {
      await mysqlPool.execute(
        'UPDATE contacts SET name = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND account_id = ?',
        [name, existing.id, accountId]
      );
    }
    return {
      ...existing,
      name: name && name !== existing.name ? name : existing.name,
      created: false,
    };
  }

  const id = randomUUID();
  try {
    await mysqlPool.execute(
      `INSERT INTO contacts (id, account_id, user_id, phone, name)
       VALUES (?, ?, ?, ?, ?)`,
      [id, accountId, auditUserId, normalized, name ?? normalized]
    );
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      (error as { code?: string }).code === 'ER_DUP_ENTRY'
    ) {
      const [racedRows] = await mysqlPool.execute(
        `SELECT id, phone, name FROM contacts
         WHERE account_id = ? AND phone LIKE ?
         ORDER BY created_at ASC`,
        [accountId, `%${suffix}`]
      );
      const raced = (
        racedRows as Array<{ id: string; phone: string; name: string | null }>
      ).find((row) => phonesMatch(row.phone, normalized));
      if (raced) return { ...raced, created: false };
    }
    throw error;
  }
  return { id, phone: normalized, name: name ?? normalized, created: true };
}
