/* eslint-disable @typescript-eslint/no-require-imports */

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const BASELINE_NAME = 'legacy-schema-001-044'
const BASELINE_FROM = '001'
const BASELINE_THROUGH = '044'
const HISTORY_STATUS = 'unknown'
const migration017Order = [
  '017_account_sharing.sql',
  '017_account_sharing_profiles.sql',
  '017_account_sharing_domain_columns.sql',
  '017_account_sharing_backfill.sql',
]

const applicationTables = [
  'account_invitations',
  'accounts',
  'ai_configs',
  'ai_knowledge_chunks',
  'ai_knowledge_documents',
  'ai_usage_log',
  'api_keys',
  'auth_action_tokens',
  'auth_email_changes',
  'auth_sessions',
  'automation_logs',
  'automation_pending_executions',
  'automation_steps',
  'automations',
  'broadcast_recipients',
  'broadcasts',
  'contact_custom_values',
  'contact_notes',
  'contact_tags',
  'contacts',
  'conversations',
  'custom_fields',
  'deals',
  'flow_nodes',
  'flow_run_events',
  'flow_runs',
  'flows',
  'member_presence',
  'message_reactions',
  'message_templates',
  'messages',
  'notifications',
  'pipeline_stages',
  'pipelines',
  'profiles',
  'quick_replies',
  'storage_buckets',
  'tags',
  'users',
  'webhook_endpoints',
  'whatsapp_config',
]

const requiredColumns = [
  'deals.assigned_to',
  'broadcast_recipients.whatsapp_message_id',
  'broadcast_recipients.whatsapp_message_id_unique',
  'profiles.beta_features',
  'messages.reply_to_message_id',
  'messages.interactive_reply_id',
  'messages.media_type',
  'messages.error_code',
  'messages.error_title',
  'messages.error_details',
  'message_templates.sample_values',
  'message_templates.meta_template_id',
  'message_templates.rejection_reason',
  'message_templates.quality_score',
  'message_templates.header_handle',
  'message_templates.header_media_url',
  'message_templates.submission_error',
  'message_templates.last_submitted_at',
  'whatsapp_config.registered_at',
  'whatsapp_config.subscribed_apps_at',
  'whatsapp_config.mirror_inbound_media',
  'accounts.default_currency',
  'contacts.wa_user_id',
  'contacts.wa_parent_user_id',
  'contacts.wa_username',
  'contacts.phone_normalized',
  'broadcasts.delivery_locked_at',
]

const requiredIndexes = [
  'deals.idx_deals_assigned_to',
  'broadcast_recipients.idx_broadcast_recipients_wamid',
  'broadcast_recipients.idx_broadcast_recipients_broadcast_status',
  'message_templates.message_templates_user_name_language_key',
  'whatsapp_config.uq_whatsapp_config_phone_number_id',
  'messages.idx_messages_conversation_message_id',
  'contacts.idx_contacts_account_wa_user_id',
  'contacts.idx_contacts_account_phone_normalized',
  'conversations.idx_conversations_account_contact',
  'automations.idx_automations_account_active_trigger',
  'flows.idx_flows_account_active',
]

const requiredChecks = [
  'deals.deals_status_check',
  'message_templates.chk_message_templates_status_meta',
  'flow_nodes.chk_flow_nodes_type',
]

const requiredRoutines = [
  '_bcast_bump',
  'recompute_broadcast_counts',
  'increment_automation_execution_count',
  'increment_flow_execution_count',
]

const requiredBroadcastTriggers = [
  'trg_broadcast_recipients_after_insert',
  'trg_broadcast_recipients_after_update',
  'trg_broadcast_recipients_after_delete',
]

const postconditionIds = [
  ...applicationTables.map((table) => `table:${table}`),
  ...requiredColumns.map((column) => `column:${column}`),
  ...requiredIndexes.map((index) => `index:${index}`),
  'index:messages.reply_to_message_id-leading',
  ...requiredChecks.map((constraint) => `check:${constraint}`),
  ...requiredRoutines.map((routine) => `routine:${routine}`),
  ...requiredBroadcastTriggers.map((trigger) => `trigger:${trigger}`),
  'data:deal-status-values',
  'data:message-template-values',
  'data:storage-bucket-settings',
  'data:account-ownership',
  'data:broadcast-counters',
]

function isBaselineMigration(name) {
  const number = Number(String(name).slice(0, 3))
  return Number.isInteger(number) && number >= Number(BASELINE_FROM) && number <= Number(BASELINE_THROUGH)
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex')
}

