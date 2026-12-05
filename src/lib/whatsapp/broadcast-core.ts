// ============================================================
// Public-API broadcast core.
//
// Splits a broadcast into two phases so the HTTP route can persist +
// acknowledge fast and fan out afterwards (in `after()`):
//
//   createBroadcast()  — validate, resolve contacts, insert the
//                        `broadcasts` row + `broadcast_recipients`
//                        rows (status 'pending'), return a plan.
//   deliverBroadcast() — send each recipient's template via Meta
//                        (phone-variant retry), stamp each recipient
//                        row + the aggregate counts, finalize status.
//
// Recipient rows carry `whatsapp_message_id`, so the inbound webhook's
// status handler (which matches on that column) updates delivered/read
// for API broadcasts exactly as it does for dashboard ones.
// ============================================================

import { randomUUID } from 'node:crypto';
import mysqlPool from '@/lib/db/mysql';

import { MetaApiError, sendTemplateMessage } from '@/lib/whatsapp/meta-api';
import { decrypt } from '@/lib/whatsapp/encryption';
import {
  sanitizePhoneForMeta,
  isValidE164,
  phoneVariants,
  isRecipientNotAllowedError,
} from '@/lib/whatsapp/phone-utils';
import { resolveTemplateRowMySql } from '@/lib/whatsapp/template-body-mysql';
import type { MessageTemplate } from '@/types';
import { findOrCreateContactMySql } from '@/lib/whatsapp/mysql-contact';

/** Thrown by createBroadcast on a caller-visible failure; route maps it. */
export class BroadcastError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'BroadcastError';
    this.code = code;
    this.status = status;
  }
}

export interface BroadcastRecipientInput {
  /** E.164 phone. */
  to: string;
  /** Positional body params for the template ({{1}}, {{2}}…). */
  params?: string[];
}

export interface CreateBroadcastParams {
  name?: string | null;
  templateName: string;
  templateLanguage?: string | null;
  recipients: BroadcastRecipientInput[];
}

interface PlannedRecipient {
  recipientRowId: string;
  phone: string;
  params: string[];
}

export interface BroadcastPlan {
  accountId: string;
  broadcastId: string;
  templateName: string;
  templateLanguage: string;
  phoneNumberId: string;
  accessToken: string;
  templateRow: MessageTemplate | null;
  planned: PlannedRecipient[];
  /** Phones rejected up front (invalid E.164) — counted as failed. */
  rejected: number;
}

const MAX_RECIPIENTS = 1000;

/**
 * Validate + persist a broadcast, resolving each recipient to a
 * contact. Returns a plan for {@link deliverBroadcast}. Throws
 * {@link BroadcastError} on bad input / missing config / a malformed
 * template / a DB failure — nothing is sent in this phase.
 */
