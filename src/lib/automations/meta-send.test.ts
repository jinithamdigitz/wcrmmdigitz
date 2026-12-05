import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  insertedMessages: [] as Record<string, unknown>[],
  sendTextMessage: vi.fn(async () => ({ messageId: 'wamid.automation-text' })),
  sendTemplateMessage: vi.fn(async () => ({
    messageId: 'wamid.automation-template',
  })),
}))

vi.mock('./admin-client', () => ({
  mysqlAdmin: () => ({
    from: (table: string) => {
      const ops: {
        type: 'select' | 'insert' | 'update'
        payload: Record<string, unknown>
      } = { type: 'select', payload: {} }
      const builder: Record<string, unknown> = {
        select: () => {
          ops.type = 'select'
          return builder
        },
        insert: (payload: Record<string, unknown>) => {
          ops.type = 'insert'
          ops.payload = payload
          return builder
        },
        update: (payload: Record<string, unknown>) => {
          ops.type = 'update'
          ops.payload = payload
          return builder
        },
        eq: () => builder,
        maybeSingle: async () => ({
          data:
            table === 'contacts'
              ? { id: 'contact-1', phone: '15551230000', wa_user_id: null }
              : { id: 'config-1', phone_number_id: 'pn-1', access_token: 'encrypted' },
          error: null,
        }),
        single: async () => ({
          data: { phone_number_id: 'pn-1', access_token: 'encrypted' },
          error: null,
        }),
        then: (
          onFulfilled: (value: unknown) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) => {
          if (ops.type === 'insert' && table === 'messages') {
            h.insertedMessages.push(ops.payload)
          }
          return Promise.resolve({ data: { affectedRows: 1 }, error: null }).then(
            onFulfilled,
            onRejected,
          )
        },
      }
      return builder
    },
  }),
}))

vi.mock('@/lib/whatsapp/meta-api', () => ({
  sendTextMessage: h.sendTextMessage,
  sendTemplateMessage: h.sendTemplateMessage,
}))

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: () => 'decrypted-token',
}))

vi.mock('@/lib/whatsapp/template-body', () => ({
  resolveTemplateRow: vi.fn(async () => ({ row: { name: 'welcome' } })),
  templateContentText: vi.fn(() => 'Welcome'),
}))

import { engineSendTemplate, engineSendText } from './meta-send'

const sender = {
  accountId: 'account-1',
  userId: 'user-1',
  conversationId: 'conversation-1',
  contactId: 'contact-1',
}

describe('automation message persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.insertedMessages = []
  })

  it('persists text messages with an explicit MySQL ID', async () => {
    await engineSendText({ ...sender, text: 'Hello' })

    expect(h.insertedMessages[0]).toMatchObject({
      id: expect.any(String),
      conversation_id: sender.conversationId,
      message_id: 'wamid.automation-text',
    })
  })

  it('persists template messages with an explicit MySQL ID', async () => {
    await engineSendTemplate({
      ...sender,
      templateName: 'welcome',
      language: 'en_US',
    })

    expect(h.insertedMessages[0]).toMatchObject({
      id: expect.any(String),
      conversation_id: sender.conversationId,
      message_id: 'wamid.automation-template',
    })
  })
})
