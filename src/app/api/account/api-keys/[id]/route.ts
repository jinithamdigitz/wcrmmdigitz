import { NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2';

import pool from '@/lib/db/mysql';
import { requireRole, toErrorResponse } from '@/lib/auth/mysql-account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(
      `admin:apiKeyRevoke:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE api_keys SET revoked_at = CURRENT_TIMESTAMP(3)
       WHERE id = ? AND account_id = ? AND revoked_at IS NULL`,
      [id, ctx.accountId]
    );
    if (result.affectedRows === 0) {
      return NextResponse.json(
        { error: 'API key not found or already revoked' },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
