import { randomUUID } from 'node:crypto';
import mysqlPool from '@/lib/db/mysql';
import {
  BroadcastError,
  finalizeBroadcastStatus,
  type BroadcastPlan,
} from '@/lib/whatsapp/broadcast-core';
import { decrypt } from '@/lib/whatsapp/encryption';
import { resolveTemplateRowMySql } from '@/lib/whatsapp/template-body-mysql';
import { sanitizePhoneForMeta, isValidE164 } from '@/lib/whatsapp/phone-utils';

export type ResumeScope = 'pending' | 'failed' | 'all';
export const RESUME_SCOPES: readonly ResumeScope[] = [
  'pending',
  'failed',
  'all',
];
export const RESUME_MAX_PER_REQUEST = 1000;
export const DELIVERY_LOCK_STALE_MS = 30 * 60 * 1000;

interface BroadcastRow {
  id: string;
  template_name: string;
  template_language: string;
}

function readTemplateParams(value: unknown): string[] {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      return [];
    }
  }
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === 'string')
    : [];
}

interface ResumeRecipientRow {
  id: string;
  template_params: unknown;
  phone: string | null;
}

export async function claimBroadcastDelivery(
  accountId: string,
  broadcastId: string,
  now: Date = new Date()
): Promise<string | null> {
  const token = randomUUID();
  const staleCutoff = new Date(now.getTime() - DELIVERY_LOCK_STALE_MS);
  try {
    const [result] = await mysqlPool.execute(
      `UPDATE broadcasts
       SET delivery_locked_at = ?, delivery_lock_token = ?
       WHERE id = ? AND account_id = ?
         AND (delivery_locked_at IS NULL OR delivery_locked_at < ?)`,
      [now, token, broadcastId, accountId, staleCutoff]
    );
    return (result as { affectedRows?: number }).affectedRows === 1
      ? token
      : null;
  } catch (error) {
    console.error('[broadcast-resume] MySQL claim failed:', error);
    throw new BroadcastError(
      'internal',
      'Failed to claim broadcast delivery',
      500
    );
  }
}

export async function releaseBroadcastDelivery(
  accountId: string,
  broadcastId: string,
  token: string
): Promise<void> {
  try {
    await mysqlPool.execute(
      `UPDATE broadcasts
       SET delivery_locked_at = NULL, delivery_lock_token = NULL
       WHERE id = ? AND account_id = ? AND delivery_lock_token = ?`,
      [broadcastId, accountId, token]
    );
  } catch (error) {
    console.error('[broadcast-resume] MySQL release failed:', error);
    throw new BroadcastError(
      'internal',
      'Failed to release broadcast delivery claim',
      500
    );
  }
}

export interface ResumePlan {
  plan: BroadcastPlan;
  remaining: number;
  unsendable: number;
}

export async function planBroadcastResume(
  accountId: string,
  broadcastId: string,
  scope: ResumeScope
): Promise<ResumePlan> {
  const [broadcastRows] = await mysqlPool.execute(
    `SELECT id, template_name, template_language
     FROM broadcasts WHERE id = ? AND account_id = ? LIMIT 1`,
    [broadcastId, accountId]
  );
  const broadcast = (broadcastRows as BroadcastRow[])[0];
  if (!broadcast) {
    throw new BroadcastError('not_found', 'Broadcast not found', 404);
  }

  const statuses =
    scope === 'failed'
      ? ['failed']
      : scope === 'all'
        ? ['pending', 'failed']
        : ['pending'];
  const placeholders = statuses.map(() => '?').join(', ');
  const [recipientRows] = await mysqlPool.execute(
    `SELECT br.id, br.template_params, c.phone
     FROM broadcast_recipients br
     JOIN broadcasts b ON b.id = br.broadcast_id AND b.account_id = ?
     LEFT JOIN contacts c ON c.id = br.contact_id AND c.account_id = b.account_id
     WHERE br.broadcast_id = ? AND br.status IN (${placeholders})
       AND (br.status <> 'failed' OR br.whatsapp_message_id IS NULL)
     ORDER BY br.created_at ASC, br.id ASC`,
    [accountId, broadcastId, ...statuses]
  );
  const rows = recipientRows as ResumeRecipientRow[];
  const sendable: Array<{ row: ResumeRecipientRow; phone: string }> = [];
  let unsendable = 0;
  for (const row of rows) {
    const phone = sanitizePhoneForMeta(row.phone ?? '');
    if (isValidE164(phone)) {
      sendable.push({ row, phone });
    } else {
      const [result] = await mysqlPool.execute(
        `UPDATE broadcast_recipients br
         JOIN broadcasts b ON b.id = br.broadcast_id
         SET br.status = 'failed', br.error_message = 'No valid phone number on contact'
         WHERE br.id = ? AND br.broadcast_id = ? AND b.account_id = ?
           AND br.status IN (${placeholders})
           AND (br.status <> 'failed' OR br.whatsapp_message_id IS NULL)`,
        [row.id, broadcastId, accountId, ...statuses]
      );
      if ((result as { affectedRows?: number }).affectedRows === 1) {
        unsendable++;
      }
    }
  }

  const slice = sendable.slice(0, RESUME_MAX_PER_REQUEST);
  const remaining = sendable.length - slice.length;
  if (slice.length === 0) {
    await finalizeBroadcastStatus(accountId, broadcastId);
    throw new BroadcastError(
      'nothing_to_resume',
      scope === 'failed'
        ? 'This broadcast has no failed recipients to retry'
        : 'This broadcast has no recipients left to send',
      400
    );
  }

  const [configRows] = await mysqlPool.execute(
    `SELECT phone_number_id, access_token
     FROM whatsapp_config WHERE account_id = ? LIMIT 1`,
    [accountId]
  );
  const config = (
    configRows as Array<{ phone_number_id: string; access_token: string }>
  )[0];
  if (!config) {
    throw new BroadcastError(
      'whatsapp_not_configured',
      'WhatsApp not configured. Please set up your WhatsApp integration first.',
      400
    );
  }

  const template = await resolveTemplateRowMySql(
    accountId,
    broadcast.template_name,
    broadcast.template_language
  );
  if (template.malformed) {
    throw new BroadcastError(
      'template_malformed',
      'Template row is malformed locally — run "Sync from Meta" in Settings to repair it before resuming.',
      500
    );
  }

  return {
    plan: {
      accountId,
      broadcastId,
      templateName: broadcast.template_name,
      templateLanguage: template.language,
      phoneNumberId: config.phone_number_id,
      accessToken: decrypt(config.access_token),
      templateRow: template.row,
      planned: slice.map(({ row, phone }) => ({
        recipientRowId: row.id,
        phone,
        params: readTemplateParams(row.template_params),
      })),
      rejected: 0,
    },
    remaining,
    unsendable,
  };
}

export async function markBroadcastSending(
  accountId: string,
  broadcastId: string
): Promise<void> {
  const [result] = await mysqlPool.execute(
    `UPDATE broadcasts
     SET status = 'sending', updated_at = CURRENT_TIMESTAMP(3)
     WHERE id = ? AND account_id = ?`,
    [broadcastId, accountId]
  );
  if ((result as { affectedRows?: number }).affectedRows !== 1) {
    const [rows] = await mysqlPool.execute(
      'SELECT id FROM broadcasts WHERE id = ? AND account_id = ? LIMIT 1',
      [broadcastId, accountId]
    );
    if (!(rows as Array<{ id: string }>).length) {
      throw new BroadcastError('not_found', 'Broadcast not found', 404);
    }
  }
}
