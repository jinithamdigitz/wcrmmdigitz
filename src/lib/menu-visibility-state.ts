import type { MenuVisibilityRole } from '@/lib/auth/roles';
import type { SidebarMenuItem } from '@/lib/sidebar-navigation';

export type MenuVisibilityState = Record<MenuVisibilityRole, Set<string>>;

export function getMenuTreeIds(item: SidebarMenuItem): string[] {
  return [item.href, ...(item.children ?? []).flatMap(getMenuTreeIds)];
}

export function getMenuToggleIds(item: SidebarMenuItem): string[] {
  return getMenuTreeIds(item);
}

export function getMenuChildIds(item: SidebarMenuItem): string[] {
  return (item.children ?? []).flatMap(getMenuTreeIds);
}

export function getAllMenuIds(
  groups: readonly { items: readonly SidebarMenuItem[] }[]
): string[] {
  return [
    ...new Set(groups.flatMap(({ items }) => items.flatMap(getMenuTreeIds))),
  ];
}

export function createInitialMenuVisibilityState(
  menuIds: readonly string[]
): MenuVisibilityState {
  const enabledMenus = () => new Set(menuIds);
  return { admin: enabledMenus(), agent: enabledMenus(), viewer: enabledMenus() };
}

export function setRoleMenuItems(
  current: MenuVisibilityState,
  role: MenuVisibilityRole,
  menuIds: readonly string[],
  enabled: boolean
): MenuVisibilityState {
  const next = new Set(current[role]);
  for (const menuId of menuIds) {
    if (enabled) next.add(menuId);
    else next.delete(menuId);
  }
  return { ...current, [role]: next };
}

export function setRoleMenuItem(
  current: MenuVisibilityState,
  role: MenuVisibilityRole,
  item: SidebarMenuItem,
  enabled: boolean,
  groups: readonly { items: readonly SidebarMenuItem[] }[],
): MenuVisibilityState {
  const next = new Set(current[role]);
  for (const menuId of getMenuToggleIds(item)) {
    if (enabled) next.add(menuId);
    else next.delete(menuId);
  }

  const syncParent = (parent: SidebarMenuItem): boolean => {
    const children = parent.children ?? [];
    if (!children.length) return next.has(parent.href);
    const anyChildVisible = children.some(syncParent);
    if (anyChildVisible) next.add(parent.href);
    else next.delete(parent.href);
    return anyChildVisible;
  };
  groups.forEach(({ items }) => items.forEach(syncParent));

  return { ...current, [role]: next };
}

export function isMenuFullyEnabled(
  menuIds: readonly string[],
  enabledMenus: ReadonlySet<string>
): boolean {
  return menuIds.every((menuId) => enabledMenus.has(menuId));
}

export function isMenuPartiallyEnabled(
  menuIds: readonly string[],
  enabledMenus: ReadonlySet<string>
): boolean {
  return (
    menuIds.some((menuId) => enabledMenus.has(menuId)) &&
    !isMenuFullyEnabled(menuIds, enabledMenus)
  );
}
