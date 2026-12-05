import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  insertedMessages: [] as Record<string, unknown>[],
  sendTextMessage: vi.fn(async () => ({ messageId: 'wamid.text' })),
  sendMediaMessage: vi.fn(async () => ({ messageId: 'wamid.media' })),
  sendInteractiveButtons: vi.fn(async () => ({ messageId: 'wamid.buttons' })),
  sendInteractiveList: vi.fn(async () => ({ messageId: 'wamid.list' })),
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
  sendMediaMessage: h.sendMediaMessage,
  sendInteractiveButtons: h.sendInteractiveButtons,
  sendInteractiveList: h.sendInteractiveList,
}))

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: () => 'decrypted-token',
}))

import {
  engineSendInteractiveButtons,
  engineSendInteractiveList,
  engineSendMedia,
  engineSendText,
} from './meta-send'

const sender = {
  accountId: 'account-1',
  userId: 'user-1',
  conversationId: 'conversation-1',
  contactId: 'contact-1',
}

describe('flow message persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.insertedMessages = []
  })

  it('persists text messages with an explicit MySQL ID', async () => {
    await engineSendText({ ...sender, text: 'Hello' })

    expect(h.insertedMessages[0]).toMatchObject({
      id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      ),
      conversation_id: sender.conversationId,
      message_id: 'wamid.text',
    })
  })

  it('persists media messages with an explicit MySQL ID', async () => {
    await engineSendMedia({
      ...sender,
      kind: 'image',
      link: 'https://example.test/image.jpg',
    })

    expect(h.insertedMessages[0]).toMatchObject({
      id: expect.any(String),
      conversation_id: sender.conversationId,
      message_id: 'wamid.media',
    })
  })

  it('persists button messages with an explicit MySQL ID', async () => {
    await engineSendInteractiveButtons({
      ...sender,
      bodyText: 'Choose',
      buttons: [{ id: 'yes', title: 'Yes' }],
    })

    expect(h.insertedMessages[0]).toMatchObject({
      id: expect.any(String),
      content_type: 'interactive',
      message_id: 'wamid.buttons',
    })
  })

  it('persists list messages with an explicit MySQL ID', async () => {
    await engineSendInteractiveList({
      ...sender,
      bodyText: 'Choose',
      buttonLabel: 'Open',
      sections: [{ title: 'Options', rows: [{ id: 'a', title: 'A' }] }],
    })

    expect(h.insertedMessages[0]).toMatchObject({
      id: expect.any(String),
      content_type: 'interactive',
      message_id: 'wamid.list',
    })
  })
})
