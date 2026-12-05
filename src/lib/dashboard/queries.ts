import {
  daysAgoStart,
  DOW_SHORT_MON_FIRST,
  lastNDayKeys,
  localDayKey,
  mondayIndex,
  startOfLocalDay,
} from './date-utils'
import type {
  ActivityItem,
  ConversationsSeriesPoint,
  MetricsBundle,
  PipelineDonutData,
  PipelineStageSlice,
  ResponseTimeBucket,
  ResponseTimeSummary,
} from './types'
import type { DatabaseClient } from '@/lib/db-client'
import { isRecord, parseFiniteNumber } from '@/lib/type-guards'

// ------------------------------------------------------------
// All client-side aggregation. RLS scopes every query to the
// signed-in user automatically, so we never pass user_id explicitly
// here. Perf is acceptable for the current scale (low thousands of
// messages) — if a tenant's dataset outgrows this, we'd migrate the
// heavy aggregations to SQL RPCs. Noted in the PR.
// ------------------------------------------------------------

type DB = DatabaseClient

function recordRows(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? data.filter(isRecord) : []
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isNullableString(value: unknown): value is string | null {
  return typeof value === 'string' || value === null
}

interface PipelineStageRow {
  id: string
  name: string
  color: string | null
}

interface PipelineDealRow {
  stage_id: string
  value: number | null
}

function isPipelineStageRow(value: unknown): value is PipelineStageRow {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.name) &&
    isNullableString(value.color)
  )
}

function parsePipelineDealRow(value: unknown): PipelineDealRow | null {
  if (!isRecord(value) || !isString(value.stage_id)) return null
  if (value.value === null) return { stage_id: value.stage_id, value: null }

  const parsedValue = parseFiniteNumber(value.value)
  return parsedValue === null
    ? null
    : { stage_id: value.stage_id, value: parsedValue }
}

function relationRecord(value: unknown): Record<string, unknown> | null {
  const candidate = Array.isArray(value) ? value.find(isRecord) : value
  return isRecord(candidate) ? candidate : null
}

// --- 1. Metric cards ---------------------------------------------------

export async function loadMetrics(db: DB): Promise<MetricsBundle> {
  const todayStart = startOfLocalDay().toISOString()
  const yesterdayStart = daysAgoStart(1).toISOString()

  const [
    openConvCur,
    newConvToday,
    newConvYesterday,
    newContactsToday,
    newContactsYesterday,
    openDeals,
    messagesToday,
    messagesYesterday,
  ] = await Promise.all([
    db.from('conversations').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    db
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open')
      .gte('created_at', todayStart),
    db
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open')
      .gte('created_at', yesterdayStart)
      .lt('created_at', todayStart),
    db.from('contacts').select('id', { count: 'exact', head: true }).gte('created_at', todayStart),
    db
      .from('contacts')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', yesterdayStart)
      .lt('created_at', todayStart),
    db.from('deals').select('value, status').eq('status', 'open'),
    db
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_type', 'agent')
      .gte('created_at', todayStart),
    db
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_type', 'agent')
      .gte('created_at', yesterdayStart)
      .lt('created_at', todayStart),
  ])

  const openDealsRows = recordRows(openDeals.data)
  const openDealsValue = openDealsRows.reduce(
    (sum, deal) => sum + (parseFiniteNumber(deal.value) ?? 0),
    0,
  )

  return {
    activeConversations: {
      current: openConvCur.count ?? 0,
      // "vs yesterday" on a current-state count has no clean answer
      // without snapshots — we show the delta in NEW open conversations
      // today vs yesterday. That's the business-meaningful daily signal.
      previous: (newConvToday.count ?? 0) - (newConvYesterday.count ?? 0),
    },
    newContactsToday: {
      current: newContactsToday.count ?? 0,
      previous: newContactsYesterday.count ?? 0,
    },
    openDealsValue,
    openDealsCount: openDealsRows.length,
    messagesSentToday: {
      current: messagesToday.count ?? 0,
      previous: messagesYesterday.count ?? 0,
    },
  }
}

// --- 2. Conversations over time ---------------------------------------

export async function loadConversationsSeries(
  db: DB,
  rangeDays: number,
): Promise<ConversationsSeriesPoint[]> {
  const start = daysAgoStart(rangeDays - 1).toISOString()
  const { data, error } = await db
    .from('messages')
    .select('created_at, sender_type')
    .gte('created_at', start)
    .order('created_at', { ascending: true })
  if (error) throw error

  const keys = lastNDayKeys(rangeDays)
  const buckets = new Map<string, { incoming: number; outgoing: number }>()
  for (const k of keys) buckets.set(k, { incoming: 0, outgoing: 0 })

  for (const row of recordRows(data)) {
    if (!isString(row.created_at) || !isString(row.sender_type)) continue
    const key = localDayKey(row.created_at)
    const bucket = buckets.get(key)
    if (!bucket) continue
    if (row.sender_type === 'customer') bucket.incoming += 1
    else bucket.outgoing += 1 // agent + bot both count as outgoing
  }

  return keys.map((day) => ({ day, ...(buckets.get(day) ?? { incoming: 0, outgoing: 0 }) }))
}

