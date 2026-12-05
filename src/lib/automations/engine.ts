import type {
  Automation,
  AutomationLogStepResult,
  AutomationStep,
  AutomationTriggerType,
  ConditionStepConfig,
  KeywordMatchTriggerConfig,
  InteractiveReplyTriggerConfig,
  TagTriggerConfig,
  SendMessageStepConfig,
  SendButtonsStepConfig,
  SendListStepConfig,
  SendTemplateStepConfig,
  SendWebhookStepConfig,
  TagStepConfig,
  UpdateContactFieldStepConfig,
  WaitStepConfig,
  CreateDealStepConfig,
  AssignConversationStepConfig,
} from '@/types'
import { mysqlAdmin } from './admin-client'
import { randomUUID } from 'node:crypto'
import mysqlPool from '@/lib/db/mysql'
import { addContactTagIfAbsent } from '@/lib/contacts/tag-write'
import { MAX_TAG_CHAIN_DEPTH, getTagChainDepth } from '@/lib/contacts/tag-chain'
import { engineSendText, engineSendTemplate, engineSendInteractive } from './meta-send'
import { validateInteractivePayload } from '@/lib/whatsapp/interactive'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'

function parseJson<T>(value: T | string): T {
  return typeof value === 'string' ? JSON.parse(value) as T : value
}

// ------------------------------------------------------------
// Public API
// ------------------------------------------------------------

export interface AutomationContext {
  /** Raw message text, for keyword_match + message_content conditions. */
  message_text?: string
  /** Conversation the event belongs to, if any. */
  conversation_id?: string
  /** Arbitrary variables accumulated during execution. */
  vars?: Record<string, unknown>
  /** The tag id that was added, for tag_added trigger. */
  tag_id?: string
  /** Agent the conversation was assigned to, for conversation_assigned. */
  agent_id?: string
  /** Button / list-row id the customer tapped, for interactive_reply. */
  interactive_reply_id?: string
}

export interface DispatchInput {
  /** Account-level tenancy key. Drives the lookup of which active
   *  automations to fire — `automations.account_id` is the tenant
   *  isolation after migration 017. Replaces the previous `userId`
   *  field; the per-automation user_id is read off each row when
   *  needed (sender identity for outbound messages, log audit). */
  accountId: string
  triggerType: AutomationTriggerType
  contactId?: string | null
  context?: AutomationContext
}

/**
 * Fire all active automations matching the given trigger for an
 * account.
 *
 * Must never throw — callers use fire-and-forget from the webhook.
 * All errors are caught and logged; per-automation failures are
 * recorded into automation_logs with status='failed'.
 */
export async function runAutomationsForTrigger(input: DispatchInput): Promise<void> {
  try {
    // Tenant isolation: refuse caller-supplied contacts that are not in
    // this account before any automation step can access them.
    if (input.contactId) {
      try {
        const [contactRows] = await mysqlPool.execute(
          'SELECT id FROM contacts WHERE id = ? AND account_id = ? LIMIT 1',
          [input.contactId, input.accountId],
        )
        if ((contactRows as Array<{ id: string }>).length === 0) {
          console.warn('[automations] contact not in account, refusing dispatch', input.contactId)
          return
        }
      } catch (ownErr) {
        console.error('[automations] MySQL contact ownership check failed:', ownErr)
        return
      }
    }

    let automations: Automation[]
    try {
      const [rows] = await mysqlPool.execute(
        `SELECT * FROM automations
         WHERE account_id = ? AND trigger_type = ? AND is_active = 1`,
        [input.accountId, input.triggerType],
      )
      automations = rows as Automation[]
      for (const automation of automations) {
        automation.trigger_config = parseJson(automation.trigger_config)
      }
    } catch (queryErr) {
      console.error('[automations] MySQL trigger lookup failed:', queryErr)
      return
    }
    if (automations.length === 0) return

    for (const automation of automations) {
      if (!triggerMatches(automation, input.context)) continue
      try {
        await executeAutomation(automation, input)
      } catch (err) {
        console.error('[automations] execute failed:', automation.id, err)
      }
    }
  } catch (err) {
    console.error('[automations] dispatch failed:', err)
  }
}

