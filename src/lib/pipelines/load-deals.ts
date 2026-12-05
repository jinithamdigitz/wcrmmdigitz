import type { Contact, Deal, Profile } from '@/types'
import { normalizePipelineDeal } from './normalize-deal'

interface QueryResult {
  data: unknown[] | null
  error: Error | null
}

interface QueryBuilder extends PromiseLike<QueryResult> {
  select(columns?: string): QueryBuilder
  eq(column: string, value: unknown): QueryBuilder
  in(column: string, values: string[]): QueryBuilder
  order(column: string, options?: { ascending?: boolean }): QueryBuilder
}

interface QueryClient {
  from(table: string): QueryBuilder
}

function requireRows(result: QueryResult, description: string): unknown[] {
  if (result.error) {
    throw new Error(`${description}: ${result.error.message}`)
  }
  return result.data ?? []
}

export async function loadPipelineDeals(
  supabase: QueryClient,
  pipelineId: string,
): Promise<Deal[]> {
  const dealResult = await supabase
    .from('deals')
    .select('*')
    .eq('pipeline_id', pipelineId)
    .order('created_at', { ascending: false })
  const deals = requireRows(dealResult, 'Failed to load pipeline deals').flatMap((row) => {
    const deal = normalizePipelineDeal(row)
    return deal ? [deal] : []
  })

  if (deals.length === 0) return deals

  const contactIds = [...new Set(deals.flatMap((deal) => deal.contact_id ? [deal.contact_id] : []))]
  const assigneeIds = [...new Set(deals.flatMap((deal) => deal.assigned_to ? [deal.assigned_to] : []))]
  const [contactResult, profileResult] = await Promise.all([
    contactIds.length
      ? supabase.from('contacts').select('*').in('id', contactIds)
      : Promise.resolve({ data: [], error: null }),
    assigneeIds.length
      ? supabase.from('profiles').select('*').in('id', assigneeIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  const contacts = requireRows(contactResult, 'Failed to load deal contacts') as Contact[]
  const profiles = requireRows(profileResult, 'Failed to load deal assignees') as Profile[]
  const contactsById = new Map(contacts.map((contact) => [contact.id, contact]))
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]))

  return deals.map((deal) => ({
    ...deal,
    contact: deal.contact_id ? contactsById.get(deal.contact_id) : undefined,
    assignee: deal.assigned_to ? profilesById.get(deal.assigned_to) : undefined,
  }))
}
