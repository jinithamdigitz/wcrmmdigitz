import { NextResponse } from 'next/server'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import pool from '@/lib/db/mysql'
import { requireRole, toErrorResponse } from '@/lib/auth/mysql-account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { deleteMessageTemplate, editMessageTemplate } from '@/lib/whatsapp/meta-api'
import { validateTemplatePayload, type TemplatePayload } from '@/lib/whatsapp/template-validators'
import { buildMetaTemplatePayload } from '@/lib/whatsapp/template-components'
import { ensureMediaHeaderHandle } from '@/lib/whatsapp/template-header-handle'

/**
 * Per-template lifecycle endpoint.
 *
 * PATCH  — edit an existing Meta-side template (and re-submit). Used
 *          by the "Edit" action on APPROVED rows and the "Resubmit"
 *          action on REJECTED / PAUSED rows. Meta replaces components
 *          wholesale on edit and bumps status back to PENDING.
 *
 * DELETE — remove the template on Meta (when meta_template_id is set,
 *          scoped to a single language variant via hsm_id) AND drop
 *          the local row. Local-only rows skip the Meta call.
 *
 * Initial submission (DRAFT → PENDING) lives at the sibling
 * /submit endpoint — keep this route narrowly about lifecycle of
 * already-submitted templates.
 */

const EDITABLE_STATUSES = new Set(['APPROVED', 'REJECTED', 'PAUSED'])

// uuid v4 plus the looser shape Postgres gen_random_uuid emits.
// We don't need exhaustive RFC parsing — just enough to reject
// "../etc/passwd"-style payloads before they hit Supabase.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface TemplateRow extends RowDataPacket {
  id: string
  name: string
  status: string
  meta_template_id: string | null
  language: string
}

interface WhatsAppConfigRow extends RowDataPacket {
  access_token: string
  waba_id: string | null
}