function migrationSetChecksum(migrationsDir, migrations) {
  const manifest = migrations
    .filter(isBaselineMigration)
    .sort((a, b) => {
      const numberA = Number(a.slice(0, 3))
      const numberB = Number(b.slice(0, 3))
      if (numberA !== numberB) return numberA - numberB
      if (numberA === 17) return migration017Order.indexOf(a) - migration017Order.indexOf(b)
      return a.localeCompare(b)
    })
    .map((name) => {
      const contents = fs.readFileSync(path.join(migrationsDir, name), 'utf8')
      const checksum = sha256(contents.replace(/\r\n?/g, '\n'))
      return `${name}\0${checksum}\n`
    })
    .join('')
  if (!manifest) throw new Error('No migration files exist in the 001–044 baseline range')
  return sha256(manifest)
}

function postconditionsChecksum(ids = postconditionIds) {
  return sha256(canonicalJson(ids))
}

function parsePostconditions(value) {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return null
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function validateBaselineRecord(rows, expectedMigrationChecksum) {
  if (!rows.length) return { valid: false, error: 'Schema baseline is missing' }
  if (rows.length !== 1) return { valid: false, error: 'Schema baseline has duplicate records' }

  const row = rows[0]
  const postconditions = parsePostconditions(row.postconditions)
  const checksValid =
    postconditions !== null &&
    canonicalJson(postconditions) === canonicalJson(postconditionIds) &&
    row.postconditions_checksum === postconditionsChecksum(postconditions)

  if (
    row.baseline_name !== BASELINE_NAME ||
    row.covered_from !== BASELINE_FROM ||
    row.covered_through !== BASELINE_THROUGH ||
    row.execution_history !== HISTORY_STATUS ||
    !row.verified_at_utc ||
    !String(row.verification_notes || '').trim() ||
    row.migration_set_checksum !== expectedMigrationChecksum ||
    !checksValid
  ) {
    return { valid: false, error: 'Schema baseline metadata or checksum does not match this release' }
  }

  return { valid: true, row, postconditions }
}

function classifyMigrations({
  migrations,
  recordedNames,
  baselineValid,
  hasApplicationSchema,
}) {
  const baselineCovered = hasApplicationSchema ? migrations.filter(isBaselineMigration) : []
  const executableMigrations = hasApplicationSchema
    ? migrations.filter((name) => !isBaselineMigration(name))
    : migrations
  const pending = executableMigrations.filter((name) => !recordedNames.has(name))

  return {
    baselineCovered,
    pending,
    baselineRequired: hasApplicationSchema && !baselineValid,
  }
}

async function verifyBaselinePostconditions(connection) {
  const failures = []
  const passed = []
  const check = async (id, sql, params = [], isSatisfied = (value) => value === 1) => {
    const [rows] = await connection.execute(sql, params)
    if (!isSatisfied(Number(rows[0]?.n))) failures.push(id)
    else passed.push(id)
  }
  const count = async (sql, params = []) => {
    const [rows] = await connection.execute(sql, params)
    return Number(rows[0]?.n || 0)
  }

  for (const table of applicationTables) {
    await check(
      `table:${table}`,
      `SELECT COUNT(*) AS n FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND TABLE_TYPE = 'BASE TABLE'`,
      [table]
    )
  }
  for (const item of requiredColumns) {
    const [table, column] = item.split('.')
    await check(
      `column:${item}`,
      `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    )
  }
  for (const item of requiredIndexes) {
    const [table, index] = item.split('.')
    await check(
      `index:${item}`,
      `SELECT COUNT(*) AS n FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
      [table, index],
      (value) => value > 0
    )
  }
  await check(
    'index:messages.reply_to_message_id-leading',
    `SELECT COUNT(*) AS n FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
       AND COLUMN_NAME = ? AND SEQ_IN_INDEX = 1`,
    ['messages', 'reply_to_message_id'],
    (value) => value > 0
  )
  for (const constraint of requiredChecks) {
    const dot = constraint.indexOf('.')
    const table = constraint.slice(0, dot)
    const name = constraint.slice(dot + 1)
    await check(
      `check:${constraint}`,
      `SELECT COUNT(*) AS n FROM information_schema.TABLE_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ?
         AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'CHECK'`,
      [table, name]
    )
  }
  for (const routine of requiredRoutines) {
    await check(
      `routine:${routine}`,
      `SELECT COUNT(*) AS n FROM information_schema.ROUTINES
       WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_NAME = ?`,
      [routine]
    )
  }
  for (const trigger of requiredBroadcastTriggers) {
    await check(
      `trigger:${trigger}`,
      `SELECT COUNT(*) AS n FROM information_schema.TRIGGERS
       WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME = ?`,
      [trigger]
    )
  }

  const invalidDeals = await count(
    "SELECT COUNT(*) AS n FROM deals WHERE status IS NULL OR status NOT IN ('open', 'won', 'lost')"
  )
  if (invalidDeals) failures.push('data:deal-status-values')
  else passed.push('data:deal-status-values')

  const invalidTemplates = await count(
    `SELECT COUNT(*) AS n FROM message_templates
     WHERE status NOT IN ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED',
       'DISABLED', 'IN_APPEAL', 'PENDING_DELETION')
       OR (quality_score IS NOT NULL AND quality_score NOT IN ('GREEN', 'YELLOW', 'RED'))
       OR (buttons IS NOT NULL AND (JSON_TYPE(buttons) <> 'ARRAY' OR JSON_LENGTH(buttons) > 10))`
  )
  if (invalidTemplates) failures.push('data:message-template-values')
  else passed.push('data:message-template-values')

  const expectedBuckets = {
    avatars: {
      name: 'avatars',
      isPublic: 1,
      size: 2097152,
      types: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    },
    'flow-media': {
      name: 'flow-media',
      isPublic: 1,
      size: 16777216,
      types: [
        'image/png',
        'image/jpeg',
        'image/webp',
        'video/mp4',
        'video/3gpp',
        'application/pdf',
        'application/vnd.ms-powerpoint',
        'application/msword',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain',
      ],
    },
  }
  const [bucketRows] = await connection.execute(
    `SELECT id, name, is_public, file_size_limit, allowed_mime_types
     FROM storage_buckets WHERE id IN ('avatars', 'flow-media')`
  )
  const bucketsValid = Object.entries(expectedBuckets).every(([id, expected]) => {
    const row = bucketRows.find((candidate) => candidate.id === id)
    if (!row) return false
    let types
    try {
      types = Array.isArray(row.allowed_mime_types)
        ? row.allowed_mime_types
        : JSON.parse(row.allowed_mime_types)
    } catch {
      return false
    }
    return row.name === expected.name &&
      Number(row.is_public) === expected.isPublic &&
      Number(row.file_size_limit) === expected.size &&
      canonicalJson([...types].sort()) === canonicalJson([...expected.types].sort())
  })
  if (!bucketsValid) failures.push('data:storage-bucket-settings')
  else passed.push('data:storage-bucket-settings')

  const ownershipChecks = [
    `SELECT COUNT(*) AS n FROM profiles p
     LEFT JOIN accounts a ON a.id = p.account_id
     WHERE p.account_id IS NULL OR a.id IS NULL`,
    `SELECT COUNT(*) AS n FROM profiles p
     JOIN accounts a ON a.id = p.account_id
     WHERE p.account_role = 'owner' AND p.user_id <> a.owner_user_id`,
    `SELECT COUNT(*) AS n FROM accounts a
     LEFT JOIN profiles p ON p.user_id = a.owner_user_id AND p.account_id = a.id
     WHERE p.user_id IS NULL`,
    ...[
      'contacts',
      'tags',
      'custom_fields',
      'contact_notes',
      'conversations',
      'whatsapp_config',
      'message_templates',
      'pipelines',
      'deals',
      'broadcasts',
      'automations',
      'automation_logs',
      'automation_pending_executions',
      'flows',
      'flow_runs',
    ].map((table) => `SELECT COUNT(*) AS n FROM \`${table}\` WHERE account_id IS NULL`),
  ]
  let ownershipValid = true
  for (const sql of ownershipChecks) {
    if (await count(sql)) ownershipValid = false
  }
  if (!ownershipValid) failures.push('data:account-ownership')
  else passed.push('data:account-ownership')

  const counterDrift = await count(
    `SELECT COUNT(*) AS n
     FROM broadcasts b
     LEFT JOIN (
       SELECT broadcast_id,
         SUM(status IN ('sent', 'delivered', 'read', 'replied')) sent_count,
         SUM(status IN ('delivered', 'read', 'replied')) delivered_count,
         SUM(status IN ('read', 'replied')) read_count,
         SUM(status = 'replied') replied_count,
         SUM(status = 'failed') failed_count
       FROM broadcast_recipients GROUP BY broadcast_id
     ) r ON r.broadcast_id = b.id
     WHERE b.sent_count <> COALESCE(r.sent_count, 0)
       OR b.delivered_count <> COALESCE(r.delivered_count, 0)
       OR b.read_count <> COALESCE(r.read_count, 0)
       OR b.replied_count <> COALESCE(r.replied_count, 0)
       OR b.failed_count <> COALESCE(r.failed_count, 0)`
  )
  if (counterDrift) failures.push('data:broadcast-counters')
  else passed.push('data:broadcast-counters')

  return { failures, passed }
}

module.exports = {
  BASELINE_NAME,
  BASELINE_FROM,
  BASELINE_THROUGH,
  HISTORY_STATUS,
  applicationTables,
  postconditionIds,
  postconditionsChecksum,
  migrationSetChecksum,
  isBaselineMigration,
  validateBaselineRecord,
  classifyMigrations,
  verifyBaselinePostconditions,
}
