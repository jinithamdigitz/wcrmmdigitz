import { randomUUID, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { mysqlAdmin } from '@/lib/flows/admin-client'
import { resolveFallbackPolicy } from '@/lib/flows/fallback'

/**
 * Sweep abandoned active flow runs.
 *
 * Reads each active run's parent-flow `fallback_policy.on_timeout_hours`
 * to compute the staleness cutoff (default 24h), then marks any run
 * past its cutoff as `timed_out`. Writes a matching `flow_run_events`
 * row for the audit trail.
 *
 * Without this sweep, a customer who abandons a flow mid-conversation
 * keeps a row in `idx_one_active_run_per_contact` (the partial unique
 * index on `flow_runs WHERE status='active'`) forever — blocking any
 * new triggers for them. The cron is therefore not optional.
 *
 * Auth: re-uses `AUTOMATION_CRON_SECRET` so operators only have one
 * secret to provision. The two endpoints (`/api/automations/cron`
 * and this one) are independent operations; we keep them on separate
 * URLs so one failing doesn't block the other.
 *
 * Hosting: hit on a schedule (Vercel Cron / GitHub Actions / external
 * pinger). A 5-minute interval is more than enough for a 24h timeout
 * default; once per hour would also be acceptable for low-volume
 * tenants.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  // Constant-time compare so an attacker who can hit the endpoint
  // can't recover the secret byte-by-byte from response-time deltas.
  // Length pre-check is required by timingSafeEqual (throws otherwise)
  // and leaks only the length itself, which isn't sensitive.
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = mysqlAdmin()
  const now = new Date()

  // The MySQL admin adapter does not support Supabase-style
  // relationship selections, so load runs and parent policies separately.
  const { data: runs, error } = await admin
    .from('flow_runs')
    .select('id, flow_id, account_id, user_id, contact_id, last_advanced_at')
    .eq('status', 'active')

  if (error) {
    console.error('[flows-cron] active-run scan failed:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!runs?.length) return NextResponse.json({ swept: 0 })

  const flowIds = [
    ...new Set((runs as { flow_id: string }[]).map((run) => run.flow_id)),
  ]
  const { data: flows, error: flowError } = await admin
    .from('flows')
    .select('id, account_id, fallback_policy')
    .in('id', flowIds)
  if (flowError) {
    console.error('[flows-cron] fallback-policy lookup failed:', flowError.message)
    return NextResponse.json({ error: flowError.message }, { status: 500 })
  }

  type FlowPolicyRow = {
    id: string
    account_id: string
    fallback_policy: unknown
  }
  const policies = new Map(
    ((flows ?? []) as FlowPolicyRow[]).map((flow) => [
      `${flow.account_id}:${flow.id}`,
      flow.fallback_policy,
    ]),
  )

  type Row = {
    id: string
    flow_id: string
    account_id: string
    user_id: string
    contact_id: string | null
    last_advanced_at: string
  }

  let swept = 0
  for (const r of runs as Row[]) {
    const policy = resolveFallbackPolicy(
      policies.get(`${r.account_id}:${r.flow_id}`) ?? null,
    )
    const lastAdvanced = new Date(r.last_advanced_at)
    const ageHours = (now.getTime() - lastAdvanced.getTime()) / (1000 * 60 * 60)
    if (ageHours < policy.on_timeout_hours) continue

    // Mark timed_out — guarded by the precondition `status='active'`
    // so concurrent advance from a late inbound doesn't overwrite a
    // legitimate update.
    const { data: updateResult, error: updateError } = await admin
      .from('flow_runs')
      .update({
        status: 'timed_out',
        ended_at: now.toISOString(),
        end_reason: 'stale_sweep',
      })
      .eq('id', r.id)
      .eq('account_id', r.account_id)
      .eq('status', 'active')

    if (updateError) {
      console.error('[flows-cron] timeout update failed:', updateError.message)
      return NextResponse.json({ error: updateError.message }, { status: 500 })
    }

    const affectedRows =
      typeof updateResult === 'object' &&
      updateResult !== null &&
      'affectedRows' in updateResult &&
      typeof updateResult.affectedRows === 'number'
        ? updateResult.affectedRows
        : 0
    if (affectedRows > 0) {
      swept += 1
      const { error: eventError } = await admin.from('flow_run_events').insert({
        id: randomUUID(),
        flow_run_id: r.id,
        event_type: 'timeout',
        payload: {
          age_hours: Math.round(ageHours * 10) / 10,
          policy_hours: policy.on_timeout_hours,
        },
      })
      if (eventError) {
        console.error('[flows-cron] timeout event insert failed:', eventError.message)
        return NextResponse.json(
          {
            error: 'Flow run timed out, but its audit event could not be recorded',
            swept,
          },
          { status: 500 },
        )
      }
    }
  }

  return NextResponse.json({ swept })
}
