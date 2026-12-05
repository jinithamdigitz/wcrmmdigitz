import { NextResponse } from 'next/server';
import pool from '@/lib/db/mysql';
import {
  getCurrentAccount,
  requireMenuVisibility,
  toErrorResponse,
} from '@/lib/auth/mysql-account';
import { mysqlAdmin } from '@/lib/db/mysql-admin';
import { findMenuRequirementsForRpc } from '@/lib/sidebar-navigation';

type SqlParam = string | number | boolean | null;
type RpcArgs = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toSqlParam(value: unknown): SqlParam {
  return typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null
    ? value
    : null;
}

export async function POST(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const parsedBody: unknown = await request.json();
    if (!isRecord(parsedBody)) {
      throw new Error('Invalid RPC request body');
    }

    const name = String(parsedBody.name || '');
    const requiredMenus = findMenuRequirementsForRpc(name);
    if (requiredMenus) {
      await requireMenuVisibility(ctx, requiredMenus);
    }
    const args: RpcArgs = isRecord(parsedBody.args) ? parsedBody.args : {};
    const arg = (key: string) => toSqlParam(args[key]);

    if (name === 'touch_presence') {
      await pool.execute(
        `INSERT INTO member_presence(user_id,account_id,status,last_seen_at)
         VALUES (?,?,?,CURRENT_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE status=VALUES(status),last_seen_at=CURRENT_TIMESTAMP(3)`,
        [
          ctx.userId,
          ctx.accountId,
          typeof args.p_status === 'string' ? args.p_status : 'online',
        ],
      );
      return NextResponse.json({ data: true });
    }

    if (name === 'claim_ai_reply_slot') {
      const [rows] = await pool.execute(
        `UPDATE conversations SET ai_reply_count=ai_reply_count+1
         WHERE id=? AND account_id=?
           AND ai_reply_count<(SELECT auto_reply_max_per_conversation
                               FROM ai_configs WHERE account_id=? LIMIT 1)`,
        [arg('conversation_id'), ctx.accountId, ctx.accountId],
      );
      const affected = (rows as { affectedRows: number }).affectedRows;
      return NextResponse.json({ data: affected > 0 });
    }

    if (name === 'bump_conversation_on_inbound') {
      await pool.execute(
        `UPDATE conversations SET unread_count=COALESCE(unread_count,0)+1,
         last_message_at=CURRENT_TIMESTAMP(3) WHERE id=? AND account_id=?`,
        [arg('p_conversation_id'), ctx.accountId],
      );
      return NextResponse.json({ data: true });
    }

    if (name === 'increment_flow_execution_count') {
      await pool.execute(
        `UPDATE flows SET execution_count=COALESCE(execution_count,0)+1
         WHERE id=? AND account_id=?`,
        [arg('p_flow_id'), ctx.accountId],
      );
      return NextResponse.json({ data: true });
    }

    if (name === 'record_webhook_failure') {
      await pool.execute(
        `UPDATE webhook_endpoints SET failure_count=failure_count+1,
         last_delivery_at=CURRENT_TIMESTAMP(3),
         is_active=CASE WHEN failure_count+1>=? THEN 0 ELSE is_active END
         WHERE id=? AND account_id=?`,
        [arg('max_failures'), arg('endpoint_id'), ctx.accountId],
      );
      return NextResponse.json({ data: true });
    }

    if (name === 'match_ai_knowledge_fts') {
      const { data, error } = await mysqlAdmin().rpc(name, {
        ...args,
        p_account_id: ctx.accountId,
      });
      if (error) {
        console.error('[mysql/rpc] Knowledge full-text search failed:', error);
        return NextResponse.json(
          { error: 'Knowledge search failed' },
          { status: 500 },
        );
      }
      return NextResponse.json({ data });
    }

    if (name === 'match_ai_knowledge_semantic') {
      return NextResponse.json(
        {
          error:
            'Semantic knowledge search is unavailable in the MySQL backend; configure a vector search service to enable it',
        },
        { status: 501 },
      );
    }

    if (name === 'filter_contacts_by_tags') {
      const ids: string[] = Array.isArray(args.p_tag_ids)
        ? (args.p_tag_ids as unknown[]).filter(
            (value): value is string => typeof value === 'string',
          ).slice(0, 100)
        : [];
      const limit = Math.max(1, Math.min(Number(args.p_limit) || 25, 1000));
      const offset = Math.max(0, Number(args.p_offset) || 0);
      const search =
        typeof args.p_search === 'string' && args.p_search.trim()
          ? args.p_search.trim()
          : null;

      if (!ids.length) {
        const where = search
          ? ' AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)'
          : '';
        const params: SqlParam[] = [ctx.accountId];
        if (search) {
          const query = `%${search}%`;
          params.push(query, query, query);
        }
        params.push(limit, offset);
        const sql = `SELECT c.*, COUNT(*) OVER() AS total_count
                     FROM contacts c WHERE c.account_id=?${where}
                     ORDER BY c.created_at DESC LIMIT ? OFFSET ?`;
        const [rows] = await pool.query(sql, params);
        return NextResponse.json({ data: rows });
      }

      const placeholders = ids.map(() => '?').join(',');
      const searchWhere = search
        ? ' AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)'
        : '';
      const params: SqlParam[] = [ctx.accountId, ...ids];
      if (search) {
        const query = `%${search}%`;
        params.push(query, query, query);
      }
      params.push(limit, offset);
      const sql = `SELECT c.*, COUNT(*) OVER() AS total_count
                   FROM contacts c
                   WHERE c.account_id=?
                     AND EXISTS (
                       SELECT 1 FROM contact_tags ct
                       JOIN tags t ON t.id=ct.tag_id AND t.account_id=c.account_id
                       WHERE ct.contact_id=c.id AND ct.tag_id IN (${placeholders})
                     )${searchWhere}
                   ORDER BY c.created_at DESC LIMIT ? OFFSET ?`;
      const [rows] = await pool.query(sql, params);
      return NextResponse.json({ data: rows });
    }

    if (name === 'increment_automation_execution_count') {
      await pool.execute(
        `UPDATE automations SET execution_count=COALESCE(execution_count,0)+1
         WHERE id=? AND account_id=?`,
        [arg('p_automation_id'), ctx.accountId],
      );
      return NextResponse.json({ data: true });
    }

    return NextResponse.json(
      { error: 'Unsupported RPC operation' },
      { status: 404 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
