import { randomUUID } from 'node:crypto';
import mysqlPool from '@/lib/db/mysql';
import { sanitizePhoneForMeta, isValidE164 } from '@/lib/whatsapp/phone-utils';
import { SendMessageError } from '@/lib/whatsapp/send-message';
import {
  findOrCreateContactMySql,
  resolveAuditUserIdMySql,
} from '@/lib/whatsapp/mysql-contact';

export interface ResolvedConversation {
  conversationId: string;
  contactId: string;
  contactCreated: boolean;
}

export async function resolveConversationByPhone(
  accountId: string,
  phone: string,
  name?: string | null
): Promise<ResolvedConversation> {
  const sanitized = sanitizePhoneForMeta(phone);
  if (!isValidE164(sanitized)) {
    throw new SendMessageError(
      'bad_request',
      "'to' must be a valid phone number in E.164 format (e.g. +14155550123)",
      400
    );
  }

  let configRows: unknown;
  try {
    [configRows] = await mysqlPool.execute(
      'SELECT id FROM whatsapp_config WHERE account_id = ? LIMIT 1',
      [accountId]
    );
  } catch (error) {
    console.error(
      '[resolve-conversation] WhatsApp config lookup failed:',
      error
    );
    throw new SendMessageError(
      'db_error',
      'Failed to check WhatsApp configuration',
      500
    );
  }
  if (!(configRows as Array<{ id: string }>).length) {
    throw new SendMessageError(
      'whatsapp_not_configured',
      'WhatsApp not configured. Please set up your WhatsApp integration first.',
      400
    );
  }

  let auditUserId: string;
  try {
    auditUserId = await resolveAuditUserIdMySql(accountId);
  } catch (error) {
    console.error(
      '[resolve-conversation] failed to resolve audit user:',
      error
    );
    throw new SendMessageError(
      'db_error',
      'Account owner could not be resolved',
      500
    );
  }

  let contact: { id: string; created: boolean };
  try {
    contact = await findOrCreateContactMySql(
      accountId,
      auditUserId,
      sanitized,
      name
    );
  } catch (error) {
    console.error('[resolve-conversation] contact resolution failed:', error);
    if (
      error &&
      typeof error === 'object' &&
      'status' in error &&
      typeof error.status === 'number'
    ) {
      throw new SendMessageError(
        'bad_request',
        error instanceof Error ? error.message : 'Contact phone is invalid',
        error.status
      );
    }
    throw new SendMessageError('db_error', 'Failed to resolve contact', 500);
  }

  let conversationRows: unknown;
  try {
    [conversationRows] = await mysqlPool.execute(
      `SELECT id FROM conversations
       WHERE account_id = ? AND contact_id = ?
       ORDER BY created_at ASC
       LIMIT 1`,
      [accountId, contact.id]
    );
  } catch (error) {
    console.error('[resolve-conversation] conversation lookup failed:', error);
    throw new SendMessageError('db_error', 'Failed to find conversation', 500);
  }
  let conversationId = (conversationRows as Array<{ id: string }>)[0]?.id;

  if (!conversationId) {
    const newId = randomUUID();
    try {
      await mysqlPool.execute(
        `INSERT INTO conversations
           (id, account_id, user_id, contact_id, status)
         VALUES (?, ?, ?, ?, 'open')`,
        [newId, accountId, auditUserId, contact.id]
      );
      conversationId = newId;
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        (error as { code?: string }).code === 'ER_DUP_ENTRY'
      ) {
        let racedRows: unknown;
        try {
          [racedRows] = await mysqlPool.execute(
            `SELECT id FROM conversations
             WHERE account_id = ? AND contact_id = ?
             ORDER BY created_at ASC
             LIMIT 1`,
            [accountId, contact.id]
          );
        } catch (lookupError) {
          console.error(
            '[resolve-conversation] failed to re-resolve concurrent conversation:',
            lookupError
          );
          throw new SendMessageError(
            'db_error',
            'Failed to resolve concurrent conversation creation',
            500
          );
        }
        conversationId = (racedRows as Array<{ id: string }>)[0]?.id;
      }
      if (!conversationId) {
        console.error(
          '[resolve-conversation] conversation create failed:',
          error
        );
        throw new SendMessageError(
          'db_error',
          'Failed to create conversation',
          500
        );
      }
    }
  }

  return {
    conversationId,
    contactId: contact.id,
    contactCreated: contact.created,
  };
}
