import { NextResponse } from 'next/server';

import pool from '@/lib/db/mysql';
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/mysql-account';
import { MENU_VISIBILITY_ROLES } from '@/lib/auth/roles';
import {
  ALL_MENU_IDS,
  loadAccountMenuVisibility,
  validateMenuVisibility,
} from '@/lib/menu-visibility-store';

export async function GET(request: Request) {
  try {
    const account = await getCurrentAccount();
    const effectiveOnly =
      new URL(request.url).searchParams.get('effective') === '1';
    if (account.role !== 'owner' && !effectiveOnly) {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 });
    }
    const visibility = await loadAccountMenuVisibility(account.accountId);
    if (account.role !== 'owner') {
      return NextResponse.json(
        {
          visibility: Object.fromEntries(
            MENU_VISIBILITY_ROLES.map((role) => [
              role,
              role === account.role
                ? visibility[role]
                : Object.fromEntries(
                    ALL_MENU_IDS.map((menuId) => [menuId, true])
                  ),
            ])
          ),
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    return NextResponse.json(
      { visibility },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const account = await getCurrentAccount();
    if (account.role !== 'owner') {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 });
    }
    const body: unknown = await request.json().catch(() => null);
    const visibility = isRecord(body)
      ? validateMenuVisibility(body.visibility)
      : null;

    if (!visibility) {
      return NextResponse.json(
        { error: 'Invalid menu visibility settings. Reload and try again.' },
        { status: 400 }
      );
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        'SELECT id FROM accounts WHERE id = ? FOR UPDATE',
        [account.accountId]
      );
      await connection.execute(
        'DELETE FROM account_menu_visibility WHERE account_id = ?',
        [account.accountId]
      );

      const placeholders = MENU_VISIBILITY_ROLES.flatMap(() =>
        ALL_MENU_IDS.map(() => '(?, ?, ?, ?, ?)')
      ).join(', ');
      const values = MENU_VISIBILITY_ROLES.flatMap((role) =>
        ALL_MENU_IDS.map((menuId) => [
          account.accountId,
          role,
          menuId,
          visibility[role][menuId] ? 1 : 0,
          account.userId,
        ])
      ).flat();

      await connection.execute(
        `INSERT INTO account_menu_visibility
          (account_id, role, menu_key, is_visible, updated_by_user_id)
         VALUES ${placeholders}`,
        values
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }

    return NextResponse.json({ visibility });
  } catch (error) {
    return toErrorResponse(error);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
