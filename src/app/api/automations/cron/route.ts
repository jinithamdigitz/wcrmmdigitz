import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import mysqlPool from '@/lib/db/mysql'
import { resumePendingExecution } from '@/lib/automations/engine'
import type { AutomationContext } from '@/lib/automations/engine'

/**
 * Drain due `automation_pending_executions` rows. Meant to be hit
 * on a schedule (Vercel Cron / external pinger) — requires a shared
 * secret via the `x-cron-secret` header to match
 * `AUTOMATION_CRON_SECRET`.
 *
 * The claim step (status = 'running') serves as a simple lock so
 * overlapping invocations don't double-process rows. Best-effort
 * only; expensive SELECT ... FOR UPDATE is avoided in favor of a
 * two-step UPDATE-by-id.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let due: Array<{
    id: string
    automation_id: string
    account_id: string
    user_id: string
    contact_id: string | null
    log_id: string | null
    parent_step_id: string | null
    branch: 'yes' | 'no' | null
    next_step_position: number
    context: AutomationContext | string
  }>
  try {
    const [rows] = await mysqlPool.execute(
      `SELECT id, automation_id, account_id, user_id, contact_id, log_id,
              parent_step_id, branch, next_step_position, context
       FROM automation_pending_executions
       WHERE status = 'pending' AND run_at <= CURRENT_TIMESTAMP(3)
       ORDER BY run_at ASC LIMIT 50`,
    )
    due = rows as typeof due
  } catch (err) {
    console.error('[automations/cron] MySQL queue lookup failed:', err)
    return NextResponse.json({ error: 'Could not load pending executions' }, { status: 500 })
  }
  if (due.length === 0) return NextResponse.json({ processed: 0 })

  let processed = 0
  for (const row of due) {
    let claimResult: { affectedRows?: number }
    try {
      const [result] = await mysqlPool.execute(
        `UPDATE automation_pending_executions SET status = 'running'
         WHERE id = ? AND status = 'pending' AND run_at <= CURRENT_TIMESTAMP(3)`,
        [row.id],
      )
      claimResult = result as { affectedRows?: number }
    } catch (err) {
      console.error('[automations/cron] MySQL claim failed:', row.id, err)
      continue
    }
    if (!claimResult.affectedRows) continue

    await resumePendingExecution({
      id: row.id as string,
      automation_id: row.automation_id as string,
      // account_id is NOT NULL on automation_pending_executions
      // post-017; the engine uses it for tenant-scoped lookups.
      account_id: row.account_id as string,
      user_id: row.user_id as string,
      contact_id: (row.contact_id as string | null) ?? null,
      log_id: (row.log_id as string | null) ?? null,
      parent_step_id: (row.parent_step_id as string | null) ?? null,
      branch: (row.branch as 'yes' | 'no' | null) ?? null,
      next_step_position: row.next_step_position as number,
      context: (typeof row.context === 'string' ? JSON.parse(row.context) : row.context) ?? {},
    })
    processed++
  }

  return NextResponse.json({ processed })
}