// --- 3. Pipeline donut -------------------------------------------------

export async function loadPipelineDonut(db: DB): Promise<PipelineDonutData> {
  const [stagesRes, dealsRes] = await Promise.all([
    db.from('pipeline_stages').select('id, name, color, pipeline_id, position').order('position'),
    db.from('deals').select('stage_id, value, status').eq('status', 'open'),
  ])

  const stages: PipelineStageRow[] = []
  for (const stage of recordRows(stagesRes.data)) {
    if (isPipelineStageRow(stage)) stages.push(stage)
  }
  const deals: PipelineDealRow[] = []
  for (const deal of recordRows(dealsRes.data)) {
    const parsedDeal = parsePipelineDealRow(deal)
    if (parsedDeal) deals.push(parsedDeal)
  }

  const byStage = new Map<string, { count: number; total: number }>()
  for (const deal of deals) {
    const row = byStage.get(deal.stage_id) ?? { count: 0, total: 0 }
    row.count += 1
    row.total += deal.value ?? 0
    byStage.set(deal.stage_id, row)
  }

  const slices: PipelineStageSlice[] = stages
    .map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color || '#64748b',
      dealCount: byStage.get(s.id)?.count ?? 0,
      totalValue: byStage.get(s.id)?.total ?? 0,
    }))
    // Hide empty stages from the ring (but we'd still show them in the
    // legend if the user wanted a full breakdown — trimming keeps the
    // visual clean for the common case).
    .filter((s) => s.totalValue > 0 || s.dealCount > 0)

  return {
    stages: slices,
    totalValue: slices.reduce((sum, s) => sum + s.totalValue, 0),
  }
}

// --- 4. Response time by day of week ----------------------------------

