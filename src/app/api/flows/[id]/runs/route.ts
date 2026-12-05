import { NextResponse } from 'next/server'
import type { RowDataPacket } from 'mysql2'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/mysql-account'
import pool from '@/lib/db/mysql'

interface FlowRow extends RowDataPacket {
  id: string
  name: string
}

interface FlowRunRow extends RowDataPacket {
  id: string
  status: string
  current_node_key: string | null
  started_at: string
  last_advanced_at: string | null
  ended_at: string | null
  end_reason: string | null
  vars: string | null
  reprompt_count: number
  contact_id: string | null
  contact_name: string | null
  contact_phone: string | null
}

/**
 * GET /api/flows/[id]/runs
 *
 * Newest-first list of flow runs for a single flow, with the latest
 * event timeline embedded for each. Used by the run-history viewer
 * page (`/flows/[id]/runs`) to give the owner end-to-end visibility
 * into what the bot did with each customer.
 *
 * RLS does the ownership check (flow_runs has a `user_id` policy);
 * we also gate on the per-account beta flag so the route 404s for
 * non-beta accounts matching the rest of /api/flows.
 *
 * Limited to the 50 most recent runs. Pagination can come later;
 * the dashboard surface here is for debugging, not heavy querying.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params

  let accountId: string
  try {
    accountId = (await getCurrentAccount()).accountId
  } catch (err) {
    return toErrorResponse(err)
  }

  const [flowRows] = await pool.execute<FlowRow[]>(
    'SELECT id, name FROM flows WHERE id = ? AND account_id = ? LIMIT 1',
    [id, accountId],
  )
  const flow = flowRows[0]
  if (!flow) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const [runRows] = await pool.execute<FlowRunRow[]>(
    `SELECT fr.id, fr.status, fr.current_node_key, fr.started_at,
            fr.last_advanced_at, fr.ended_at, fr.end_reason, fr.vars,
            fr.reprompt_count, c.id AS contact_id, c.name AS contact_name,
            c.phone AS contact_phone
     FROM flow_runs fr
     LEFT JOIN contacts c ON c.id = fr.contact_id AND c.account_id = ?
     JOIN flows f ON f.id = fr.flow_id AND f.account_id = ?
     WHERE fr.flow_id = ?
     ORDER BY fr.started_at DESC LIMIT 50`,
    [accountId, accountId, id],
  )
  const runs = runRows.map((r) => ({
    ...r,
    contact: r.contact_id
      ? { id: r.contact_id, name: r.contact_name, phone: r.contact_phone }
      : null,
  }))
  const runIds = runs.map((r) => r.id)
  let events: Array<{
    flow_run_id: string
    event_type: string
    node_key: string | null
    payload: Record<string, unknown>
    created_at: string
  }> = []
  if (runIds.length > 0) {
    const placeholders = runIds.map(() => '?').join(',')
    try {
      const [eventRows] = await pool.execute(
        `SELECT e.flow_run_id, e.event_type, e.node_key, e.payload, e.created_at
         FROM flow_run_events e
         JOIN flow_runs fr ON fr.id = e.flow_run_id
         JOIN flows f ON f.id = fr.flow_id AND f.account_id = ?
         WHERE e.flow_run_id IN (${placeholders})
         ORDER BY e.created_at ASC`,
        [accountId, ...runIds],
      )
      events = eventRows as typeof events
    } catch (error) {
      console.error('[flows-runs] events fetch failed:', error)
    }
  }

  return NextResponse.json({
    flow,
    runs: runs ?? [],
    events,
  })
}