export async function createBroadcast(
  accountId: string,
  auditUserId: string,
  params: CreateBroadcastParams
): Promise<BroadcastPlan> {
  const { name, templateName, recipients } = params;

  if (!templateName) {
    throw new BroadcastError('bad_request', "'template_name' is required", 400);
  }
  if (!Array.isArray(recipients) || recipients.length === 0) {
    throw new BroadcastError(
      'bad_request',
      "'recipients' must be a non-empty array of { to, params? }",
      400
    );
  }
  if (recipients.length > MAX_RECIPIENTS) {
    throw new BroadcastError(
      'bad_request',
      `A broadcast is capped at ${MAX_RECIPIENTS} recipients per request; split larger sends`,
      400
    );
  }

  // Config (fail fast + provides the audit trail owner already resolved
  // by the caller). Meta send needs phone_number_id + decrypted token.
  const [configRows] = await mysqlPool.execute(
    'SELECT phone_number_id, access_token FROM whatsapp_config WHERE account_id = ? LIMIT 1',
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
  const accessToken = decrypt(config.access_token);

  // Template row (once) for header/button components; guard a
  // malformed local row rather than N identical opaque failures.
  const resolvedTemplate = await resolveTemplateRowMySql(
    accountId,
    templateName,
    params.templateLanguage
  );
  if (resolvedTemplate.malformed) {
    throw new BroadcastError(
      'template_malformed',
      'Template row is malformed locally — run "Sync from Meta" in Settings to repair it before broadcasting.',
      500
    );
  }
  const templateRow = resolvedTemplate.row;

  // Resolve each recipient to a contact. Invalid phones are dropped
  // (counted as rejected) rather than aborting the whole broadcast.
  const resolved: { contactId: string; phone: string; params: string[] }[] = [];
  let rejected = 0;
  for (const r of recipients) {
    const sanitized = sanitizePhoneForMeta(
      typeof r.to === 'string' ? r.to : ''
    );
    if (!isValidE164(sanitized)) {
      rejected++;
      continue;
    }
    const { id } = await findOrCreateContactMySql(
      accountId,
      auditUserId,
      sanitized
    );
    resolved.push({
      contactId: id,
      phone: sanitized,
      params: Array.isArray(r.params)
        ? r.params.filter((p): p is string => typeof p === 'string')
        : [],
    });
  }

  // Collapse recipients that resolved to the SAME contact (the caller
  // listed a phone twice, or two numbers fuzzy-matched to one contact).
  // Keep the first occurrence so the contact is messaged once and its
  // params aren't silently overwritten by a later duplicate — and so
  // the row↔params pairing below (keyed by contact_id) is unambiguous.
  const seenContact = new Set<string>();
  const deduped = resolved.filter((r) => {
    if (seenContact.has(r.contactId)) return false;
    seenContact.add(r.contactId);
    return true;
  });

  if (deduped.length === 0) {
    throw new BroadcastError(
      'bad_request',
      'No recipients had a valid E.164 phone number',
      400
    );
  }

  const broadcastId = randomUUID();
  const planned: PlannedRecipient[] = deduped.map((recipient) => ({
    recipientRowId: randomUUID(),
    phone: recipient.phone,
    params: recipient.params,
  }));
  const connection = await mysqlPool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO broadcasts
         (id, account_id, user_id, name, template_name, template_language,
          status, total_recipients)
       VALUES (?, ?, ?, ?, ?, ?, 'sending', ?)`,
      [
        broadcastId,
        accountId,
        auditUserId,
        name || `API broadcast (${templateName})`,
        templateName,
        resolvedTemplate.language,
        planned.length,
      ]
    );
    for (let index = 0; index < deduped.length; index++) {
      const recipient = deduped[index];
      const plannedRecipient = planned[index];
      await connection.execute(
        `INSERT INTO broadcast_recipients
           (id, broadcast_id, contact_id, status, template_params)
         VALUES (?, ?, ?, 'pending', ?)`,
        [
          plannedRecipient.recipientRowId,
          broadcastId,
          recipient.contactId,
          JSON.stringify(recipient.params),
        ]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    console.error('[broadcast-core] MySQL broadcast creation failed:', error);
    throw new BroadcastError('internal', 'Failed to create broadcast', 500);
  } finally {
    connection.release();
  }

  return {
    accountId,
    broadcastId,
    templateName,
    templateLanguage: resolvedTemplate.language,
    phoneNumberId: config.phone_number_id,
    accessToken,
    templateRow,
    planned,
    rejected,
  };
}

/**
 * Fan out a {@link BroadcastPlan}: send each recipient's template
 * (phone-variant retry) and stamp its `broadcast_recipients` row.
 * Best-effort per recipient — one failure never aborts the rest.
 * Designed to run inside `after()`.
 *
 * The per-status count columns on `broadcasts` are owned by the DB
 * aggregate trigger (migrations 003/005): each recipient-row update
 * below advances them automatically, and later Meta delivery/read
 * webhooks keep advancing them. We therefore never write those columns
 * here — only the terminal `status` — otherwise a manual value would
 * race and clobber the trigger-maintained counts.
 */
export async function deliverBroadcast(plan: BroadcastPlan): Promise<void> {
  for (const recipient of plan.planned) {
    const attemptId = randomUUID();
    const [claimResult] = await mysqlPool.execute(
      `UPDATE broadcast_recipients br
       JOIN broadcasts b ON b.id = br.broadcast_id
       SET br.status = 'sending', br.delivery_attempt_id = ?,
           br.delivery_started_at = CURRENT_TIMESTAMP(3),
           br.error_message = NULL
       WHERE br.id = ? AND br.broadcast_id = ? AND b.account_id = ?
         AND br.status IN ('pending', 'failed')
         AND br.whatsapp_message_id IS NULL`,
      [attemptId, recipient.recipientRowId, plan.broadcastId, plan.accountId]
    );
    if ((claimResult as { affectedRows?: number }).affectedRows !== 1) {
      continue;
    }

    const variants = phoneVariants(recipient.phone);
    let sentMessageId: string | null = null;
    let lastError: string | null = null;
    let indeterminate = false;

    for (const variant of variants) {
      try {
        const result = await sendTemplateMessage({
          phoneNumberId: plan.phoneNumberId,
          accessToken: plan.accessToken,
          to: variant,
          templateName: plan.templateName,
          language: plan.templateLanguage,
          template: plan.templateRow ?? undefined,
          params: recipient.params,
        });
        sentMessageId = result.messageId;
        lastError = null;
        break;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        lastError = message;
        if (
          !(error instanceof MetaApiError) ||
          error.httpStatus === 408 ||
          error.httpStatus >= 500
        ) {
          indeterminate = true;
          break;
        }
        // Only a "recipient not allowed" error is worth another variant.
        if (!isRecipientNotAllowedError(message)) break;
      }
    }

    // A network failure or Meta 5xx may have happened after acceptance.
    // Keep the row in `sending` so a retry cannot create a duplicate.
    if (indeterminate) continue;

    if (sentMessageId) {
      const [result] = await mysqlPool.execute(
        `UPDATE broadcast_recipients br
         JOIN broadcasts b ON b.id = br.broadcast_id
         SET br.status = 'sent', br.sent_at = CURRENT_TIMESTAMP(3),
             br.whatsapp_message_id = ?, br.error_message = NULL
         WHERE br.id = ? AND br.broadcast_id = ? AND b.account_id = ?
           AND br.status = 'sending' AND br.delivery_attempt_id = ?`,
        [
          sentMessageId,
          recipient.recipientRowId,
          plan.broadcastId,
          plan.accountId,
          attemptId,
        ]
      );
      if ((result as { affectedRows?: number }).affectedRows !== 1) {
        throw new Error(
          `Broadcast recipient ${recipient.recipientRowId} lost its delivery claim`
        );
      }
    } else {
      const [result] = await mysqlPool.execute(
        `UPDATE broadcast_recipients br
         JOIN broadcasts b ON b.id = br.broadcast_id
         SET br.status = 'failed', br.error_message = ?
         WHERE br.id = ? AND br.broadcast_id = ? AND b.account_id = ?
           AND br.status = 'sending' AND br.delivery_attempt_id = ?`,
        [
          lastError || 'Unknown error',
          recipient.recipientRowId,
          plan.broadcastId,
          plan.accountId,
          attemptId,
        ]
      );
      if ((result as { affectedRows?: number }).affectedRows !== 1) {
        throw new Error(
          `Broadcast recipient ${recipient.recipientRowId} lost its delivery claim`
        );
      }
    }
  }

  await finalizeBroadcastStatus(plan.accountId, plan.broadcastId);
}

/**
 * Flip a broadcast out of `sending` once no recipient is left pending.
 *
 * Derived from the recipient rows rather than from a counter local to
 * one delivery pass: a resume (issue #472) delivers only the leftovers,
 * so "nothing sent *this* pass" must not mark a campaign failed when
 * 800 of its 1 000 recipients went out earlier. `failed` means every
 * single recipient failed; anything else that reached Meta is `sent`,
 * with the per-recipient failures visible in `failed_count`.
 *
 * Per-status counts stay trigger-owned (migrations 003/005) — only the
 * terminal `status` is written here.
 */
export async function finalizeBroadcastStatus(
  accountId: string,
  broadcastId: string
): Promise<void> {
  const [rows] = await mysqlPool.execute(
    `SELECT
       SUM(status IN ('pending', 'sending')) AS outstanding,
       SUM(status = 'failed') AS failed,
       COUNT(*) AS total
     FROM broadcast_recipients
     WHERE broadcast_id = ?
       AND EXISTS (
         SELECT 1 FROM broadcasts b
         WHERE b.id = broadcast_recipients.broadcast_id AND b.account_id = ?
       )`,
    [broadcastId, accountId]
  );
  const counts = (
    rows as Array<{
      outstanding: number | string;
      failed: number | string;
      total: number | string;
    }>
  )[0];
  if (!counts) throw new Error('Failed to load broadcast recipient totals');
  if (Number(counts.outstanding) > 0) return;
  const status =
    Number(counts.total) > 0 && Number(counts.failed) === Number(counts.total)
      ? 'failed'
      : 'sent';
  await mysqlPool.execute(
    `UPDATE broadcasts SET status = ?, updated_at = CURRENT_TIMESTAMP(3)
     WHERE id = ? AND account_id = ?`,
    [status, broadcastId, accountId]
  );
}