function isDryRun(): boolean {
  return process.env.WHATSAPP_TEMPLATES_DRY_RUN === 'true' || process.env.WHATSAPP_TEMPLATES_DRY_RUN === '1'
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: 'Invalid template id.' }, { status: 400 })
    }
    const { accountId } = await requireRole('admin')

    let payload: TemplatePayload
    try {
      payload = (await request.json()) as TemplatePayload
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
    }

    const [existingRows] = await pool.execute<TemplateRow[]>(
      `SELECT id, name, status, meta_template_id, language
       FROM message_templates
       WHERE id = ? AND account_id = ?
       LIMIT 1`,
      [id, accountId]
    )
    const existing = existingRows[0]
    if (!existing) {
      return NextResponse.json({ error: 'Template not found.' }, { status: 404 })
    }

    if (!existing.meta_template_id) {
      return NextResponse.json(
        {
          error: 'This template was never submitted to Meta — use New Template to submit it instead.',
        },
        { status: 400 }
      )
    }

    if (!EDITABLE_STATUSES.has(existing.status)) {
      return NextResponse.json(
        {
          error: `Templates in status ${existing.status} cannot be edited. Allowed: APPROVED, REJECTED, PAUSED.`,
        },
        { status: 400 }
      )
    }

    if (payload.category === 'Authentication') {
      return NextResponse.json(
        {
          error: 'AUTHENTICATION templates are not editable here — manage them in Meta WhatsApp Manager.',
        },
        { status: 400 }
      )
    }

    try {
      validateTemplatePayload(payload)
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'Validation failed.' }, { status: 400 })
    }

    if (!isDryRun()) {
      const [configRows] = await pool.execute<WhatsAppConfigRow[]>(
        `SELECT access_token, waba_id
         FROM whatsapp_config
         WHERE account_id = ?
         LIMIT 1`,
        [accountId]
      )
      const config = configRows[0]
      if (!config) {
        return NextResponse.json({ error: 'WhatsApp not configured.' }, { status: 400 })
      }
      const accessToken = decrypt(config.access_token)

      // Media headers (image/video/document) need a fresh Resumable-Upload
      // handle on every edit (Meta replaces components wholesale). Derive
      // from header_media_url.
      try {
        await ensureMediaHeaderHandle(payload, accessToken)
      } catch (e) {
        return NextResponse.json(
          {
            error: e instanceof Error ? e.message : 'Header media upload failed.',
          },
          { status: 400 }
        )
      }

      const metaPayload = buildMetaTemplatePayload(payload)
      try {
        await editMessageTemplate({
          metaTemplateId: existing.meta_template_id,
          accessToken,
          components: metaPayload.components,
        })
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Meta edit failed.'
        await pool.execute(
          `UPDATE message_templates
           SET submission_error = ?, last_submitted_at = CURRENT_TIMESTAMP(3)
           WHERE id = ? AND account_id = ?`,
          [message, id, accountId]
        )
        return NextResponse.json({ error: message }, { status: 502 })
      }
    }

    // Meta accepted the edit — status flips back to PENDING for review.
    await pool.execute(
      `UPDATE message_templates
       SET category = ?, header_type = ?, header_content = ?,
           header_media_url = ?, header_handle = ?, body_text = ?,
           footer_text = ?, buttons = ?, sample_values = ?, status = 'PENDING',
           submission_error = NULL, rejection_reason = NULL,
           last_submitted_at = CURRENT_TIMESTAMP(3),
           updated_at = CURRENT_TIMESTAMP(3)
       WHERE id = ? AND account_id = ?`,
      [
        payload.category,
        payload.header_type ?? null,
        payload.header_content ?? null,
        payload.header_media_url ?? null,
        payload.header_handle ?? null,
        payload.body_text,
        payload.footer_text ?? null,
        payload.buttons == null ? null : JSON.stringify(payload.buttons),
        payload.sample_values == null ? null : JSON.stringify(payload.sample_values),
        id,
        accountId,
      ]
    )
    const [updatedRows] = await pool.execute<RowDataPacket[]>('SELECT * FROM message_templates WHERE id = ? AND account_id = ? LIMIT 1', [id, accountId])
    const row = updatedRows[0]

    if (!row) {
      return NextResponse.json(
        {
          error: 'Edited on Meta but failed to save locally. Run "Sync from Meta" to recover.',
        },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      template: row,
      dry_run: isDryRun(),
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: 'Invalid template id.' }, { status: 400 })
    }
    const { accountId } = await requireRole('admin')
    const [existingRows] = await pool.execute<TemplateRow[]>(
      `SELECT id, name, status, meta_template_id, language
       FROM message_templates
       WHERE id = ? AND account_id = ?
       LIMIT 1`,
      [id, accountId]
    )
    const existing = existingRows[0]
    if (!existing) {
      return NextResponse.json({ error: 'Template not found.' }, { status: 404 })
    }

    if (existing.meta_template_id && !isDryRun()) {
      const [configRows] = await pool.execute<WhatsAppConfigRow[]>(
        `SELECT access_token, waba_id
         FROM whatsapp_config
         WHERE account_id = ?
         LIMIT 1`,
        [accountId]
      )
      const config = configRows[0]
      if (!config || !config.waba_id) {
        return NextResponse.json({ error: 'WhatsApp not configured — cannot delete on Meta.' }, { status: 400 })
      }
      const accessToken = decrypt(config.access_token)
      try {
        await deleteMessageTemplate({
          wabaId: config.waba_id,
          accessToken,
          name: existing.name,
          metaTemplateId: existing.meta_template_id,
        })
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Meta delete failed.'
        return NextResponse.json({ error: message }, { status: 502 })
      }
    }

    const [deleteResult] = await pool.execute<ResultSetHeader>('DELETE FROM message_templates WHERE id = ? AND account_id = ?', [id, accountId])
    if (deleteResult.affectedRows !== 1) {
      return NextResponse.json(
        {
          error: 'Deleted on Meta but failed to delete locally.',
        },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true, dry_run: isDryRun() })
  } catch (error) {
    return toErrorResponse(error)
  }
}
