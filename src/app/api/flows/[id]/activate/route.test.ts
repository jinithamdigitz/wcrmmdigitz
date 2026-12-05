import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requireRole: vi.fn(),
  getCurrentAccount: vi.fn(),
  validateFlowForActivation: vi.fn(),
  state: {
    flow: { id: 'flow-1', account_id: 'account-1', status: 'active' },
    updateCalls: [] as {
      payload: Record<string, unknown>
      filters: [string, unknown][]
    }[],
    flowVisible: true,
  },
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ body, init }),
  },
}))

vi.mock('@/lib/auth/mysql-account', () => ({
  getCurrentAccount: h.getCurrentAccount,
  requireRole: h.requireRole,
  toErrorResponse: (error: Error) => ({
    body: { error: error.message },
    init: { status: 403 },
  }),
}))

vi.mock('@/lib/flows/admin-client', () => ({
  mysqlAdmin: () => ({
    from: (table: string) => {
      const ops: {
        type: 'select' | 'update'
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
        eq: (column: string, value: unknown) => {
          ops.filters.push([column, value])
          return builder
        },
        maybeSingle: () => Promise.resolve(resolve()),
        then: (
          onFulfilled: (value: unknown) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
      }

      function resolve() {
        if (table !== 'flows') return { data: null, error: null }
        if (ops.type === 'update') {
          h.state.updateCalls.push({
            payload: ops.payload,
            filters: [...ops.filters],
          })
          Object.assign(h.state.flow, ops.payload)
          return { data: { affectedRows: 1 }, error: null }
        }
        if (!h.state.flowVisible) return { data: null, error: null }
        return { data: h.state.flow, error: null }
      }

      return builder
    },
  }),
}))

vi.mock('@/lib/flows/validate', () => ({
  validateFlowForActivation: h.validateFlowForActivation,
}))

import { POST } from './route'

function request(status: string) {
  return { json: async () => ({ status }) } as Request
}

describe('POST /api/flows/[id]/activate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.state.flow = { id: 'flow-1', account_id: 'account-1', status: 'active' }
    h.state.flowVisible = true
    h.state.updateCalls = []
    h.requireRole.mockResolvedValue(undefined)
    h.getCurrentAccount.mockResolvedValue({ accountId: 'account-1' })
    h.validateFlowForActivation.mockReturnValue([])
  })

  it('updates and reads back the flow with account scoping', async () => {
    const response = await POST(request('draft'), {
      params: Promise.resolve({ id: 'flow-1' }),
    })

    expect(h.state.updateCalls).toHaveLength(1)
    expect(h.state.updateCalls[0].payload).toMatchObject({ status: 'draft' })
    expect(h.state.updateCalls[0].filters).toEqual([
      ['id', 'flow-1'],
      ['account_id', 'account-1'],
    ])
    expect(response).toMatchObject({
      body: { flow: { id: 'flow-1', account_id: 'account-1', status: 'draft' } },
    })
  })

  it('does not update a flow outside the current account', async () => {
    h.state.flowVisible = false

    const response = await POST(request('draft'), {
      params: Promise.resolve({ id: 'flow-1' }),
    })

    expect(response).toMatchObject({ init: { status: 404 } })
    expect(h.state.updateCalls).toHaveLength(0)
  })
})
