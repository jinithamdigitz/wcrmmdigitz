import { describe, expect, it } from 'vitest';

import {
  findMenuRequirementsForApiRoute,
  findMenuRequirementsForStorageBucket,
  findMenuRequirementsForQueryTable,
  findMenuRequirementsForRpc,
  findMenuForRoute,
  getMenuRouteAccessIds,
  SIDEBAR_BOTTOM_ITEMS,
  SIDEBAR_MAIN_ITEMS,
} from '@/lib/sidebar-navigation';
import { SETTINGS_SECTIONS } from '@/components/settings/settings-sections';
import { MENU_VISIBILITY_ROLES } from '@/lib/auth/roles';
import {
  createInitialMenuVisibilityState,
  getAllMenuIds,
  getMenuToggleIds,
  isMenuFullyEnabled,
  isMenuPartiallyEnabled,
  setRoleMenuItem,
  setRoleMenuItems,
} from '@/lib/menu-visibility-state';

const menuGroups = [
  { items: SIDEBAR_MAIN_ITEMS },
  { items: SIDEBAR_BOTTOM_ITEMS },
];
const allMenuIds = getAllMenuIds(menuGroups);
const initialState = createInitialMenuVisibilityState(allMenuIds);

describe('menu visibility state', () => {
  it('includes existing nested routes and settings sections without duplicates', () => {
    expect(SIDEBAR_MAIN_ITEMS).toHaveLength(9);
    expect(SIDEBAR_MAIN_ITEMS.map((item) => item.href)).toContain(
      '/broadcasts'
    );
    expect(allMenuIds).toContain('/inbox');
    expect(allMenuIds).toContain('/broadcasts/new');
    expect(allMenuIds).toContain('/broadcasts/[id]');
    expect(allMenuIds).toContain('/automations/new');
    expect(allMenuIds).toContain('/automations/[id]/edit');
    expect(allMenuIds).toContain('/automations/[id]/logs');
    expect(allMenuIds).toContain('/flows/[id]');
    expect(allMenuIds).toContain('/flows/[id]/runs');
    expect(allMenuIds).toContain('/settings?tab=members');
    expect(allMenuIds).toContain('/settings?tab=menu-visibility');
    expect(new Set(allMenuIds).size).toBe(allMenuIds.length);

    const settings = SIDEBAR_BOTTOM_ITEMS[0];
    expect(settings.children?.map((item) => item.href)).toEqual(
      SETTINGS_SECTIONS.map((section) => `/settings?tab=${section}`)
    );
  });

  it('reflects parent state from its own toggle and every submenu', () => {
    const broadcasts = SIDEBAR_MAIN_ITEMS.find(
      (item) => item.href === '/broadcasts'
    );
    expect(broadcasts).toBeDefined();
    if (!broadcasts) throw new Error('Broadcast menu is missing');
    const broadcastIds = getMenuToggleIds(broadcasts);

    const disabled = setRoleMenuItems(
      initialState,
      'admin',
      ['/broadcasts/new'],
      false
    );
    expect(isMenuFullyEnabled(broadcastIds, disabled.admin)).toBe(false);
    expect(isMenuPartiallyEnabled(broadcastIds, disabled.admin)).toBe(true);

    const parentOff = setRoleMenuItems(disabled, 'admin', broadcastIds, false);
    expect(isMenuFullyEnabled(broadcastIds, parentOff.admin)).toBe(false);
    expect(isMenuPartiallyEnabled(broadcastIds, parentOff.admin)).toBe(false);

    const parentOn = setRoleMenuItems(parentOff, 'admin', broadcastIds, true);
    expect(isMenuFullyEnabled(broadcastIds, parentOn.admin)).toBe(true);
  });

  it('sets All for one role without changing other roles', () => {
    const adminOff = setRoleMenuItems(initialState, 'admin', allMenuIds, false);
    expect(isMenuFullyEnabled(allMenuIds, adminOff.admin)).toBe(false);

    const adminOn = setRoleMenuItems(adminOff, 'admin', allMenuIds, true);
    expect(isMenuFullyEnabled(allMenuIds, adminOn.admin)).toBe(true);
    expect(isMenuFullyEnabled(allMenuIds, adminOn.agent)).toBe(true);
    expect(isMenuFullyEnabled(allMenuIds, adminOn.viewer)).toBe(true);
    expect(MENU_VISIBILITY_ROLES).toEqual(['admin', 'agent', 'viewer']);
    expect(Object.keys(initialState)).toEqual(['admin', 'agent', 'viewer']);
  });

  it('keeps individual submenu changes isolated to the selected menu and role', () => {
    const changed = setRoleMenuItems(
      initialState,
      'viewer',
      ['/flows/[id]/runs'],
      false
    );
    expect(changed.viewer.has('/flows/[id]/runs')).toBe(false);
    expect(changed.viewer.has('/flows/[id]')).toBe(true);
  });

  it('synchronizes parent state when an individual submenu changes', () => {
    const broadcasts = SIDEBAR_MAIN_ITEMS.find(
      (item) => item.href === '/broadcasts'
    );
    if (!broadcasts) throw new Error('Broadcast menu is missing');

    const partial = setRoleMenuItem(
      initialState,
      'admin',
      broadcasts.children![0],
      false,
      menuGroups
    );
    expect(partial.admin.has('/broadcasts')).toBe(true);
    expect(
      isMenuPartiallyEnabled(getMenuToggleIds(broadcasts), partial.admin)
    ).toBe(true);

    const allChildrenOff = setRoleMenuItem(
      partial,
      'admin',
      broadcasts,
      false,
      menuGroups
    );
    expect(allChildrenOff.admin.has('/broadcasts')).toBe(false);
    expect(
      isMenuFullyEnabled(getMenuToggleIds(broadcasts), allChildrenOff.admin)
    ).toBe(false);
    expect(
      isMenuPartiallyEnabled(getMenuToggleIds(broadcasts), allChildrenOff.admin)
    ).toBe(false);
  });

  it('resolves concrete routes and legacy settings tabs to their menu policies', () => {
    expect(findMenuForRoute('/automations/abc/logs', '')?.href).toBe(
      '/automations/[id]/logs'
    );
    expect(findMenuForRoute('/contacts/abc', '')?.href).toBe('/contacts');
    expect(findMenuForRoute('/settings', '?tab=custom-fields')?.href).toBe(
      '/settings?tab=fields'
    );
  });

  it('resolves route access to parent and submenu keys for nested routes', () => {
    expect(getMenuRouteAccessIds('/automations/[id]/logs')).toEqual([
      '/automations',
      '/automations/[id]/logs',
    ]);
    expect(findMenuForRoute('/broadcasts/actual-id/extra', '')?.href).toBe(
      '/broadcasts/[id]'
    );
  });

  it('maps associated internal and public APIs to their menu policies', () => {
    expect(
      findMenuRequirementsForApiRoute('/api/contacts/123/tags', 'GET')
    ).toEqual(['/contacts']);
    expect(
      findMenuRequirementsForApiRoute('/api/flows/123/runs', 'GET')
    ).toEqual(['/flows/[id]/runs']);
    expect(
      findMenuRequirementsForApiRoute('/api/automations/123/logs', 'GET')
    ).toEqual(['/automations/[id]/logs']);
    expect(findMenuRequirementsForApiRoute('/api/automations', 'POST')).toEqual(
      ['/automations/new']
    );
    expect(
      findMenuRequirementsForApiRoute('/api/v1/broadcasts', 'POST')
    ).toEqual(['/broadcasts/new']);
    expect(
      findMenuRequirementsForApiRoute('/api/account/api-keys', 'GET')
    ).toEqual(['/settings?tab=api']);
    expect(
      findMenuRequirementsForApiRoute('/api/auth/profile', 'PATCH')
    ).toEqual(['/settings?tab=profile']);
    expect(
      findMenuRequirementsForApiRoute('/api/auth/sessions', 'GET')
    ).toEqual(['/settings?tab=security']);
    expect(
      findMenuRequirementsForApiRoute('/api/automations/engine', 'POST')
    ).toBeNull();
    expect(findMenuRequirementsForQueryTable('flow_runs')).toEqual([
      '/flows/[id]/runs',
    ]);
    expect(findMenuRequirementsForStorageBucket('chat-media')).toEqual([
      '/inbox',
    ]);
    expect(findMenuRequirementsForStorageBucket('flow-media')).toEqual([
      '/flows/[id]',
    ]);
    expect(findMenuRequirementsForStorageBucket('unknown')).toBeNull();
    expect(findMenuRequirementsForQueryTable('messages')).toEqual(['/inbox']);
    expect(
      findMenuRequirementsForRpc('increment_flow_execution_count')
    ).toEqual(['/flows']);
  });
});
