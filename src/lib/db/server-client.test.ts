import { beforeEach, describe, expect, it, vi } from 'vitest'

const { execute, getCurrentAccount } = vi.hoisted(() => ({
  execute: vi.fn(),
  getCurrentAccount: vi.fn(),
}))

vi.mock('@/lib/auth/mysql-account', () => ({ getCurrentAccount }))
vi.mock('@/lib/db/query-client', () => ({ executeAccountScopedQuery: execute }))

import { createClient } from './server-client'

describe('server MySQL client mutation returns', () => {
  beforeEach(() => {
    execute.mockReset().mockResolvedValue({ data: [{ id: 'contact-1' }] })
    getCurrentAccount.mockReset().mockResolvedValue({
      accountId: 'account-1',
      userId: 'user-1',
    })
  })

  it('keeps insert semantics when select requests returned columns', async () => {
    const client = await createClient()
    const result = await client
      .from('contacts')
      .insert({ user_id: 'user-1', account_id: 'account-1', phone: '+15555550123' })
      .select('id')
      .single()

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        table: 'contacts',
        operation: 'insert',
        returning: 'id',
      }),
      'account-1',
      'user-1',
    )
    expect(result).toEqual({ data: { id: 'contact-1' }, error: null, count: undefined })
  })

  it('preserves eq and LIKE filters in a chained account-scoped query', async () => {
    const client = await createClient()
    await client
      .from('contacts')
      .select('id')
      .eq('account_id', 'account-1')
      .like('phone', '%12345678')

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        table: 'contacts',
        filters: [
          { column: 'account_id', op: 'eq', value: 'account-1' },
          { column: 'phone', op: 'like', value: '%12345678' },
        ],
      }),
      'account-1',
      'user-1',
    )
  })
})