/**
 * Resume a run that was parked at a wait step. Called from the cron
 * endpoint after it grabs a due `automation_pending_executions` row.
 */
export async function resumePendingExecution(pending: {
  id: string
  automation_id: string
  /** Audit-only; the automation row carries account_id for tenancy. */
  user_id: string
  /** Account-scoped lookups read from the automation row, so this
   *  field is just here to mirror the row shape and keep the cron's
   *  pass-through self-documenting. */
  account_id: string
  contact_id: string | null
  log_id: string | null
  parent_step_id: string | null
  branch: 'yes' | 'no' | null
  next_step_position: number
  context: AutomationContext
}): Promise<void> {
  let automation: Automation | undefined
  try {
    const [rows] = await mysqlPool.execute(
      'SELECT * FROM automations WHERE id = ? AND account_id = ? LIMIT 1',
      [pending.automation_id, pending.account_id],
    )
    automation = (rows as Automation[])[0]
    if (automation) automation.trigger_config = parseJson(automation.trigger_config)
  } catch (err) {
    console.error('[automations] resume MySQL lookup failed:', pending.automation_id, err)
  }

  if (!automation) {
    console.error('[automations] resume: missing automation', pending.automation_id)
    await markPending(pending.id, 'failed')
    return
  }

  try {
    await executeStepsFrom({
      automation: automation as Automation,
      contactId: pending.contact_id,
      context: pending.context ?? {},
      parentStepId: pending.parent_step_id,
      branch: pending.branch,
      startPosition: pending.next_step_position,
      logId: pending.log_id,
      triggerEvent: 'resumed_wait',
    })
    await markPending(pending.id, 'done')
  } catch (err) {
    console.error('[automations] resume failed:', err)
    await markPending(pending.id, 'failed')
  }
}

// ------------------------------------------------------------
// Internal execution
// ------------------------------------------------------------

async function executeAutomation(automation: Automation, input: DispatchInput) {
  const db = mysqlAdmin()

  const logId = randomUUID()
  try {
    await mysqlPool.execute(
      `INSERT INTO automation_logs
        (id, automation_id, account_id, user_id, contact_id, trigger_event, steps_executed, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'failed')`,
      [logId, automation.id, automation.account_id, automation.user_id,
       input.contactId ?? null, input.triggerType, JSON.stringify([])],
    )
  } catch (logErr) {
    console.error('[automations] cannot create MySQL log:', logErr)
    return
  }

  await executeStepsFrom({
    automation,
    contactId: input.contactId ?? null,
    context: input.context ?? {},
    parentStepId: null,
    branch: null,
    startPosition: 0,
    logId,
    triggerEvent: input.triggerType,
  })

  try {
    await mysqlPool.execute(
      `UPDATE automations
       SET execution_count = execution_count + 1,
           last_executed_at = CURRENT_TIMESTAMP(3)
       WHERE id = ? AND account_id = ?`,
      [automation.id, automation.account_id],
    )
  } catch (counterErr) {
    console.error('[automations] increment MySQL counter failed:', counterErr)
  }
}

interface ExecuteArgs {
  automation: Automation
  contactId: string | null
  context: AutomationContext
  parentStepId: string | null
  branch: 'yes' | 'no' | null
  startPosition: number
  logId: string | null
  triggerEvent: string
}

