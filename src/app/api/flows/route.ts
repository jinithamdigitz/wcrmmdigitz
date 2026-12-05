import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/mysql-account'
import { mysqlAdmin } from '@/lib/flows/admin-client'
import { getFlowTemplate } from '@/lib/flows/templates'
import { DEFAULT_FALLBACK_POLICY } from '@/lib/flows/types'

/**
 * GET /api/flows — list the caller's flows.
 * POST /api/flows — create a new (draft) flow.
 *
 * Available to every authenticated user. The previous per-account
 * beta gate was removed when Flows went to soft-GA; the UI still
 * shows a "Beta" label so users know the surface is young, but the
 * routes themselves are open.
 */

export async function GET() {
  let accountId: string
  let supabase: ReturnType<typeof mysqlAdmin>
  try {
    const ctx = await getCurrentAccount()
    accountId = ctx.accountId
    supabase = ctx.supabase
  } catch (err) {
    return toErrorResponse(err)
  }

  const { data, error } = await supabase
    .from('flows')
    .select('*')
    .eq('account_id', accountId)
    .order('created_at', { ascending: false })
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ flows: data ?? [] })
}

export async function POST(request: Request) {
  // Creating a flow is a write — the RLS flows_insert policy requires
  // `agent`, but this route inserts via the service-role client which
  // bypasses RLS, so the role must be enforced here.
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }
  const { userId, accountId } = ctx

  const body = (await request.json().catch(() => null)) as
    | {
        name?: string
        description?: string | null
        trigger_type?: 'keyword' | 'first_inbound_message' | 'manual'
        trigger_config?: Record<string, unknown>
        /**
         * If set, clone the matching template's name + trigger +
         * entry_node_id + nodes[] into a fresh draft for this user.
         * `name` from the body overrides the template default if
         * provided.
         */
        template_slug?: string
      }
    | null
  if (!body) {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const admin = mysqlAdmin()

  // -------- Template clone path --------
  if (body.template_slug) {
    const template = getFlowTemplate(body.template_slug)
    if (!template) {
      return NextResponse.json(
        { error: `Unknown template_slug "${body.template_slug}"` },
        { status: 400 },
      )
    }
    const flowId = randomUUID()
    const { error: flowErr } = await admin
      .from('flows')
      .insert({
        id: flowId,
        user_id: userId,
        account_id: accountId,
        name: body.name?.trim() || template.name,
        description: template.description,
        status: 'draft',
        trigger_type: template.trigger_type,
        trigger_config: template.trigger_config,
        entry_node_id: template.entry_node_id,
        fallback_policy: DEFAULT_FALLBACK_POLICY,
      })
    if (flowErr) {
      return NextResponse.json(
        { error: flowErr.message },
        { status: 500 },
      )
    }
    const { data: flow, error: flowReadErr } = await admin
      .from('flows')
      .select()
      .eq('id', flowId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (flowReadErr || !flow) {
      return NextResponse.json(
        { error: flowReadErr?.message ?? 'Created flow could not be loaded' },
        { status: 500 },
      )
    }
    if (template.nodes.length > 0) {
      const { error: nodesErr } = await admin.from('flow_nodes').insert(
        template.nodes.map((n) => ({
          id: randomUUID(),
          flow_id: flow.id,
          node_key: n.node_key,
          node_type: n.node_type,
          config: n.config,
        })),
      )
      if (nodesErr) {
        // Roll back the parent flow so a half-cloned template doesn't
        // sit as an empty draft. CASCADE on flow_id removes the
        // (probably zero) nodes too.
        await admin
          .from('flows')
          .delete()
          .eq('id', flow.id)
          .eq('account_id', accountId)
        return NextResponse.json(
          { error: nodesErr.message },
          { status: 500 },
        )
      }
    }
    return NextResponse.json({ flow }, { status: 201 })
  }

  // -------- Plain (empty) create path --------
  if (!body.name?.trim()) {
    return NextResponse.json({ error: 'name is required' }, { status: 400 })
  }
  const trigger_type = body.trigger_type ?? 'keyword'
  const flowId = randomUUID()

  const { error: insertErr } = await admin
    .from('flows')
    .insert({
      id: flowId,
      user_id: userId,
      account_id: accountId,
      name: body.name.trim(),
      description: body.description ?? null,
      status: 'draft',
      trigger_type,
      trigger_config: body.trigger_config ?? {},
      fallback_policy: DEFAULT_FALLBACK_POLICY,
    })
  if (insertErr) {
    return NextResponse.json(
      { error: insertErr.message },
      { status: 500 },
    )
  }
  const { data, error: readErr } = await admin
    .from('flows')
    .select()
    .eq('id', flowId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (readErr || !data) {
    return NextResponse.json(
      { error: readErr?.message ?? 'Created flow could not be loaded' },
      { status: 500 },
    )
  }
  return NextResponse.json({ flow: data }, { status: 201 })
}
