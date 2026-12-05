import { afterEach, describe, expect, it, vi } from 'vitest'
import { createClient } from './browser-client'

describe('browser MySQL client mutation returns', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('inserts a contact and returns its id when select follows insert', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body))
      return Response.json({
        data: request.operation === 'insert' ? [{ id: 'contact-1' }] : [],
      })

      it('sends structured OR filters to the MySQL query API', async () => {
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
          Response.json({ data: [] }))
        vi.stubGlobal('fetch', fetchMock)

        await createClient()
          .from('contacts')
          .select('id')
          .anyOf([
            [{ column: 'name', op: 'ilike', value: '%alex%' }],
            [{ column: 'phone', op: 'ilike', value: '%alex%' }],
          ])

        const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
        expect(request.anyOf).toEqual([[
          [{ column: 'name', op: 'ilike', value: '%alex%' }],
          [{ column: 'phone', op: 'ilike', value: '%alex%' }],
        ]])
      })

      it('fails explicitly when legacy string-based OR syntax is attempted', () => {
        expect(() => createClient().from('contacts').or('name.eq.Alex'))
          .toThrow('String-based OR filters are unsupported; use anyOf()')
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await createClient()
      .from('contacts')
      .insert({
        user_id: 'user-1',
        account_id: 'account-1',
        phone: '+15555550123',
      })
      .select('id')
      .single()

    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(result.data).toEqual({ id: 'contact-1' })
    expect(request.operation).toBe('insert')
    expect(request.returning).toBe('id')
    expect(result).toEqual({ data: { id: 'contact-1' }, error: null, count: undefined })
  })
})
