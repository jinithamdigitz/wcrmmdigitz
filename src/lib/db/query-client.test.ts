import { beforeEach, describe, expect, it, vi } from 'vitest'

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }))

vi.mock('@/lib/db/mysql', () => ({
  default: { execute, query: vi.fn(async () => [[], []]) },
}))

import { AccountScopedQueryError, executeAccountScopedQuery } from './query-client'
import { CONVERSATION_SELECT } from '@/lib/inbox/conversations'

describe('executeAccountScopedQuery', () => {
  beforeEach(() => {
    execute.mockReset()
    execute.mockResolvedValue([{ affectedRows: 2, insertId: 7 }, []])
  })

  it('rejects unsupported tables before querying', async () => {
    await expect(executeAccountScopedQuery({ table: 'users', operation: 'select' }, 'acc-1', 'user-1'))
      .rejects.toBeInstanceOf(AccountScopedQueryError)
    expect(execute).not.toHaveBeenCalled()
  })

  it('adds account isolation to account-scoped selects', async () => {
    execute.mockResolvedValue([[], []])
    await executeAccountScopedQuery({ table: 'contacts', operation: 'select', columns: 'id', filters: [{ column: 'id', op: 'eq', value: 'contact-1' }] }, 'acc-1', 'user-1')
    const [sql, params] = execute.mock.calls[0]
    expect(sql).toContain('account_id')
    expect(params).toEqual(['contact-1', 'acc-1'])
  })

  it('parameterizes LIKE filters while retaining account isolation', async () => {
    execute.mockResolvedValue([[], []])
    await executeAccountScopedQuery({
      table: 'contacts',
      operation: 'select',
      columns: 'id',
      filters: [
        { column: 'account_id', op: 'eq', value: 'acc-1' },
        { column: 'phone', op: 'like', value: "%12345678' OR 1=1 --" },
      ],
    }, 'acc-1', 'user-1')

    const [sql, params] = execute.mock.calls[0]
    expect(sql).toContain('`phone` LIKE ?')
    expect(sql).not.toContain("12345678' OR 1=1")
    expect(params).toEqual(['acc-1', "%12345678' OR 1=1 --", 'acc-1'])
  })

  it('loads Inbox conversations with account-scoped contacts and tags', async () => {
    execute
      .mockResolvedValueOnce([[
        {
          id: 'conversation-1',
          account_id: 'acc-1',
          contact_id: 'contact-1',
          status: 'open',
        },
      ], []])
      .mockResolvedValueOnce([[
        {
          id: 'contact-1',
          account_id: 'acc-1',
          name: 'Alex',
        },
      ], []])
      .mockResolvedValueOnce([[
        {
          contact_id: 'contact-1',
          id: 'tag-1',
          account_id: 'acc-1',
          name: 'VIP',
          color: '#3b82f6',
        },
      ], []])

    const result = await executeAccountScopedQuery({
      table: 'conversations',
      operation: 'select',
      columns: CONVERSATION_SELECT,
      order: [{ column: 'last_message_at', ascending: false }],
    }, 'acc-1', 'user-1')

    expect(execute).toHaveBeenCalledTimes(3)
    expect(execute.mock.calls[0][0]).toContain('FROM `conversations`')
    expect(execute.mock.calls[0][0]).toContain('`account_id` = ?')
    expect(execute.mock.calls[0][1]).toEqual(['acc-1'])
    expect(execute.mock.calls[1][0]).toContain('FROM `contacts`')
    expect(execute.mock.calls[1][0]).toContain('`account_id`')
    expect(execute.mock.calls[1][1]).toEqual(['acc-1', 'contact-1'])
    expect(execute.mock.calls[2][0]).toContain('t.`account_id` = ?')
    expect(execute.mock.calls[2][1]).toEqual(['acc-1', 'contact-1'])
    expect(result.data).toEqual([
      {
        id: 'conversation-1',
        account_id: 'acc-1',
        contact_id: 'contact-1',
        status: 'open',
        contact: {
          id: 'contact-1',
          account_id: 'acc-1',
          name: 'Alex',
          contact_tags: [
            {
              tags: {
                id: 'tag-1',
                account_id: 'acc-1',
                name: 'VIP',
                color: '#3b82f6',
              },
            },
          ],
        },
      },
    ])
  })

  it('applies OR search alternatives while retaining account isolation', async () => {
    execute.mockResolvedValue([[], []])
    await executeAccountScopedQuery({
      table: 'contacts',
      operation: 'select',
      columns: 'id',
      filters: [{ column: 'status', op: 'eq', value: 'active' }],
      anyOf: [[
        [{ column: 'name', op: 'ilike', value: '%alex%' }],
        [{ column: 'phone', op: 'ilike', value: '%alex%' }],
        [{ column: 'email', op: 'ilike', value: '%alex%' }],
      ]],
    }, 'acc-1', 'user-1')

    const [sql, params] = execute.mock.calls[0]
    expect(sql).toContain('(`name` LIKE ?) OR (`phone` LIKE ?) OR (`email` LIKE ?)')
    expect(params).toEqual(['active', 'acc-1', '%alex%', '%alex%', '%alex%'])
  })

  it('preserves keyset pagination as older rows OR a same-timestamp id tie-breaker', async () => {
    execute.mockResolvedValue([[], []])
    await executeAccountScopedQuery({
      table: 'conversations',
      operation: 'select',
      columns: 'id',
      anyOf: [[
        [{ column: 'created_at', op: 'lt', value: '2026-10-30 10:00:00' }],
        [
          { column: 'created_at', op: 'eq', value: '2026-10-30 10:00:00' },
          { column: 'id', op: 'lt', value: '11111111-1111-4111-8111-111111111111' },
        ],
      ]],
    }, 'acc-1', 'user-1')

    const [sql, params] = execute.mock.calls[0]
    expect(sql).toContain('(`created_at` < ?) OR (`created_at` = ? AND `id` < ?)')
    expect(params).toEqual([
      'acc-1',
      '2026-10-30 10:00:00',
      '2026-10-30 10:00:00',
      '11111111-1111-4111-8111-111111111111',
    ])
  })

  it('rejects empty OR alternatives instead of silently dropping a filter', async () => {
    await expect(executeAccountScopedQuery({
      table: 'contacts',
      operation: 'select',
      anyOf: [[]],
    }, 'acc-1', 'user-1')).rejects.toThrow('OR filter groups must contain at least one predicate')
    expect(execute).not.toHaveBeenCalled()
  })

  it('loads approved message templates within the current account', async () => {
    execute.mockResolvedValue([[], []])
    await executeAccountScopedQuery({
      table: 'message_templates',
      operation: 'select',
      columns: '*',
      filters: [{ column: 'status', op: 'eq', value: 'APPROVED' }],
      order: [{ column: 'created_at', ascending: false }],
    }, 'acc-1', 'user-1')

    const [sql, params] = execute.mock.calls[0]
    expect(sql).toContain('FROM `message_templates`')
    expect(sql).toContain('`status` = ?')
    expect(sql).toContain('`account_id` = ?')
    expect(sql).toContain('ORDER BY `created_at` DESC')
    expect(params).toEqual(['APPROVED', 'acc-1'])
  })

  it('rejects the pipeline board nested relation selection before querying', async () => {
    await expect(executeAccountScopedQuery({
      table: 'deals',
      operation: 'select',
      columns: '*, contact:contacts(*), assignee:profiles!deals_assigned_to_fkey(*)',
      filters: [{ column: 'pipeline_id', op: 'eq', value: 'pipeline-1' }],
    }, 'acc-1', 'user-1')).rejects.toThrow('Invalid select columns')
    expect(execute).not.toHaveBeenCalled()
  })

  it.each([
    ['messages', 'conversations', 'conversation_id'],
    ['pipeline_stages', 'pipelines', 'pipeline_id'],
  ])('scopes %s through its %s parent', async (table, parentTable, foreignKey) => {
    execute.mockResolvedValue([[], []])
    await executeAccountScopedQuery({ table, operation: 'select', columns: 'id' }, 'acc-1')
    const [sql, params] = execute.mock.calls[0]
    expect(sql).toContain(`FROM \`${parentTable}\` AS \`_account_parent\``)
    expect(sql).toContain(`\`_account_parent\`.\`id\` = \`${table}\`.\`${foreignKey}\``)
    expect(sql).toContain('\`_account_parent\`.\`account_id\` = ?')
    expect(sql).not.toContain(`\`${table}\`.\`account_id\``)
    expect(params).toEqual(['acc-1'])
  })

  it('inserts child records only when their parent belongs to the account', async () => {
    execute.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT')) return [[{ id: 'conv-1' }], []]
      return [{ affectedRows: 1 }, []]
    })

    await executeAccountScopedQuery({
      table: 'messages',
      operation: 'insert',
      values: { id: 'message-1', conversation_id: 'conv-1', content_text: 'Hello' },
    }, 'acc-1')

    expect(execute).toHaveBeenCalledTimes(2)
    expect(execute.mock.calls[0][0]).toContain('FROM `conversations`')
    expect(execute.mock.calls[0][1]).toEqual(['acc-1', 'conv-1'])
    expect(execute.mock.calls[1][0]).not.toContain('`account_id`')
    expect(execute.mock.calls[1][1]).toEqual(['message-1', 'conv-1', 'Hello'])
  })

  it('blocks child inserts when the parent is not owned by the account', async () => {
    execute.mockResolvedValue([[], []])
    await expect(executeAccountScopedQuery({
      table: 'pipeline_stages',
      operation: 'insert',
      values: { id: 'stage-1', pipeline_id: 'other-pipeline', name: 'New' },
    }, 'acc-1')).rejects.toThrow('Cross-account write blocked')
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('blocks child upserts that would move an existing row across accounts', async () => {
    execute.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT')) {
        if (sql.includes('LEFT JOIN')) return [[{ id: 'stage-1', account_id: 'acc-2' }], []]
        return [[{ id: 'pipeline-1' }], []]
      }
      return [{ affectedRows: 1 }, []]
    })

    await expect(executeAccountScopedQuery({
      table: 'pipeline_stages',
      operation: 'upsert',
      values: { id: 'stage-1', pipeline_id: 'pipeline-1', name: 'Moved' },
    }, 'acc-1')).rejects.toThrow('Cross-account write blocked')
    expect(execute).toHaveBeenCalledTimes(2)
  })

  it('blocks child queries that try to filter on a nonexistent account_id column', async () => {
    await expect(executeAccountScopedQuery({
      table: 'messages',
      operation: 'select',
      filters: [{ column: 'account_id', op: 'eq', value: 'acc-1' }],
    }, 'acc-1')).rejects.toThrow('Account ownership is derived from the parent record')
    expect(execute).not.toHaveBeenCalled()
  })

  it('scopes child updates to the existing parent and validates a new parent', async () => {
    execute.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT')) return [[{ id: 'pipeline-2' }], []]
      return [{ affectedRows: 1 }, []]
    })

    await executeAccountScopedQuery({
      table: 'pipeline_stages',
      operation: 'update',
      values: { pipeline_id: 'pipeline-2', name: 'Qualified' },
      filters: [{ column: 'id', op: 'eq', value: 'stage-1' }],
    }, 'acc-1')

    expect(execute).toHaveBeenCalledTimes(2)
    expect(execute.mock.calls[0][1]).toEqual(['acc-1', 'pipeline-2'])
    expect(execute.mock.calls[1][0]).toContain('EXISTS (SELECT 1 FROM `pipelines`')
    expect(execute.mock.calls[1][1]).toEqual(['pipeline-2', 'Qualified', 'stage-1', 'acc-1'])
  })

  it('blocks cross-account inserts and account table spoofing', async () => {
    await expect(executeAccountScopedQuery({ table: 'contacts', operation: 'insert', values: { id: 'c-1', account_id: 'acc-2', name: 'Bad' } }, 'acc-1', 'user-1'))
      .rejects.toThrow('Cross-account write blocked')
    await expect(executeAccountScopedQuery({ table: 'accounts', operation: 'update', values: { id: 'acc-2', name: 'Bad' }, filters: [{ column: 'id', op: 'eq', value: 'acc-1' }] }, 'acc-1', 'user-1'))
      .rejects.toThrow('Cross-account write blocked')
  })

  it('inserts all rows supplied by a batch insert with the current account', async () => {
    await executeAccountScopedQuery({
      table: 'contacts', operation: 'insert',
      values: [{ id: 'c-1', name: 'One' }, { id: 'c-2', name: 'Two' }],
    }, 'acc-1', 'user-1')
    const [sql, params] = execute.mock.calls[0]
    expect(sql).toContain('VALUES (?,?,?), (?,?,?)')
    expect(params).toEqual(['c-1', 'One', 'acc-1', 'c-2', 'Two', 'acc-1'])
  })

  it('generates a contact id and returns only the inserted account-scoped row', async () => {
    execute.mockImplementation(async (sql: string, params: unknown[]) => {
      if (sql.startsWith('INSERT')) return [{ affectedRows: 1 }, []]
      return [[{ id: params[0] }], []]
    })

    const result = await executeAccountScopedQuery({
      table: 'contacts',
      operation: 'insert',
      returning: 'id',
      values: { user_id: 'user-1', phone: '+15555550123' },
    }, 'acc-1', 'user-1')

    const [insertSql, insertParams] = execute.mock.calls[0]
    const [returnSql, returnParams] = execute.mock.calls[1]
    expect(insertSql).toContain('`id`')
    expect(insertParams).toContain('acc-1')
    const contactId = insertParams[insertParams.length - 1]
    expect(contactId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )
    expect(returnSql).toContain('`id` IN (?)')
    expect(returnSql).toContain('`account_id` = ?')
    expect(returnParams[1]).toBe('acc-1')
    expect(result.data).toEqual([{ id: contactId }])
  })

  it('returns updated rows after applying the account-scoped update', async () => {
    let selectCount = 0
    execute.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT')) {
        selectCount++
        return selectCount === 1
          ? [[{ id: 'contact-1' }], []]
          : [[{ id: 'contact-1', name: 'Updated' }], []]
      }
      if (sql.startsWith('UPDATE')) return [{ affectedRows: 1 }, []]
      return [[], []]
    })

    const result = await executeAccountScopedQuery({
      table: 'contacts',
      operation: 'update',
      returning: 'id,name',
      values: { name: 'Updated' },
      filters: [{ column: 'id', op: 'eq', value: 'contact-1' }],
    }, 'acc-1')

    expect(execute).toHaveBeenCalledTimes(3)
    expect(execute.mock.calls[0][0]).toContain('`account_id` = ?')
    expect(execute.mock.calls[1][0]).toContain('UPDATE `contacts`')
    expect(execute.mock.calls[2][0]).toContain('`account_id` = ?')
    expect(result.data).toEqual([{ id: 'contact-1', name: 'Updated' }])
  })

  it('returns deleted rows from the same account-scoped selection', async () => {
    execute.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT')) return [[{ id: 'contact-1' }], []]
      return [{ affectedRows: 1 }, []]
    })

    const result = await executeAccountScopedQuery({
      table: 'contacts',
      operation: 'delete',
      returning: 'id',
      filters: [{ column: 'id', op: 'eq', value: 'contact-1' }],
    }, 'acc-1')

    expect(execute).toHaveBeenCalledTimes(2)
    expect(execute.mock.calls[0][0]).toContain('`account_id` = ?')
    expect(execute.mock.calls[1][0]).toContain('DELETE FROM `contacts`')
    expect(result.data).toEqual([{ id: 'contact-1' }])
  })

  it('uses true MySQL upsert SQL for duplicate-safe writes', async () => {
    await executeAccountScopedQuery({ table: 'tags', operation: 'upsert', values: { id: 't-1', name: 'VIP' } }, 'acc-1', 'user-1')
    const [sql] = execute.mock.calls[0]
    expect(sql).toContain('ON DUPLICATE KEY UPDATE')
    expect(sql).toContain('`name`=VALUES(`name`)')
  })
})