export async function loadResponseTime(db: DB): Promise<ResponseTimeSummary> {
  // Pull the last 14 days of messages in one shot, then walk per
  // conversation to find each "first inbound" → "first subsequent
  // outbound" pair. 14 days gives us both "this week" + "last week"
  // with enough overlap if the user opens the dashboard late on a
  // Monday.
  const fourteenDaysAgo = daysAgoStart(13).toISOString()
  const { data, error } = await db
    .from('messages')
    .select('conversation_id, sender_type, created_at')
    .gte('created_at', fourteenDaysAgo)
    .order('conversation_id', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error

  const rows = recordRows(data).filter(
    (row) =>
      isString(row.conversation_id) &&
      isString(row.sender_type) &&
      isString(row.created_at),
  )

  // Group per conversation, pair unreplied customer messages with the
  // next outbound message from the agent/bot. A single customer message
  // can only count once (avoids inflating averages if the customer
  // double-messages while the agent takes time to reply).
  interface Sample {
    customerAt: Date
    responseAt: Date
  }
  const samples: Sample[] = []

  let currentConv = ''
  let pendingCustomer: Date | null = null
  for (const row of rows) {
    const conversationId = row.conversation_id as string
    const senderType = row.sender_type as string
    const createdAt = row.created_at as string
    if (conversationId !== currentConv) {
      currentConv = conversationId
      pendingCustomer = null
    }
    const ts = new Date(createdAt)
    if (senderType === 'customer') {
      if (!pendingCustomer) pendingCustomer = ts
    } else if (pendingCustomer) {
      samples.push({ customerAt: pendingCustomer, responseAt: ts })
      pendingCustomer = null
    }
  }

  const now = new Date()
  const thisWeekStart = daysAgoStart(mondayIndex(now))
  const lastWeekStart = daysAgoStart(mondayIndex(now) + 7)

  // Per-day-of-week buckets, averaged over both weeks' worth of data
  // so each bar has more samples to stand on. If a day has no samples
  // its avgMinutes stays null and the chart renders the bar muted.
  const byDow = new Map<number, number[]>()
  for (let i = 0; i < 7; i++) byDow.set(i, [])
  const thisWeekMins: number[] = []
  const lastWeekMins: number[] = []

  for (const s of samples) {
    const diffMin = (s.responseAt.getTime() - s.customerAt.getTime()) / 60_000
    if (diffMin < 0) continue
    const dow = mondayIndex(s.customerAt)
    byDow.get(dow)!.push(diffMin)
    if (s.customerAt >= thisWeekStart) {
      thisWeekMins.push(diffMin)
    } else if (s.customerAt >= lastWeekStart && s.customerAt < thisWeekStart) {
      lastWeekMins.push(diffMin)
    }
  }

  const avg = (arr: number[]) =>
    arr.length === 0 ? null : arr.reduce((a, b) => a + b, 0) / arr.length

  const buckets: ResponseTimeBucket[] = Array.from({ length: 7 }, (_, dow) => {
    const samples = byDow.get(dow) ?? []
    return {
      dow,
      avgMinutes: avg(samples),
      samples: samples.length,
    }
  })

  // Silence unused-label warnings — keep the arrays explicitly named
  // for readability above.
  void DOW_SHORT_MON_FIRST

  return {
    buckets,
    thisWeekAvg: avg(thisWeekMins),
    lastWeekAvg: avg(lastWeekMins),
  }
}

// --- 5. Activity feed --------------------------------------------------

export async function loadActivity(db: DB, limit = 20): Promise<ActivityItem[]> {
  // Pull ~10 from each source (plenty of headroom after merge-sort),
  // then interleave by timestamp. The individual per-table limits
  // keep the payload small; the final limit is enforced after sort.
  const [msgs, contacts, deals, broadcasts, autoLogs] = await Promise.all([
    db
      .from('messages')
      .select('id, content_text, sender_type, created_at, conversation_id, conversations(contact_id, contacts(name, phone))')
      .eq('sender_type', 'customer')
      .order('created_at', { ascending: false })
      .limit(10),
    db
      .from('contacts')
      .select('id, name, phone, created_at')
      .order('created_at', { ascending: false })
      .limit(10),
    db
      .from('deals')
      .select('id, title, updated_at, stage:pipeline_stages(name)')
      .order('updated_at', { ascending: false })
      .limit(10),
    db
      .from('broadcasts')
      .select('id, name, status, total_recipients, created_at')
      .order('created_at', { ascending: false })
      .limit(5),
    db
      .from('automation_logs')
      .select('id, trigger_event, status, created_at, automation:automations(name), contact:contacts(name, phone)')
      .order('created_at', { ascending: false })
      .limit(10),
  ])

  const items: ActivityItem[] = []

  // PostgREST returns nested selections as arrays by default, even when
  // the foreign key is 1:1. We normalise by taking [0] on each level.
  for (const message of recordRows(msgs.data)) {
    if (
      !isString(message.id) ||
      !isString(message.created_at) ||
      !isString(message.conversation_id)
    ) continue
    const conversation = relationRecord(message.conversations)
    const contact = relationRecord(conversation?.contacts)
    const who =
      (typeof contact?.name === 'string' && contact.name) ||
      (typeof contact?.phone === 'string' && contact.phone) ||
      'Unknown'
    items.push({
      id: `msg-${message.id}`,
      kind: 'message',
      text: `New message from ${who}`,
      at: message.created_at,
      href: `/inbox?c=${message.conversation_id}`,
    })
  }

  for (const contact of recordRows(contacts.data)) {
    if (
      !isString(contact.id) ||
      !isString(contact.phone) ||
      !isString(contact.created_at)
    ) continue
    const name = isNullableString(contact.name) ? contact.name : null
    items.push({
      id: `contact-${contact.id}`,
      kind: 'contact',
      text: `New contact: ${name || contact.phone}`,
      at: contact.created_at,
      href: '/contacts',
    })
  }

  for (const deal of recordRows(deals.data)) {
    if (
      !isString(deal.id) ||
      !isString(deal.title) ||
      !isString(deal.updated_at)
    ) continue
    const stage = relationRecord(deal.stage)
    const stageName = typeof stage?.name === 'string' ? stage.name : null
    items.push({
      id: `deal-${deal.id}`,
      kind: 'deal',
      text: stageName
        ? `Deal "${deal.title}" in ${stageName}`
        : `Deal "${deal.title}" updated`,
      at: deal.updated_at,
      href: '/pipelines',
    })
  }

  for (const broadcast of recordRows(broadcasts.data)) {
    if (
      !isString(broadcast.id) ||
      !isString(broadcast.name) ||
      !isString(broadcast.status) ||
      typeof broadcast.total_recipients !== 'number' ||
      !isString(broadcast.created_at)
    ) continue
    const label =
      broadcast.status === 'sent'
        ? `sent to ${broadcast.total_recipients} contacts`
        : `${broadcast.status} (${broadcast.total_recipients} recipients)`
    items.push({
      id: `broadcast-${broadcast.id}`,
      kind: 'broadcast',
      text: `Broadcast "${broadcast.name}" ${label}`,
      at: broadcast.created_at,
      href: '/broadcasts',
    })
  }

  for (const log of recordRows(autoLogs.data)) {
    if (
      !isString(log.id) ||
      !isString(log.status) ||
      !isString(log.created_at)
    ) continue
    const automation = relationRecord(log.automation)
    const contact = relationRecord(log.contact)
    const who =
      (typeof contact?.name === 'string' && contact.name) ||
      (typeof contact?.phone === 'string' && contact.phone) ||
      'a contact'
    const autoName =
      (typeof automation?.name === 'string' && automation.name) ||
      'Automation'
    items.push({
      id: `auto-${log.id}`,
      kind: 'automation',
      text: `Automation "${autoName}" ${log.status === 'failed' ? 'failed for' : 'triggered for'} ${who}`,
      at: log.created_at,
    })
  }

  return items
    .sort((a, b) => (a.at > b.at ? -1 : a.at < b.at ? 1 : 0))
    .slice(0, limit)
}