async function executeStepsFrom(args: ExecuteArgs): Promise<void> {
  let steps: AutomationStep[]
  try {
    const sql = args.parentStepId === null
      ? `SELECT * FROM automation_steps
         WHERE automation_id = ? AND position >= ? AND parent_step_id IS NULL
         ORDER BY position ASC`
      : `SELECT * FROM automation_steps
         WHERE automation_id = ? AND position >= ? AND parent_step_id = ? AND branch = ?
         ORDER BY position ASC`
    const params = args.parentStepId === null
      ? [args.automation.id, args.startPosition]
      : [args.automation.id, args.startPosition, args.parentStepId, args.branch ?? 'yes']
    const [rows] = await mysqlPool.execute(sql, params)
    steps = (rows as AutomationStep[]).map((step) => ({
      ...step,
      step_config: parseJson(step.step_config),
    }))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await finalizeLog(args.logId, 'failed', message)
    return
  }
  if (!steps || steps.length === 0) {
    if (args.parentStepId === null && args.logId) {
      await finalizeLog(args.logId, 'success', null)
    }
    return
  }

  const results: AutomationLogStepResult[] = []
  let status: 'success' | 'partial' | 'failed' = 'success'
  let errorMessage: string | null = null

  for (const step of steps as AutomationStep[]) {
    // `wait` is the suspension point: enqueue and stop processing this
    // scope. The cron endpoint will pick it up later.
    if (step.step_type === 'wait') {
      const cfg = step.step_config as WaitStepConfig
      const ms = waitMs(cfg)
      try {
        await mysqlPool.execute(
          `INSERT INTO automation_pending_executions
            (id, automation_id, account_id, user_id, contact_id, log_id,
             parent_step_id, branch, next_step_position, context, status, run_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
          [
            randomUUID(),
            args.automation.id,
            args.automation.account_id,
            args.automation.user_id,
            args.contactId,
            args.logId,
            args.parentStepId,
            args.branch,
            step.position + 1,
            JSON.stringify(args.context ?? {}),
            new Date(Date.now() + ms),
          ],
        )
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        await finalizeLog(args.logId, 'failed', `Failed to queue automation wait: ${message}`)
        return
      }
      results.push({
        step_id: step.id,
        step_type: step.step_type,
        status: 'success',
        detail: `waiting ${cfg.amount} ${cfg.unit}`,
      })
      status = 'partial'
      await appendResults(args.logId, results, status, errorMessage)
      return
    }

    try {
      if (step.step_type === 'condition') {
        const cfg = step.step_config as ConditionStepConfig
        const taken = await evaluateCondition(cfg, args)
        results.push({
          step_id: step.id,
          step_type: 'condition',
          status: 'success',
          detail: `branch=${taken ? 'yes' : 'no'}`,
        })
        // Recurse into the chosen branch at position 0 (children use their
        // own ordering within the branch scope).
        await executeStepsFrom({
          ...args,
          parentStepId: step.id,
          branch: taken ? 'yes' : 'no',
          startPosition: 0,
          logId: args.logId,
        })
        continue
      }

      const detail = await runStep(step, args)
      results.push({
        step_id: step.id,
        step_type: step.step_type,
        status: 'success',
        detail,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      results.push({
        step_id: step.id,
        step_type: step.step_type,
        status: 'failed',
        detail: msg,
      })
      status = 'failed'
      errorMessage = msg
      break
    }
  }

  if (args.parentStepId === null) {
    await appendResults(args.logId, results, status, errorMessage)
  } else {
    // Nested branch — just append results; parent scope decides final status.
    await appendResults(args.logId, results, null, errorMessage)
  }
}

async function runStep(step: AutomationStep, args: ExecuteArgs): Promise<string> {
  const db = mysqlAdmin()

  switch (step.step_type) {
    case 'send_message': {
      const cfg = step.step_config as SendMessageStepConfig
      if (!args.contactId) throw new Error('send_message needs a contact')
      const text = interpolate(cfg.text, args)
      if (!text.trim()) throw new Error('send_message has empty text')
      const conversationId = await resolveConversationId(args)
      const { whatsapp_message_id } = await engineSendText({
        accountId: args.automation.account_id,
        userId: args.automation.user_id,
        conversationId,
        contactId: args.contactId,
        text,
      })
      return `sent via Meta (${whatsapp_message_id})`
    }

    case 'send_buttons':
    case 'send_list': {
      const payload = step.step_config as SendButtonsStepConfig | SendListStepConfig
      if (!args.contactId) throw new Error(`${step.step_type} needs a contact`)
      // Validate against Meta's limits before the network call so a bad
      // payload surfaces as a clear failed-step detail rather than a raw
      // Meta 400 mid-conversation.
      const check = validateInteractivePayload(payload)
      if (!check.ok) throw new Error(check.error)
      const conversationId = await resolveConversationId(args)
      const { whatsapp_message_id } = await engineSendInteractive({
        accountId: args.automation.account_id,
        userId: args.automation.user_id,
        conversationId,
        contactId: args.contactId,
        payload,
      })
      return `interactive sent via Meta (${whatsapp_message_id})`
    }

    case 'send_template': {
      const cfg = step.step_config as SendTemplateStepConfig
      if (!args.contactId) throw new Error('send_template needs a contact')
      if (!cfg.template_name) throw new Error('send_template needs template_name')
      const conversationId = await resolveConversationId(args)
      // Meta templates use positional {{1}}, {{2}}, … placeholders, so
      // we MUST emit params in strict numeric order. Lexicographic sort
      // of "1", "2", …, "10" yields "1", "10", "2", … which silently
      // scrambles every template with ≥10 variables.
      const params = cfg.variables
        ? Object.keys(cfg.variables)
            .sort((a, b) => {
              const na = Number(a)
              const nb = Number(b)
              const aNum = Number.isFinite(na)
              const bNum = Number.isFinite(nb)
              if (aNum && bNum) return na - nb
              if (aNum) return -1
              if (bNum) return 1
              return a.localeCompare(b)
            })
            .map((k) => String(cfg.variables![k]))
        : []
      const { whatsapp_message_id } = await engineSendTemplate({
        accountId: args.automation.account_id,
        userId: args.automation.user_id,
        conversationId,
        contactId: args.contactId,
        templateName: cfg.template_name,
        language: cfg.language,
        params,
      })
      return `template sent via Meta (${whatsapp_message_id})`
    }

    case 'add_tag': {
      const cfg = step.step_config as TagStepConfig
      if (!args.contactId || !cfg.tag_id) throw new Error('add_tag needs contact + tag_id')
      const added = await addContactTagIfAbsent(db, {
        accountId: args.automation.account_id,
        contactId: args.contactId,
        tagId: cfg.tag_id,
      })
      if (!added) return `tag ${cfg.tag_id} already present`

      const depth = getTagChainDepth(args.context)
      if (depth >= MAX_TAG_CHAIN_DEPTH) {
        console.warn('[automations] tag_added chain depth limit reached', {
          automationId: args.automation.id,
          contactId: args.contactId,
          tagId: cfg.tag_id,
          depth,
        })
        return `tag ${cfg.tag_id} added; tag_added dispatch skipped at depth ${depth}`
      }

      await runAutomationsForTrigger({
        accountId: args.automation.account_id,
        triggerType: 'tag_added',
        contactId: args.contactId,
        context: {
          ...args.context,
          tag_id: cfg.tag_id,
          vars: {
            ...(args.context.vars ?? {}),
            _tag_chain_depth: depth + 1,
          },
        },
      })
      return `tag ${cfg.tag_id} added and tag_added dispatched`
    }

    case 'remove_tag': {
      // See add_tag: tenant scoping relies on the runAutomationsForTrigger
      // ownership guard, since contact_tags carries no account_id.
      const cfg = step.step_config as TagStepConfig
      if (!args.contactId || !cfg.tag_id) throw new Error('remove_tag needs contact + tag_id')
      // Verify the contact and tag belong to this account before deleting.
      const [ownedContact] = await mysqlPool.execute(
        'SELECT id FROM contacts WHERE id = ? AND account_id = ? LIMIT 1',
        [args.contactId, args.automation.account_id],
      ) as [Array<{ id: string }>, unknown]
      if (!ownedContact.length) throw new Error('contact not found in this account')
      const [ownedTag] = await mysqlPool.execute(
        'SELECT id FROM tags WHERE id = ? AND account_id = ? LIMIT 1',
        [cfg.tag_id, args.automation.account_id],
      ) as [Array<{ id: string }>, unknown]
      if (!ownedTag.length) throw new Error('tag not found in this account')
      await mysqlPool.execute(
        'DELETE FROM contact_tags WHERE contact_id = ? AND tag_id = ?',
        [args.contactId, cfg.tag_id],
      )
      return `tag ${cfg.tag_id} removed`
    }

    case 'assign_conversation': {
      const cfg = step.step_config as AssignConversationStepConfig
      if (!args.contactId) throw new Error('assign_conversation needs a contact')
      let agentId = cfg.agent_id
      if (cfg.mode === 'round_robin') {
        // Pick any member of the account. The existing implementation
        // only ever returned the automation's author; preserving that
        // shape until a real round-robin algorithm replaces it.
        const [profiles] = await mysqlPool.execute(
          'SELECT user_id FROM profiles WHERE account_id = ? ORDER BY user_id ASC LIMIT 1',
          [args.automation.account_id],
        ) as [Array<{ user_id: string }>, unknown]
        agentId = profiles?.[0]?.user_id
      }
      if (!agentId) return 'no agent resolved'
      await mysqlPool.execute(
        'UPDATE conversations SET assigned_agent_id = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE account_id = ? AND contact_id = ?',
        [agentId, args.automation.account_id, args.contactId],
      )
      return `assigned to ${agentId}`
    }

    case 'update_contact_field': {
      const cfg = step.step_config as UpdateContactFieldStepConfig
      if (!args.contactId) throw new Error('update_contact_field needs a contact')
      // Resolve workflow variables ({{ vars.* }}, {{ message.text }}) so custom
      // values can be populated dynamically from the triggering context.
      const value = interpolate(cfg.value, args)

      // Custom fields are encoded as `custom:<custom_field_id>`; anything else
      // is a built-in contact column.
      if (cfg.field.startsWith('custom:')) {
        const customFieldId = cfg.field.slice('custom:'.length)
        if (!customFieldId) {
          return `field ${cfg.field} not writable from automations`
        }
        // Defense in depth: the service-role client bypasses RLS, so confirm
        // the field definition belongs to this account before writing.
        const [fields] = await mysqlPool.execute(
          'SELECT id FROM custom_fields WHERE id = ? AND account_id = ? LIMIT 1',
          [customFieldId, args.automation.account_id],
        ) as [Array<{ id: string }>, unknown]
        if (!fields.length) return `field ${cfg.field} not writable from automations`
        const [contacts] = await mysqlPool.execute(
          'SELECT id FROM contacts WHERE id = ? AND account_id = ? LIMIT 1',
          [args.contactId, args.automation.account_id],
        ) as [Array<{ id: string }>, unknown]
        if (!contacts.length) throw new Error('contact not found in this account')
        await mysqlPool.execute(
          'INSERT INTO contact_custom_values (contact_id, custom_field_id, value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
          [args.contactId, customFieldId, value],
        )
        return 'custom field updated'
      }

      const allowed = new Set(['name', 'email', 'company'])
      if (!allowed.has(cfg.field)) {
        return `field ${cfg.field} not writable from automations`
      }
      // Defense in depth: scope the service-role write to the account so
      // a future caller that skips the entry-point ownership guard still
      // cannot write across tenants.
      const allowedColumn = cfg.field === 'name' || cfg.field === 'email' || cfg.field === 'company' ? cfg.field : null
      if (!allowedColumn) return `field ${cfg.field} not writable from automations`
      await mysqlPool.execute(
        `UPDATE contacts SET ${allowedColumn} = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND account_id = ?`,
        [value, args.contactId, args.automation.account_id],
      )
      return `${cfg.field} updated`
    }

    case 'create_deal': {
      const cfg = step.step_config as CreateDealStepConfig
      if (!cfg.pipeline_id || !cfg.stage_id) throw new Error('create_deal needs pipeline + stage')
      // Match the account's configured default currency rather than
      // the static `deals.currency` DB default — keeps automation-
      // created deals consistent with the one-currency-per-account
      // rule (issue #218). Fall back to USD if the row is somehow
      // missing the value (pre-021 forks).
      const [accounts] = await mysqlPool.execute(
        'SELECT default_currency FROM accounts WHERE id = ? LIMIT 1',
        [args.automation.account_id],
      ) as [Array<{ default_currency: string | null }>, unknown]
      const currency = accounts?.[0]?.default_currency ?? 'USD'
      await mysqlPool.execute(
        'INSERT INTO deals (id, account_id, user_id, pipeline_id, stage_id, contact_id, title, value, currency, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [randomUUID(), args.automation.account_id, args.automation.user_id, cfg.pipeline_id, cfg.stage_id, args.contactId ?? null, interpolate(cfg.title, args), cfg.value ?? 0, currency, 'open'],
      )
      return 'deal created'
    }

    case 'send_webhook': {
      const cfg = step.step_config as SendWebhookStepConfig
      if (!cfg.url) throw new Error('send_webhook needs url')
      // SSRF guard: the URL and headers are account-controlled and the
      // server makes the request, so refuse any destination that resolves
      // to a private / loopback / link-local / reserved address. Mirrors
      // the webhook_endpoints delivery path (see lib/webhooks/deliver.ts).
      if (!(await isDeliverableUrl(cfg.url))) {
        throw new Error('send_webhook: destination not allowed')
      }
      const body = cfg.body_template ? interpolate(cfg.body_template, args) : JSON.stringify(args.context)
      const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(cfg.headers ?? {}) },
        body,
        // Do NOT follow redirects — a public URL could 3xx-bounce to an
        // internal address, defeating the guard above. Bound the request
        // so a hung/slow internal host can't tie up the runner.
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) throw new Error(`webhook returned ${res.status}`)
      return `webhook ${res.status}`
    }

    case 'close_conversation': {
      if (!args.contactId) throw new Error('close_conversation needs a contact')
      await mysqlPool.execute(
        "UPDATE conversations SET status = 'closed', updated_at = CURRENT_TIMESTAMP(3) WHERE account_id = ? AND contact_id = ?",
        [args.automation.account_id, args.contactId],
      )
      return 'conversation closed'
    }

    default:
      return `unknown step: ${step.step_type}`
  }
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

/**
 * Pick the conversation a send-type step should use. Prefer the id the
 * webhook handed us (it's the one that just got the inbound message);
 * fall back to the contact's conversation for resumed/wait paths and
 * manual engine POSTs. Throws if none exists — send steps have
 * no meaningful target without a conversation.
 */
async function resolveConversationId(args: ExecuteArgs): Promise<string> {
  const fromCtx = args.context.conversation_id
  if (fromCtx) return fromCtx
  if (!args.contactId) throw new Error('cannot resolve conversation: no contact')
  let conversationId: string | undefined
  try {
    const [rows] = await mysqlPool.execute(
      'SELECT id FROM conversations WHERE account_id = ? AND contact_id = ? LIMIT 1',
      [args.automation.account_id, args.contactId],
    )
    conversationId = (rows as Array<{ id: string }>)[0]?.id
  } catch (error) {
    throw new Error(`conversation lookup failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!conversationId) {
    const prefix = args.triggerEvent === 'tag_added'
      ? 'tag_added automation cannot send'
      : 'cannot send'
    throw new Error(`${prefix}: contact has no existing conversation`)
  }
  return conversationId
}

/** Letter, digit or underscore in any script — the "inside a word" test. */
const WORD_CHAR = '[\\p{L}\\p{N}_]'

/**
 * Whole-word keyword test, behind `match_type: 'word'` (issue #409 — a
 * one-letter keyword under `contains` fires on every message containing
 * that letter, e.g. "k" on "thanks").
 *
 * Deliberately NOT `\b`, which is defined against `[A-Za-z0-9_]` and so
 * breaks two cases that matter for WhatsApp traffic:
 *
 *   - A keyword carrying punctuation: `/\bhi!\b/` demands a word character
 *     after the "!", so it never matches "say hi!".
 *   - Any non-Latin script: every character of "안녕" is a non-word
 *     character to `\b`, so `/\b안녕\b/` matches nothing at all.
 *
 * Unicode-aware lookarounds handle both. Note this really is word-based:
 * it won't find "안녕" inside "안녕하세요", because a language that doesn't
 * delimit words with spaces has no word edge there. That's what `contains`
 * is for, and it stays the default.
 *
 * Exported for direct unit testing of the escaping / boundary edges.
 */
export function matchesWholeWord(
  text: string,
  keyword: string,
  caseSensitive = false,
): boolean {
  if (!keyword) return false
  // The keyword is account-supplied free text, so metacharacters have to
  // be literal — otherwise "(" is an unterminated group and RegExp throws.
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(
    `(?<!${WORD_CHAR})${escaped}(?!${WORD_CHAR})`,
    caseSensitive ? 'u' : 'iu',
  )
  return pattern.test(text)
}

export function triggerMatches(automation: Automation, ctx: AutomationContext | undefined): boolean {
  if (automation.trigger_type === 'keyword_match') {
    const cfg = automation.trigger_config as KeywordMatchTriggerConfig
    if (!cfg?.keywords || cfg.keywords.length === 0) return false
    const text = (ctx?.message_text ?? '').toString()
    if (!text) return false
    if (cfg.match_type === 'word') {
      return cfg.keywords.some((raw) =>
        matchesWholeWord(text, raw, cfg.case_sensitive),
      )
    }
    const haystack = cfg.case_sensitive ? text : text.toLowerCase()
    return cfg.keywords.some((raw) => {
      const k = cfg.case_sensitive ? raw : raw.toLowerCase()
      return cfg.match_type === 'exact' ? haystack === k : haystack.includes(k)
    })
  }

  // Match on the tapped button / list-row id (exact). Lets multi-step
  // menus be chained: automation A sends buttons, automation B fires on
  // the reply id and sends the next step.
  if (automation.trigger_type === 'interactive_reply') {
    const cfg = automation.trigger_config as InteractiveReplyTriggerConfig
    const replyId = ctx?.interactive_reply_id
    if (!replyId || !Array.isArray(cfg?.reply_ids) || cfg.reply_ids.length === 0) {
      return false
    }
    return cfg.reply_ids.includes(replyId)
  }

  if (automation.trigger_type === 'tag_added') {
    const cfg = automation.trigger_config as TagTriggerConfig
    const tagId = ctx?.tag_id
    return Boolean(tagId && cfg?.tag_id && cfg.tag_id === tagId)
  }

  return true
}

async function evaluateCondition(cfg: ConditionStepConfig, args: ExecuteArgs): Promise<boolean> {
  switch (cfg.subject) {
    case 'tag_presence': {
      if (!args.contactId || !cfg.operand) return false
      const [rows] = await mysqlPool.execute(
        'SELECT 1 FROM contact_tags ct INNER JOIN contacts c ON c.id = ct.contact_id WHERE ct.contact_id = ? AND ct.tag_id = ? AND c.account_id = ? LIMIT 1',
        [args.contactId, cfg.operand, args.automation.account_id],
      )
      return (rows as unknown[]).length > 0
    }
    case 'contact_field': {
      if (!args.contactId || !cfg.operand) return false
      // Only accept a simple SQL identifier; values remain parameterized.
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(cfg.operand)) return false
      const [rows] = await mysqlPool.query(
        `SELECT \`${cfg.operand}\` AS condition_value FROM contacts WHERE id = ? AND account_id = ? LIMIT 1`,
        [args.contactId, args.automation.account_id],
      )
      const row = (rows as Array<{ condition_value: unknown }>)[0]
      const value = row?.condition_value
      return value != null && String(value) === String(cfg.value ?? '')
    }
    case 'message_content': {
      const text = (args.context.message_text ?? '').toString()
      return text.toLowerCase().includes((cfg.value ?? '').toLowerCase())
    }
    case 'time_of_day': {
      // operand form "HH:mm-HH:mm" — true if now is within that window.
      // Supports ranges that cross midnight.
      const [from, to] = (cfg.operand ?? '').split('-')
      if (!from || !to) return false
      const now = new Date()
      const mins = now.getHours() * 60 + now.getMinutes()
      const parse = (s: string) => {
        const [h, m] = s.split(':').map(Number)
        return (h || 0) * 60 + (m || 0)
      }
      const f = parse(from)
      const t = parse(to)
      return f <= t ? mins >= f && mins < t : mins >= f || mins < t
    }
    default:
      return false
  }
}

function waitMs(cfg: WaitStepConfig): number {
  const unitMs = cfg.unit === 'days' ? 86_400_000 : cfg.unit === 'hours' ? 3_600_000 : 60_000
  return Math.max(1_000, cfg.amount * unitMs)
}

function interpolate(s: string, args: ExecuteArgs): string {
  return s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    const [ns, prop] = String(key).split('.')
    if (ns === 'message' && prop === 'text') return String(args.context.message_text ?? '')
    if (ns === 'vars' && prop) return String(args.context.vars?.[prop] ?? '')
    return ''
  })
}

