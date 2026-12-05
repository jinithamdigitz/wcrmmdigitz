import 'server-only';

import type { RowDataPacket } from 'mysql2';

import pool from '@/lib/db/mysql';
import {
  MENU_VISIBILITY_ROLES,
  type AccountRole,
  type MenuVisibilityRole,
} from '@/lib/auth/roles';
import {
  getAllMenuIds,
  type MenuVisibilityState,
} from '@/lib/menu-visibility-state';
import {
  SIDEBAR_BOTTOM_ITEMS,
  SIDEBAR_MAIN_ITEMS,
  getMenuRouteAccessIds,
  type SidebarMenuItem,
} from '@/lib/sidebar-navigation';

export const MENU_GROUPS = [
  { items: SIDEBAR_MAIN_ITEMS },
  { items: SIDEBAR_BOTTOM_ITEMS },
] as const;
export const ALL_MENU_IDS = getAllMenuIds(MENU_GROUPS);

interface MenuVisibilityRow extends RowDataPacket {
  role: string;
  menu_key: string;
  is_visible: number | boolean;
}

export type SerializedMenuVisibility = Record<MenuVisibilityRole, Record<string, boolean>>;

export class MenuVisibilityNotFoundError extends Error {
  readonly status = 404 as const;

  constructor() {
    super('Not Found');
    this.name = 'MenuVisibilityNotFoundError';
  }
}

export async function loadAccountMenuVisibility(
  accountId: string,
): Promise<SerializedMenuVisibility> {
  const [rows] = await pool.execute<MenuVisibilityRow[]>(
    `SELECT role, menu_key, is_visible
     FROM account_menu_visibility
     WHERE account_id = ? AND role IN (?, ?, ?)`,
    [accountId, ...MENU_VISIBILITY_ROLES],
  );

  const visibility = Object.fromEntries(
    MENU_VISIBILITY_ROLES.map((role) => [
      role,
      Object.fromEntries(ALL_MENU_IDS.map((menuId) => [menuId, true])),
    ]),
  ) as SerializedMenuVisibility;

  for (const row of rows) {
    if (
      MENU_VISIBILITY_ROLES.includes(row.role as MenuVisibilityRole) &&
      ALL_MENU_IDS.includes(row.menu_key)
    ) {
      visibility[row.role as MenuVisibilityRole][row.menu_key] =
        row.is_visible === true || row.is_visible === 1;
    }
  }

  return visibility;
}

export function deserializeMenuVisibility(
  visibility: SerializedMenuVisibility,
): MenuVisibilityState {
  return Object.fromEntries(
    MENU_VISIBILITY_ROLES.map((role) => [
      role,
      new Set(
        ALL_MENU_IDS.filter((menuId) => visibility[role][menuId] === true),
      ),
    ]),
  ) as MenuVisibilityState;
}

export function normalizeMenuVisibility(
  visibility: SerializedMenuVisibility,
): SerializedMenuVisibility {
  const normalized = Object.fromEntries(
    MENU_VISIBILITY_ROLES.map((role) => [
      role,
      { ...visibility[role] },
    ]),
  ) as SerializedMenuVisibility;

  const syncParent = (
    item: SidebarMenuItem,
    role: MenuVisibilityRole,
  ): boolean => {
    const children = item.children ?? [];
    if (!children.length) return normalized[role][item.href];
    const anyChildVisible = children.some((child) =>
      syncParent(child, role),
    );
    normalized[role][item.href] = anyChildVisible;
    return anyChildVisible;
  };

  for (const role of MENU_VISIBILITY_ROLES) {
    MENU_GROUPS.forEach(({ items }) =>
      items.forEach((item) => syncParent(item, role)),
    );
  }
  return normalized;
}

export function validateMenuVisibility(
  value: unknown,
): SerializedMenuVisibility | null {
  if (!isRecord(value)) return null;
  const result = {} as SerializedMenuVisibility;

  for (const role of MENU_VISIBILITY_ROLES) {
    const roleValue = value[role];
    if (!isRecord(roleValue)) return null;
    if (Object.keys(roleValue).length !== ALL_MENU_IDS.length) return null;

    const normalizedRole: Record<string, boolean> = {};
    for (const menuId of ALL_MENU_IDS) {
      if (typeof roleValue[menuId] !== 'boolean') return null;
      normalizedRole[menuId] = roleValue[menuId];
    }
    if (Object.keys(roleValue).some((menuId) => !ALL_MENU_IDS.includes(menuId))) {
      return null;
    }
    result[role] = normalizedRole;
  }

  if (
    Object.keys(value).some(
      (role) => !MENU_VISIBILITY_ROLES.includes(role as MenuVisibilityRole),
    )
  ) {
    return null;
  }
  return normalizeMenuVisibility(result);
}

export async function canAccessMenuRoute(
  accountId: string,
  role: AccountRole,
  menuHref: string,
): Promise<boolean> {
  if (role === 'owner') return true;
  return canAccessAnyMenuRoute(accountId, role, [menuHref]);
}

export async function canAccessAnyMenuRoute(
  accountId: string,
  role: AccountRole,
  menuHrefs: readonly string[],
): Promise<boolean> {
  if (role === 'owner') return true;
  const visibility = await loadAccountMenuVisibility(accountId);
  return menuHrefs.some((menuHref) =>
    getMenuRouteAccessIds(menuHref).every(
      (menuId) => visibility[role][menuId] === true,
    ),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
