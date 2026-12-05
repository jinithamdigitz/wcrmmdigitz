import { NextResponse } from 'next/server'
import pool from '@/lib/db/mysql'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/mysql-account'

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount()
    const { searchParams } = new URL(request.url)

    const search = (searchParams.get('search') || '').trim()
    const page = Math.max(1, Number(searchParams.get('page')) || 1)
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize')) || 20))
    const offset = (page - 1) * pageSize

    const tagIds = (searchParams.get('tagIds') || '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)

    const conditions = ['c.account_id = ?']
    const params: (string | number)[] = [ctx.accountId]

    if (search) {
      conditions.push('(c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)')
      const term = `%${search}%`
      params.push(term, term, term)
    }

    if (tagIds.length) {
      conditions.push(`
        c.id IN (
          SELECT ct.contact_id
          FROM contact_tags ct
          INNER JOIN tags t ON t.id = ct.tag_id
          WHERE t.account_id = ?
            AND t.id IN (${tagIds.map(() => '?').join(',')})
          GROUP BY ct.contact_id
          HAVING COUNT(DISTINCT t.id) = ?
        )
      `)
      params.push(ctx.accountId, ...tagIds, tagIds.length)
    }

    const where = conditions.join(' AND ')

    const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM contacts c WHERE ${where}`, params)

    const total = Number((countRows as Array<{ total: number }>)[0]?.total || 0)

    const [contactRows] = await pool.execute(
      `SELECT c.*
       FROM contacts c
       WHERE ${where}
       ORDER BY c.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    )

    const contacts = contactRows as Array<Record<string, unknown> & { id: string }>
    const ids = contacts.map((contact) => contact.id)

    const tagsByContact: Record<string, Array<Record<string, unknown>>> = {}

    if (ids.length) {
      const [tagRows] = await pool.execute(
        `SELECT ct.contact_id, t.id, t.name, t.color
         FROM contact_tags ct
         INNER JOIN tags t ON t.id = ct.tag_id
         WHERE t.account_id = ?
           AND ct.contact_id IN (${ids.map(() => '?').join(',')})`,
        [ctx.accountId, ...ids]
      )

      for (const tag of tagRows as Array<{
        contact_id: string
        id: string
        name: string
        color: string
      }>) {
        ;(tagsByContact[tag.contact_id] ||= []).push({
          id: tag.id,
          name: tag.name,
          color: tag.color,
        })
      }
    }

    return NextResponse.json({
      contacts: contacts.map((contact) => ({
        ...contact,
        tags: tagsByContact[contact.id] || [],
      })),
      total,
      page,
      pageSize,
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const body = await request.json().catch(() => null)
    const rawIds: unknown = body?.ids

    const ids: string[] = Array.isArray(rawIds)
      ? [...new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 36))]
      : []

    if (!ids.length || ids.length > 100) {
      return NextResponse.json({ error: 'Provide between 1 and 100 contact IDs' }, { status: 400 })
    }

    const connection = await pool.getConnection()
    let transactionStarted = false
    try {
      await connection.beginTransaction()
      transactionStarted = true

      const placeholders = ids.map(() => '?').join(',')
      const [contactRows] = await connection.execute(
        `SELECT id
         FROM contacts
         WHERE account_id = ?
           AND id IN (${placeholders})
         FOR UPDATE`,
        [ctx.accountId, ...ids]
      )
      const contactIds = (contactRows as Array<{ id: string }>).map(({ id }) => id)

      if (!contactIds.length) {
        await connection.commit()
        transactionStarted = false
        return NextResponse.json({ success: true, deleted: 0 })
      }

      const contactPlaceholders = contactIds.map(() => '?').join(',')
      await connection.execute(
        `UPDATE flow_runs
         SET contact_id = NULL
         WHERE account_id = ?
           AND contact_id IN (${contactPlaceholders})`,
        [ctx.accountId, ...contactIds]
      )

      const [result] = await connection.execute(
        `DELETE FROM contacts
         WHERE account_id = ?
           AND id IN (${contactPlaceholders})`,
        [ctx.accountId, ...contactIds]
      )
      await connection.commit()
      transactionStarted = false

      return NextResponse.json({
        success: true,
        deleted: (result as { affectedRows: number }).affectedRows,
      })
    } catch (error) {
      if (transactionStarted) {
        try {
          await connection.rollback()
        } catch (rollbackError) {
          console.error('[contacts] Failed to roll back contact deletion', rollbackError)
        }
      }
      return toErrorResponse(error)
    } finally {
      connection.release()
    }
  } catch (error) {
    return toErrorResponse(error)
  }
}