async function appendResults(
  logId: string | null,
  newItems: AutomationLogStepResult[],
  status: 'success' | 'partial' | 'failed' | null,
  errorMessage: string | null,
) {
  if (!logId) return
  try {
    const [rows] = await mysqlPool.execute(
      'SELECT steps_executed FROM automation_logs WHERE id = ? LIMIT 1',
      [logId],
    )
    const existing = (rows as Array<{ steps_executed: unknown }>)[0]
    if (!existing) return
    let previous: AutomationLogStepResult[] = []
    try {
      const raw = existing.steps_executed
      previous = (typeof raw === 'string' ? JSON.parse(raw) : raw) as AutomationLogStepResult[]
      if (!Array.isArray(previous)) previous = []
    } catch {
      previous = []
    }
    const fields: string[] = ['steps_executed = ?']
    const values: (string | number | boolean | Date | null)[] = [JSON.stringify([...previous, ...newItems])]
    if (status !== null) { fields.push('status = ?'); values.push(status) }
    if (errorMessage) { fields.push('error_message = ?'); values.push(errorMessage) }
    values.push(logId)
    await mysqlPool.query(`UPDATE automation_logs SET ${fields.join(', ')} WHERE id = ?`, values)
  } catch (err) {
    console.error('[automations] append MySQL log results failed:', err)
  }
}

async function finalizeLog(
  logId: string | null,
  status: 'success' | 'partial' | 'failed',
  errorMessage: string | null,
) {
  if (!logId) return
  try {
    await mysqlPool.execute(
      'UPDATE automation_logs SET status = ?, error_message = ? WHERE id = ?',
      [status, errorMessage, logId],
    )
  } catch (err) {
    console.error('[automations] finalize MySQL log failed:', err)
  }
}

async function markPending(id: string, status: 'done' | 'failed') {
  try {
    await mysqlPool.execute(
      'UPDATE automation_pending_executions SET status = ? WHERE id = ?',
      [status, id],
    )
  } catch (err) {
    console.error('[automations] update MySQL pending execution failed:', err)
  }
}
