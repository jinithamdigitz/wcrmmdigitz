import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import pool from '@/lib/db/mysql'
import { requireRole, toErrorResponse } from '@/lib/auth/mysql-account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { encrypt, decrypt } from '@/lib/whatsapp/encryption'
import { validateAiCredentials } from '@/lib/ai/validate'
import { embedTexts } from '@/lib/ai/embeddings'
import { AiError, type AiProvider } from '@/lib/ai/types'

function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

interface AiConfigRow {
  id: string
  account_id: string
  created_by: string | null
  provider: AiProvider
  model: string
  system_prompt: string | null
  is_active: number | boolean
  auto_reply_enabled: number | boolean
  auto_reply_max_per_conversation: number
  handoff_agent_id: string | null
  api_key: string
  embeddings_api_key: string | null
}

export async function GET() {
  try {
    const { accountId } = await requireRole('viewer')
    const [rows] = await pool.execute(
      `SELECT provider, model, system_prompt, is_active, auto_reply_enabled,
              auto_reply_max_per_conversation, handoff_agent_id, api_key, embeddings_api_key
       FROM ai_configs WHERE account_id = ? LIMIT 1`,
      [accountId],
    )
    const data = (rows as AiConfigRow[])[0]
    if (!data) return NextResponse.json({ configured: false })
    const { api_key, embeddings_api_key, ...safe } = data
    return NextResponse.json({
      configured: true,
      has_key: Boolean(api_key),
      has_embeddings_key: Boolean(embeddings_api_key),
      ...safe,
      is_active: Boolean(data.is_active),
      auto_reply_enabled: Boolean(data.auto_reply_enabled),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-config:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('Invalid request body')
    const provider = body.provider as AiProvider
    if (provider !== 'openai' && provider !== 'anthropic') return bad('provider must be "openai" or "anthropic"')
    const model = typeof body.model === 'string' ? body.model.trim() : ''
    if (!model) return bad('model is required')
    const systemPrompt = typeof body.system_prompt === 'string' && body.system_prompt.trim() ? body.system_prompt.trim() : null
    const isActive = body.is_active === true
    const autoReplyEnabled = body.auto_reply_enabled === true
    let maxPer = Number(body.auto_reply_max_per_conversation)
    if (!Number.isFinite(maxPer)) maxPer = 3
    maxPer = Math.min(20, Math.max(1, Math.floor(maxPer)))

    const handoffProvided = Object.prototype.hasOwnProperty.call(body, 'handoff_agent_id')
    const rawHandoff = typeof body.handoff_agent_id === 'string' ? body.handoff_agent_id.trim() : ''
    let handoffAgentId: string | null = null
    if (rawHandoff) {
      const [memberRows] = await pool.execute(
        'SELECT user_id FROM profiles WHERE account_id = ? AND user_id = ? LIMIT 1',
        [accountId, rawHandoff],
      )
      if (!(memberRows as Array<{ user_id: string }>).length) return bad('handoff_agent_id must be a member of this account')
      handoffAgentId = rawHandoff
    }

    const rawKey = typeof body.api_key === 'string' ? body.api_key.trim() : ''
    const rawEmbeddingsKey = typeof body.embeddings_api_key === 'string' ? body.embeddings_api_key.trim() : ''
    const clearEmbeddingsKey = body.embeddings_api_key === null

    const [existingRows] = await pool.execute(
      'SELECT id, provider, model, api_key FROM ai_configs WHERE account_id = ? LIMIT 1',
      [accountId],
    )
    const existing = (existingRows as Array<{ id: string; provider: AiProvider; model: string; api_key: string }>)[0]
    let apiKeyPlain: string
    if (rawKey) apiKeyPlain = rawKey
    else if (existing?.api_key) {
      try { apiKeyPlain = decrypt(existing.api_key) }
      catch { return bad('Stored API key could not be decrypted — re-enter your key.') }
    } else return bad('api_key is required')

    const credentialsChanged = !existing || rawKey !== '' || provider !== existing.provider || model !== existing.model
    if (credentialsChanged) {
      try {
        await validateAiCredentials({
          provider, model, apiKey: apiKeyPlain, systemPrompt, isActive,
          autoReplyEnabled, autoReplyMaxPerConversation: maxPer,
          handoffAgentId: null, embeddingsApiKey: null,
        })
      } catch (err) {
        if (err instanceof AiError) return NextResponse.json({ error: err.message, code: err.code }, { status: 400 })
        console.error('[ai/config POST] validation error:', err)
        return bad('Could not validate the API key with the provider.')
      }
    }
    if (rawEmbeddingsKey) {
      try { await embedTexts(rawEmbeddingsKey, ['ping']) }
      catch (err) {
        if (err instanceof AiError) return NextResponse.json({ error: `Embeddings key: ${err.message}`, code: err.code }, { status: 400 })
        console.error('[ai/config POST] embeddings validation error:', err)
        return bad('Could not validate the embeddings key.')
      }
    }

    const apiKeyStored = rawKey ? encrypt(rawKey) : existing?.api_key
    let embeddingsStored: string | null | undefined
    if (rawEmbeddingsKey) embeddingsStored = encrypt(rawEmbeddingsKey)
    else if (clearEmbeddingsKey) embeddingsStored = null

    if (existing) {
      const sets = [
        'provider = ?', 'model = ?', 'system_prompt = ?', 'is_active = ?',
        'auto_reply_enabled = ?', 'auto_reply_max_per_conversation = ?', 'api_key = ?',
      ]
      const values: unknown[] = [provider, model, systemPrompt, isActive ? 1 : 0, autoReplyEnabled ? 1 : 0, maxPer, apiKeyStored]
      if (handoffProvided) { sets.push('handoff_agent_id = ?'); values.push(handoffAgentId) }
      if (embeddingsStored !== undefined) { sets.push('embeddings_api_key = ?'); values.push(embeddingsStored) }
      values.push(accountId)
      await pool.query(`UPDATE ai_configs SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP(3) WHERE account_id = ?`, values)
    } else {
      await pool.execute(
        `INSERT INTO ai_configs
         (id, account_id, created_by, provider, model, api_key, system_prompt, is_active,
          auto_reply_enabled, auto_reply_max_per_conversation, handoff_agent_id, embeddings_api_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [randomUUID(), accountId, userId, provider, model, apiKeyStored, systemPrompt,
         isActive ? 1 : 0, autoReplyEnabled ? 1 : 0, maxPer, handoffProvided ? handoffAgentId : null,
         embeddingsStored === undefined ? null : embeddingsStored],
      )
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE() {
  try {
    const { accountId } = await requireRole('admin')
    await pool.execute('DELETE FROM ai_configs WHERE account_id = ?', [accountId])
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
