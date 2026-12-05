import { describe, expect, it } from 'vitest'
import { loadPipelineDeals } from './load-deals'

function makeClient(
  results: Record<string, unknown[]>,
  errors: Record<string, Error> = {},
) {
  const calls: { table: string; selected?: string; filter?: [string, unknown][] }[] = []
  const client = {
    from(table: string) {
      const call: (typeof calls)[number] = { table, filter: [] }
      calls.push(call)
      const promise = Promise.resolve({
        data: results[table] ?? [],
        error: errors[table] ?? null,
      })
      const builder = {
        select(columns = '*') {
          call.selected = columns
          return builder
        },
        eq(column: string, value: unknown) {
          call.filter?.push([column, value])
          return builder
        },
        in(column: string, values: string[]) {
          call.filter?.push([column, values])
          return builder
        },
        order() {
          return builder
        },
        then: promise.then.bind(promise),
      }
      return builder
    },
  }
  return { client, calls }
}

describe('loadPipelineDeals', () => {
  it('uses supported flat selects and attaches account-scoped relation rows', async () => {
    const { client, calls } = makeClient({
      deals: [{
        id: 'deal-1',
        user_id: 'user-1',
        pipeline_id: 'pipeline-1',
        stage_id: 'stage-1',
        contact_id: 'contact-1',
        assigned_to: 'profile-1',
        title: 'Deal',
        value: '100.25',
        created_at: '2026-11-04 11:38:52.754',
      }],
      contacts: [{ id: 'contact-1', name: 'Contact' }],
      profiles: [{ id: 'profile-1', full_name: 'Agent' }],
    })

    const deals = await loadPipelineDeals(client, 'pipeline-1')

    expect(calls).toEqual([
      { table: 'deals', selected: '*', filter: [['pipeline_id', 'pipeline-1']] },
      { table: 'contacts', selected: '*', filter: [['id', ['contact-1']]] },
      { table: 'profiles', selected: '*', filter: [['id', ['profile-1']]] },
    ])
    expect(deals).toMatchObject([{
      id: 'deal-1',
      stage_id: 'stage-1',
      value: 100.25,
      contact: { id: 'contact-1', name: 'Contact' },
      assignee: { id: 'profile-1', full_name: 'Agent' },
    }])
  })

  it('surfaces a base deal-query error instead of presenting it as an empty board', async () => {
    const { client } = makeClient({}, { deals: new Error('Invalid select columns') })

    await expect(loadPipelineDeals(client, 'pipeline-1')).rejects.toThrow(
      'Failed to load pipeline deals: Invalid select columns',
    )
  })

  it('does not request relation rows when deals have no linked contact or assignee', async () => {
    const { client, calls } = makeClient({
      deals: [{
        id: 'deal-1',
        user_id: 'user-1',
        pipeline_id: 'pipeline-1',
        stage_id: 'stage-1',
        contact_id: null,
        title: 'Deal',
        value: '0.00',
        created_at: '2026-11-04 11:38:52.754',
      }],
    })

    const deals = await loadPipelineDeals(client, 'pipeline-1')

    expect(calls).toHaveLength(1)
    expect(deals[0].contact).toBeUndefined()
    expect(deals[0].assignee).toBeUndefined()
  })
})
