// ============================================================
// GET /api/v1/broadcasts/{id} — broadcast status + counts
// (scope: broadcasts:send).
//
// Poll this after POST /api/v1/broadcasts to watch the fan-out
// progress. `status` moves 'sending' → 'sent'; the delivered/read
// counts continue to climb as Meta delivery webhooks arrive.
// Account-scoped: a foreign id → 404.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import mysqlPool from '@/lib/db/mysql';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireApiKey(request, 'broadcasts:send', {
      includeSupabase: false,
    });
    const { id } = await params;

    let rows: Array<Record<string, unknown>>;
    try {
      const [result] = await mysqlPool.execute(
        `SELECT id, name, template_name, template_language, status,
                total_recipients, sent_count, delivered_count, read_count,
                replied_count, failed_count, created_at, updated_at
         FROM broadcasts WHERE id = ? AND account_id = ? LIMIT 1`,
        [id, ctx.accountId]
      );
      rows = result as Array<Record<string, unknown>>;
    } catch (error) {
      console.error('[api/v1/broadcasts] MySQL read error:', error);
      return fail('internal', 'Failed to read broadcast', 500);
    }
    const data = rows[0];
    if (!data) return fail('not_found', 'Broadcast not found', 404);

    return ok(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
