import type { ChatMessage } from './types'
import { aiContextMessageLimit } from './defaults'
import type { DatabaseClient } from '@/lib/db-client'
import { isArrayOf, isRecord } from '@/lib/type-guards'

interface DbMessage {
  sender_type: 'customer' | 'agent' | 'bot'
  content_text: string | null
}

function isDbMessage(value: unknown): value is DbMessage {
  return (
    isRecord(value) &&
    (value.sender_type === 'customer' ||
      value.sender_type === 'agent' ||
      value.sender_type === 'bot') &&
    (typeof value.content_text === 'string' || value.content_text === null)
  )
}

/**
 * Fetch the last N text messages of a conversation and map them to the
 * provider-neutral chat shape. Customer messages become `user`; agent
 * and bot messages become `assistant`. Non-text messages (media,
 * templates, interactive) are excluded — they carry no text to model.
 *
 * Ordered oldest-first (chronological) so the transcript reads
 * naturally and the most recent customer message lands last.
 */
export async function buildConversationContext(
  db: DatabaseClient,
  conversationId: string,
  limit: number = aiContextMessageLimit(),
): Promise<ChatMessage[]> {
  const { data, error } = await db
    .from('messages')
    .select('sender_type, content_text')
    .eq('conversation_id', conversationId)
    .eq('content_type', 'text')
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) throw error

  const rows = (isArrayOf(data, isDbMessage) ? data : []).reverse()
  return rows.flatMap((message) => {
    const content = message.content_text?.trim()
    return content
      ? [{
          role: message.sender_type === 'customer' ? 'user' as const : 'assistant' as const,
          content,
        }]
      : []
  })
}
