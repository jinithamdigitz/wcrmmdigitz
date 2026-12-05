/* eslint-disable @typescript-eslint/no-require-imports */

const assert = require('node:assert/strict')
const test = require('node:test')
const {
  BASELINE_NAME,
  BASELINE_FROM,
  BASELINE_THROUGH,
  HISTORY_STATUS,
  postconditionIds,
  postconditionsChecksum,
  validateBaselineRecord,
  classifyMigrations,
} = require('./migration-baseline-core')

const migrationChecksum = 'a'.repeat(64)

function baselineRow(overrides = {}) {
  return {
    baseline_name: BASELINE_NAME,
    covered_from: BASELINE_FROM,
    covered_through: BASELINE_THROUGH,
    migration_set_checksum: migrationChecksum,
    postconditions_checksum: postconditionsChecksum(),
    postconditions: JSON.stringify(postconditionIds),
    execution_history: HISTORY_STATUS,
    verified_at_utc: new Date('2026-10-30T06:30:00.000Z'),
    verification_notes: 'Schema/data postconditions verified; historical execution unknown.',
    ...overrides,
  }
}

test('accepts a verified baseline while retaining unknown migration history', () => {
  const result = validateBaselineRecord([baselineRow()], migrationChecksum)

  assert.equal(result.valid, true)
  assert.equal(result.row.execution_history, 'unknown')
})

test('rejects a missing baseline and does not offer legacy SQL for replay', () => {
  const result = validateBaselineRecord([], migrationChecksum)
  const migrations = [
    '001_initial_schema.sql',
    '044_auth_action_tokens.sql',
    '045_broadcast_delivery_claims.sql',
    '049_future_change.sql',
  ]
  const classification = classifyMigrations({
    migrations,
    recordedNames: new Set(['045_broadcast_delivery_claims.sql']),
    baselineValid: false,
    hasApplicationSchema: true,
  })

  assert.equal(result.valid, false)
  assert.match(result.error, /missing/i)
  assert.equal(classification.baselineRequired, true)
  assert.deepEqual(classification.pending, ['049_future_change.sql'])
  assert.deepEqual(classification.baselineCovered, [
    '001_initial_schema.sql',
    '044_auth_action_tokens.sql',
  ])
})

test('rejects a migration-set checksum mismatch', () => {
  const result = validateBaselineRecord([baselineRow()], 'b'.repeat(64))

  assert.equal(result.valid, false)
  assert.match(result.error, /checksum/i)
})

test('reports only unrecorded post-baseline migrations as pending', () => {
  const migrations = [
    '001_initial_schema.sql',
    '044_auth_action_tokens.sql',
    '045_broadcast_delivery_claims.sql',
    '046_broadcast_delivery_claim_repair.sql',
    '047_flow_runs_active_contact_guard_repair.sql',
    '048_message_reply_schema_repair.sql',
    '049_future_change.sql',
  ]
  const classification = classifyMigrations({
    migrations,
    recordedNames: new Set(migrations.slice(2, 6)),
    baselineValid: true,
    hasApplicationSchema: true,
  })

  assert.deepEqual(classification.baselineCovered, migrations.slice(0, 2))
  assert.deepEqual(classification.pending, ['049_future_change.sql'])
  assert.equal(classification.baselineRequired, false)
})
