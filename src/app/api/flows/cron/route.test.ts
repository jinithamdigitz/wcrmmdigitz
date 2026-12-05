import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  state: {
    runs: [] as Record<string, unknown>[],
    flows: [] as Record<string, unknown>[],
    updates: [] as {
      payload: Record<string, unknown>
      filters: [string, unknown][]
    }[],
    events: [] as Record<string, unknown>[],
    updateAffectedRows: 1,
  },
}))

vi.mock('@/lib/flows/admin-client', () => ({
  mysqlAdmin: () => ({
    from: (table: string) => {
      const ops: {
        type: 'select' | 'update' | 'insert'
        payload: Record<string, unknown>
        filters: [string, unknown][]
      } = { type: 'select', payload: {}, filters: [] }
      const builder: Record<string, unknown> = {
        select: () => {
          ops.type = 'select'
          return builder
        },
        update: (payload: Record<string, unknown>) => {
          ops.type = 'update'
          ops.payload = payload
          return builder
        },
        insert: (payload: Record<string, unknown>) => {
          ops.type = 'insert'
          ops.payload = payload
          return builder
        },
        eq: (column: string, value: unknown) => {
          ops.filters.push([column, value])
          return builder
        },
        in: (column: string, value: unknown[]) => {
          ops.filters.push([column, value])
          return builder
        },
        then: (
          onFulfilled: (value: unknown) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
      }

      function resolve() {
        if (ops.type === 'select') {
          const source = table === 'flow_runs' ? h.state.runs : h.state.flows
          const filtered = source.filter((row) =>
            ops.filters.every(([column, value]) => {
              if (column === 'id' && Array.isArray(value)) {
                return value.includes(row.id)
              }
              return row[column] === value
            }),
          )
          return { data: filtered, error: null }
        }
        if (ops.type === 'update') {
          h.state.updates.push({
            payload: ops.payload,
            filters: [...ops.filters],
          })
          return {
            data: { affectedRows: h.state.updateAffectedRows },
            error: null,
          }
        }
        h.state.events.push(ops.payload)
        return { data: { affectedRows: 1 }, error: null }
      }

      return builder
    },
  }),
}))

import { GET } from './route'

const previousSecret = process.env.AUTOMATION_CRON_SECRET

function cronRequest(secret?: string) {
  return new Request('http://localhost/api/flows/cron', {
    method: 'GET',
    headers: secret ? { 'x-cron-secret': secret } : undefined,
  })
}

beforeEach(() => {
  process.env.AUTOMATION_CRON_SECRET = 'cron-test-secret'
  h.state.runs = [
    {
      id: 'run-1',
      flow_id: 'flow-1',
      account_id: 'account-1',
      user_id: 'user-1',
      contact_id: 'contact-1',
      last_advanced_at: '2020-01-01T00:00:00.000Z',
      status: 'active',
    },
  ]
  h.state.flows = [
    {
      id: 'flow-1',
      account_id: 'account-1',
      fallback_policy: { on_timeout_hours: 24 },
    },
  ]
  h.state.updates = []
  h.state.events = []
  h.state.updateAffectedRows = 1
})

afterEach(() => {
  if (previousSecret === undefined) delete process.env.AUTOMATION_CRON_SECRET
  else process.env.AUTOMATION_CRON_SECRET = previousSecret
})

describe('/api/flows/cron', () => {
  it('returns 503 when the cron secret is not configured', async () => {
    delete process.env.AUTOMATION_CRON_SECRET
    const response = await GET(cronRequest('anything'))
    expect(response.status).toBe(503)
  })

  it('rejects an unauthorized caller before querying data', async () => {
    const response = await GET(cronRequest('wrong-secret'))
    expect(response.status).toBe(401)
    expect(h.state.updates).toHaveLength(0)
    expect(h.state.events).toHaveLength(0)
  })

  it('uses supported MySQL reads, scopes the update, and records the event', async () => {
    const response = await GET(cronRequest('cron-test-secret'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ swept: 1 })
    expect(h.state.updates).toEqual([
      {
        payload: expect.objectContaining({
          status: 'timed_out',
          end_reason: 'stale_sweep',
        }),
        filters: [
          ['id', 'run-1'],
          ['account_id', 'account-1'],
          ['status', 'active'],
        ],
      },
    ])
    expect(h.state.events).toMatchObject([
      {
        id: expect.any(String),
        flow_run_id: 'run-1',
        event_type: 'timeout',
      },
    ])
  })

  it('does not record a timeout event if the guarded update lost a race', async () => {
    h.state.updateAffectedRows = 0

    const response = await GET(cronRequest('cron-test-secret'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ swept: 0 })
    expect(h.state.events).toHaveLength(0)
  })
})
