import { NextResponse } from 'next/server'
import pool from '@/lib/db/mysql'
import { requireRole, toErrorResponse } from '@/lib/auth/mysql-account'
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit'

type Params = { params: Promise<{ conversationId: string }> }

/**
 * POST /api/ai/autoreply/[conversationId]  (agent+)
 *
 * Toggle the AI auto-reply bot for one conversation from the inbox — the
 * "Take over" / "Resume AI" banner.
 *
 * Body: { paused: boolean, assign_to_me?: boolean }
 *   - paused: true  → pause the bot here (a human is taking over). When
 *                     `assign_to_me` is set, also assign the thread to the
 *                     caller (the usual "Take over" flow). Assignment
 *                     fires the `on_conversation_assigned` trigger.
 *   - paused: false → hand the thread back to the bot: clear the pause,
 *                     reset the per-conversation reply count so it gets
 *                     fresh slots, and clear the handoff note. If the
 *                     caller currently owns the thread, unassign it too so
 *                     the bot isn't blocked by the "human owns this" gate.
 *
 * Reads and writes use the MySQL session's account id, so a conversation
 * outside the caller's account simply isn't found (404).
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { accountId, userId } = await requireRole('agent')

    // Reuse the send bucket: this is a cheap per-user inbox action and
    // toggling it in a tight loop has no legitimate use.
    const limit = checkRateLimit(`ai-takeover:${userId}`, RATE_LIMITS.send)
    if (!limit.success) return rateLimitResponse(limit)

    const { conversationId } = await params
    const body = await request.json().catch(() => null)
    if (!body || typeof body.paused !== 'boolean') {
      return NextResponse.json(
        { error: 'paused (boolean) is required' },
        { status: 400 }
      )
    }
    const paused = body.paused as boolean
    const assignToMe = body.assign_to_me === true

    // Confirm the conversation is in the caller's account before writing.
    let conversationExists: boolean
    try {
      const [rows] = await pool.execute(
        'SELECT id FROM conversations WHERE id = ? AND account_id = ? LIMIT 1',
        [conversationId, accountId]
      )
      conversationExists = (rows as Array<{ id: string }>).length > 0
    } catch (error) {
      console.error('[ai/autoreply] MySQL conversation lookup error:', error)
      return NextResponse.json(
        { error: 'Failed to load conversation' },
        { status: 500 }
      )
    }
    if (!conversationExists) {
      return NextResponse.json(
        { error: 'Conversation not found' },
        { status: 404 }
      )
    }

    let query = 'UPDATE conversations SET ai_autoreply_disabled = ?'
    const values: (string | number | null)[] = [paused ? 1 : 0]
    if (paused) {
      if (assignToMe) {
        query += ', assigned_agent_id = ?'
        values.push(userId)
      }
    } else {
      // Resuming hands the thread *back to the bot*. Clear the pause and
      // the handoff note, and — crucially — release ANY assignment, not
      // just the caller's own: the auto-reply eligibility gate stands
      // down whenever a human is assigned, so leaving a stale assignee
      // (e.g. the agent a prior handoff routed to) would silently keep
      // the bot muted and make "Resume AI" a no-op. This is the explicit
      // choice to let the bot own the thread again.
      query += ', assigned_agent_id = NULL'
      // Give the bot a fresh reply budget on this thread. This is a
      // deliberate, manual, rate-limited action (not automatable), so it
      // can't be used to bypass the per-conversation cap at scale — it's
      // a human choosing to re-engage the assistant.
      query += ', ai_reply_count = 0, ai_handoff_summary = NULL'
    }
    query += ' WHERE id = ? AND account_id = ?'
    values.push(conversationId, accountId)
    try {
      await pool.execute(query, values)
    } catch (error) {
      console.error('[ai/autoreply] MySQL update error:', error)
      return NextResponse.json(
        { error: 'Failed to update conversation' },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true, paused })
  } catch (err) {
    return toErrorResponse(err)
  }
}
