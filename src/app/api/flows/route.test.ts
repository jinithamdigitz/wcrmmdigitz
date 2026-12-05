import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getCurrentAccount: vi.fn(),
  requireRole: vi.fn(),
}))

vi.mock('@/lib/auth/mysql-account', () => ({
  getCurrentAccount: mocks.getCurrentAccount,
  requireRole: mocks.requireRole,
  toErrorResponse: (error: { status?: number; message?: string }) =>
    Response.json(
      { error: error.message ?? 'Internal server error' },
      { status: error.status ?? 500 },
    ),
}))

vi.mock('@/lib/db/mysql', () => ({
  default: { execute: mocks.execute },
}))

import { POST } from './route'
import { PUT } from './[id]/route'

const accountContext = {
  userId: 'agent-user',
  accountId: 'account-1',
  role: 'agent',
  account: { id: 'account-1', name: 'Acme' },
}

const flowRows = new Map<string, Record<string, unknown>>()
const nodeInsertCalls: Array<{ sql: string; params: unknown[] }> = []

function insertColumns(sql: string) {
  const match = sql.match(/INSERT INTO `[^`]+` \(([^)]+)\)/)
  if (!match) throw new Error('Expected an INSERT with a column list')
  return match[1].split(',').map((column) => column.trim().replaceAll('`', ''))
}

beforeEach(() => {
  mocks.execute.mockReset()
  mocks.getCurrentAccount.mockReset()
  mocks.requireRole.mockReset()
  flowRows.clear()
  nodeInsertCalls.length = 0
  mocks.getCurrentAccount.mockResolvedValue(accountContext)
  mocks.requireRole.mockResolvedValue(accountContext)
  mocks.execute.mockImplementation(
    async (sql: string, params: unknown[] = []) => {
      if (sql.startsWith('INSERT INTO `flows`')) {
        const columns = insertColumns(sql)
        const row = Object.fromEntries(
          columns.map((column, index) => [column, params[index]]),
        )
        flowRows.set(String(row.id), row)
        return [{ affectedRows: 1 }, []]
      }
      if (sql.startsWith('SELECT') && sql.includes('FROM `flows`')) {
        const row = flowRows.get(String(params[0]))
        const accountMatches =
          params.length < 2 || row?.account_id === params[1]
        return [[row && accountMatches ? row : undefined].filter(Boolean), []]
      }
      if (sql.startsWith('INSERT INTO `flow_nodes`')) {
        nodeInsertCalls.push({ sql, params })
        return [{ affectedRows: 1 }, []]
      }
      if (sql.startsWith('SELECT * FROM `flow_nodes`')) return [[], []]
      if (sql.startsWith('UPDATE `flows`')) return [{ affectedRows: 1 }, []]
      if (sql.startsWith('DELETE FROM `flow_nodes`')) return [{ affectedRows: 0 }, []]
      if (sql.startsWith('DELETE FROM `flows`')) return [{ affectedRows: 1 }, []]
      throw new Error(`Unexpected SQL in flow route test: ${sql}`)
    },
  )
})

describe('POST /api/flows', () => {
  it('creates an empty draft with required schema fields and reads it back within its account', async () => {
    const response = await POST(
      new Request('http://localhost/api/flows', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'hi' }),
      }),
    )
    const result = await response.json()
    const insertCall = mocks.execute.mock.calls.find(([sql]) =>
      String(sql).startsWith('INSERT INTO `flows`'),
    )
    const columns = insertColumns(String(insertCall?.[0]))
    const inserted = Object.fromEntries(
      columns.map((column, index) => [
        column,
        (insertCall?.[1] as unknown[])[index],
      ]),
    )

    expect(response.status).toBe(201)
    expect(result.flow).toMatchObject({
      id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      ),
      name: 'hi',
      account_id: accountContext.accountId,
      user_id: accountContext.userId,
      fallback_policy: {
        on_unknown_reply: 'reprompt',
        max_reprompts: 2,
        on_timeout_hours: 24,
        on_exhaust: 'handoff',
      },
    })
    expect(inserted.id).toBe(result.flow.id)
    const selectCall = mocks.execute.mock.calls.find(([sql]) =>
      String(sql).startsWith('SELECT'),
    )
    expect(selectCall?.[0]).toContain('`account_id` = ?')
    expect(selectCall?.[1]).toEqual([result.flow.id, accountContext.accountId])
  })

  it('returns the database insert error instead of presenting a failed insert as success', async () => {
    mocks.execute.mockRejectedValueOnce(new Error('database insert failed'))

    const response = await POST(
      new Request('http://localhost/api/flows', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'hi' }),
      }),
    )

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'database insert failed' })
    expect(mocks.execute).toHaveBeenCalledTimes(1)
  })

  it('creates template flow and node IDs explicitly', async () => {
    const response = await POST(
      new Request('http://localhost/api/flows', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ template_slug: 'welcome_menu' }),
      }),
    )
    const result = await response.json()
    const insertedNodeIds = nodeInsertCalls.flatMap(({ sql, params }) => {
      const columns = insertColumns(sql)
      const idIndex = columns.indexOf('id')
      return idIndex < 0 ? [] : params.filter((_, index) => index % columns.length === idIndex)
    })

    expect(response.status).toBe(201)
    expect(result.flow.account_id).toBe(accountContext.accountId)
    expect(result.flow.fallback_policy).toEqual({
      on_unknown_reply: 'reprompt',
      max_reprompts: 2,
      on_timeout_hours: 24,
      on_exhaust: 'handoff',
    })
    expect(insertedNodeIds.length).toBeGreaterThan(0)
    expect(insertedNodeIds.every((id) => typeof id === 'string' && id.length === 36)).toBe(true)
  })

  it('rejects viewers before inserting a flow', async () => {
    mocks.requireRole.mockRejectedValue(
      Object.assign(new Error('Agent role required'), { status: 403 }),
    )

    const response = await POST(
      new Request('http://localhost/api/flows', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'hi' }),
      }),
    )

    expect(response.status).toBe(403)
    expect(mocks.execute).not.toHaveBeenCalled()
  })
})

describe('PUT /api/flows/[id]', () => {
  it('assigns primary keys when replacing the flow node graph', async () => {
    flowRows.set('flow-1', {
      id: 'flow-1',
      account_id: accountContext.accountId,
      user_id: accountContext.userId,
      name: 'Flow',
    })

    const response = await PUT(
      new Request('http://localhost/api/flows/flow-1', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          nodes: [{ node_key: 'start', node_type: 'start', config: {} }],
        }),
      }),
      { params: Promise.resolve({ id: 'flow-1' }) },
    )

    const columns = insertColumns(nodeInsertCalls[0].sql)
    const idIndex = columns.indexOf('id')
    const flowIdIndex = columns.indexOf('flow_id')

    expect(response.status).toBe(200)
    expect(idIndex).toBeGreaterThanOrEqual(0)
    expect(nodeInsertCalls[0].params[idIndex]).toEqual(
      expect.stringMatching(/^[0-9a-f-]{36}$/i),
    )
    expect(nodeInsertCalls[0].params[flowIdIndex]).toBe('flow-1')
  })
})
