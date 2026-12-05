'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ChevronDown, ChevronRight, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/use-auth';
import {
  MENU_VISIBILITY_ROLES,
  type MenuVisibilityRole,
} from '@/lib/auth/roles';
import {
  createInitialMenuVisibilityState,
  getAllMenuIds,
  getMenuToggleIds,
  isMenuFullyEnabled,
  isMenuPartiallyEnabled,
  setRoleMenuItem,
  setRoleMenuItems,
  type MenuVisibilityState,
} from '@/lib/menu-visibility-state';
import {
  SIDEBAR_BOTTOM_ITEMS,
  SIDEBAR_MAIN_ITEMS,
  type SidebarMenuItem,
} from '@/lib/sidebar-navigation';
import {
  deserializeClientMenuVisibility,
  useMenuVisibility,
} from '@/components/menu-visibility-provider';

import { SettingsPanelHead } from './settings-panel-head';

const ROLE_COLUMN_ORDER = MENU_VISIBILITY_ROLES;
const ROLE_LABELS: Record<MenuVisibilityRole, string> = {
  admin: 'Admin',
  agent: 'Agent',
  viewer: 'Viewer',
};
const MENU_GROUPS = [
  { label: 'Main navigation', items: SIDEBAR_MAIN_ITEMS },
  { label: 'Settings', items: SIDEBAR_BOTTOM_ITEMS },
] as const;
const ALL_MENU_IDS = getAllMenuIds(MENU_GROUPS);

type NavigationHandler = (destination: string) => void;

export function MenuVisibilitySettings({
  navigateTo,
  registerNavigationHandler,
}: {
  navigateTo: NavigationHandler;
  registerNavigationHandler: (
    handler: NavigationHandler | null,
  ) => void;
}) {
  const { accountRole } = useAuth();
  const isOwner = accountRole === 'owner';
  const {
    visibility: savedVisibility,
    loading,
    error,
    reload,
    setVisibility,
  } = useMenuVisibility();
  const [draftVisibility, setDraftVisibility] =
    useState<MenuVisibilityState | null>(null);
  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>(
    () =>
      Object.fromEntries(
        MENU_GROUPS.flatMap(({ items }) =>
          items
            .filter((item) => item.children?.length)
            .map((item) => [item.href, true]),
        ),
      ),
  );
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [pendingDestination, setPendingDestination] = useState<string | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const lastAcceptedLocation = useRef<string | null>(null);

  useEffect(() => {
    if (!savedVisibility) return;
    setDraftVisibility((current) =>
      isDirty(current, savedVisibility)
        ? current
        : cloneVisibility(savedVisibility),
    );
  }, [savedVisibility]);

  const dirty = isOwner && isDirty(draftVisibility, savedVisibility);
  const currentDraft =
    draftVisibility ??
    savedVisibility ??
    createInitialMenuVisibilityState(ALL_MENU_IDS);

  const updateRoleMenus = useCallback(
    (role: MenuVisibilityRole, menuIds: readonly string[], enabled: boolean) => {
      setDraftVisibility((current) =>
        setRoleMenuItems(
          current ?? cloneVisibility(savedVisibility) ??
            createInitialMenuVisibilityState(ALL_MENU_IDS),
          role,
          menuIds,
          enabled,
        ),
      );
    },
    [savedVisibility],
  );

  const updateMenu = useCallback(
    (role: MenuVisibilityRole, item: SidebarMenuItem, enabled: boolean) => {
      setDraftVisibility((current) =>
        setRoleMenuItem(
          current ?? cloneVisibility(savedVisibility) ??
            createInitialMenuVisibilityState(ALL_MENU_IDS),
          role,
          item,
          enabled,
          MENU_GROUPS,
        ),
      );
    },
    [savedVisibility],
  );

  const saveChanges = useCallback(async () => {
    if (!isOwner || !draftVisibility || !dirty || saving) return false;
    setSaving(true);
    try {
      const response = await fetch('/api/account/menu-visibility', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: serializeVisibility(draftVisibility) }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          isRecord(body) && typeof body.error === 'string'
            ? body.error
            : 'Unable to save menu visibility settings.';
        throw new Error(message);
      }
      if (!isRecord(body) || !isSerializedVisibility(body.visibility)) {
        throw new Error('The server returned invalid menu visibility settings.');
      }
      const saved = deserializeClientMenuVisibility(body.visibility);
      setVisibility(saved);
      setDraftVisibility(cloneVisibility(saved));
      setSaveDialogOpen(false);
      toast.success('Menu visibility settings saved successfully.');
      return true;
    } catch (saveError) {
      console.error('[MenuVisibilitySettings] Failed to save settings:', saveError);
      toast.error(
        saveError instanceof Error
          ? saveError.message
          : 'Unable to save menu visibility settings.',
      );
      return false;
    } finally {
      setSaving(false);
    }
  }, [dirty, draftVisibility, isOwner, saving, setVisibility]);

  const discardChanges = useCallback(() => {
    if (savedVisibility) setDraftVisibility(cloneVisibility(savedVisibility));
    setDiscardDialogOpen(false);
  }, [savedVisibility]);

  const requestNavigation = useCallback(
    (destination: string) => {
      if (isOwner && dirty) {
        setPendingDestination(destination);
        setLeaveDialogOpen(true);
        return;
      }
      navigateTo(destination);
    },
    [dirty, isOwner, navigateTo],
  );

  useEffect(() => {
    registerNavigationHandler(requestNavigation);
    return () => registerNavigationHandler(null);
  }, [registerNavigationHandler, requestNavigation]);

  useEffect(() => {
    if (!dirty) return;
    const interceptLink = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (
        anchor.target ||
        anchor.hasAttribute('download') ||
        anchor.origin !== window.location.origin
      ) {
        return;
      }
      const destination = `${anchor.pathname}${anchor.search}${anchor.hash}`;
      if (
        `${window.location.pathname}${window.location.search}${window.location.hash}` ===
        destination
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      requestNavigation(destination);
    };
    document.addEventListener('click', interceptLink, true);
    return () => document.removeEventListener('click', interceptLink, true);
  }, [dirty, requestNavigation]);

  useEffect(() => {
    if (!dirty) {
      lastAcceptedLocation.current = currentLocation();
    }
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    let restoringHistory = false;
    const interceptHistoryNavigation = (event: PopStateEvent) => {
      if (restoringHistory) {
        restoringHistory = false;
        return;
      }
      const destination = currentLocation();
      const acceptedLocation = lastAcceptedLocation.current;
      if (!acceptedLocation || destination === acceptedLocation) return;

      event.stopImmediatePropagation();
      restoringHistory = true;
      window.history.go(1);
      requestNavigation(destination);
    };
    window.addEventListener('popstate', interceptHistoryNavigation, true);
    return () =>
      window.removeEventListener(
        'popstate',
        interceptHistoryNavigation,
        true,
      );
  }, [dirty, requestNavigation]);

  const handleLeaveChoice = useCallback(
    async (choice: 'save' | 'discard' | 'stay') => {
      if (choice === 'stay') {
        setLeaveDialogOpen(false);
        setPendingDestination(null);
        return;
      }
      if (choice === 'discard') {
        const destination = pendingDestination;
        if (savedVisibility) setDraftVisibility(cloneVisibility(savedVisibility));
        setLeaveDialogOpen(false);
        setPendingDestination(null);
        if (destination) navigateTo(destination);
        return;
      }
      if (await saveChanges()) {
        const destination = pendingDestination;
        setLeaveDialogOpen(false);
        setPendingDestination(null);
        if (destination) navigateTo(destination);
      }
    },
    [navigateTo, pendingDestination, saveChanges, savedVisibility],
  );

  const handleRetry = useCallback(async () => {
    setRetrying(true);
    try {
      await reload();
    } catch (reloadError) {
      console.error('[MenuVisibilitySettings] Failed to reload settings:', reloadError);
      toast.error(
        reloadError instanceof Error
          ? reloadError.message
          : 'Unable to load menu visibility settings.',
      );
    } finally {
      setRetrying(false);
    }
  }, [reload]);

  const renderMenu = (item: SidebarMenuItem, depth = 0): ReactNode => {
    const childItems = item.children ?? [];
    const menuIds = getMenuToggleIds(item);
    const isExpanded = expandedMenus[item.href] ?? false;
    const Icon = item.icon;
    const label = item.label;

    return (
      <Fragment key={item.href}>
        <tr className="border-border/70 border-t">
          <th scope="row" className="px-3 py-3 text-left font-medium">
            <div
              className="flex min-w-0 items-center gap-2"
              style={{ paddingInlineStart: depth * 20 }}
            >
              {childItems.length ? (
                <button
                  type="button"
                  aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${label} submenus`}
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedMenus((current) => ({
                      ...current,
                      [item.href]: !isExpanded,
                    }))
                  }
                  className="text-muted-foreground hover:bg-muted hover:text-foreground flex size-6 shrink-0 items-center justify-center rounded"
                >
                  {isExpanded ? (
                    <ChevronDown className="size-4" />
                  ) : (
                    <ChevronRight className="size-4" />
                  )}
                </button>
              ) : (
                <span className="size-6 shrink-0" aria-hidden="true" />
              )}
              <Icon className="text-muted-foreground size-4 shrink-0" />
              <span className="truncate">{label}</span>
            </div>
          </th>
          {ROLE_COLUMN_ORDER.map((role) => {
            const enabledMenus = currentDraft[role];
            const allEnabled = isMenuFullyEnabled(menuIds, enabledMenus);
            const partiallyEnabled = isMenuPartiallyEnabled(
              menuIds,
              enabledMenus,
            );

            return (
              <td key={role} className="px-3 py-3 text-center">
                <Switch
                  checked={allEnabled}
                  disabled={!isOwner || loading || !savedVisibility}
                  aria-checked={partiallyEnabled ? 'mixed' : allEnabled}
                  aria-label={`Toggle ${label} for ${ROLE_LABELS[role]}`}
                  className={
                    partiallyEnabled
                      ? 'data-[unchecked]:bg-primary/50'
                      : undefined
                  }
                  onCheckedChange={(enabled) => updateMenu(role, item, enabled)}
                />
              </td>
            );
          })}
        </tr>
        {childItems.length > 0 && isExpanded
          ? childItems.map((child) => renderMenu(child, depth + 1))
          : null}
      </Fragment>
    );
  };

  const headerAction = isOwner ? (
    <div className="flex flex-wrap gap-2">
      {dirty ? (
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={() => setDiscardDialogOpen(true)}
        >
          Discard Changes
        </Button>
      ) : null}
      <Button
        type="button"
        disabled={!dirty || saving || loading}
        onClick={() => setSaveDialogOpen(true)}
      >
        {saving ? <LoaderCircle className="animate-spin" /> : null}
        Save Changes
      </Button>
    </div>
  ) : null;

  return (
    <section>
      <SettingsPanelHead
        title="Menu Visibility"
        description="Adjust which sidebar menus are available to each role. Changes take effect after they are saved."
        action={headerAction}
      />

      {loading || !savedVisibility ? (
        <Card className="flex min-h-32 items-center justify-center gap-3 p-6 text-sm text-muted-foreground">
          {error ? (
            <div className="flex flex-col items-center gap-3 text-center">
              <p>{error}</p>
              <Button
                type="button"
                variant="outline"
                disabled={retrying}
                onClick={() => void handleRetry()}
              >
                {retrying ? <LoaderCircle className="animate-spin" /> : null}
                Retry
              </Button>
            </div>
          ) : (
            <>
              <LoaderCircle className="size-4 animate-spin" />
              Loading menu visibility settings…
            </>
          )}
        </Card>
      ) : (
        <Card className="gap-0 py-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr className="border-border bg-muted/30 border-b">
                  <th scope="col" className="px-3 py-3 text-left font-semibold">
                    Menu / Submenu
                  </th>
                  {ROLE_COLUMN_ORDER.map((role) => {
                    const allEnabled = isMenuFullyEnabled(
                      ALL_MENU_IDS,
                      currentDraft[role],
                    );

                    return (
                      <th
                        key={role}
                        scope="col"
                        className="min-w-24 px-3 py-3 text-center"
                      >
                        <div className="flex flex-col items-center gap-2">
                          <span className="font-semibold">
                            {ROLE_LABELS[role]}
                          </span>
                          <span className="text-muted-foreground flex items-center gap-2 text-xs font-normal">
                            All
                            <Switch
                              checked={allEnabled}
                              disabled={!isOwner || loading}
                              aria-label={`Toggle all menus for ${ROLE_LABELS[role]}`}
                              onCheckedChange={(enabled) =>
                                updateRoleMenus(role, ALL_MENU_IDS, enabled)
                              }
                            />
                          </span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {MENU_GROUPS.map(({ label, items }) => (
                  <Fragment key={label}>
                    <tr>
                      <th
                        scope="rowgroup"
                        colSpan={ROLE_COLUMN_ORDER.length + 1}
                        className="bg-muted/20 text-muted-foreground px-3 py-2 text-left text-xs font-semibold tracking-wide uppercase"
                      >
                        {label}
                      </th>
                    </tr>
                    {items.map((item) => renderMenu(item))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent showCloseButton={!saving}>
          <DialogHeader>
            <DialogTitle>Save Menu Visibility Changes?</DialogTitle>
            <DialogDescription>
              You have made changes to menu visibility settings. Do you want to
              save these changes?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setSaveDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={saving || !draftVisibility}
              onClick={() => void saveChanges()}
            >
              {saving ? <LoaderCircle className="animate-spin" /> : null}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={discardDialogOpen} onOpenChange={setDiscardDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard Unsaved Changes?</DialogTitle>
            <DialogDescription>
              You have unsaved changes. Are you sure you want to discard them?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDiscardDialogOpen(false)}
            >
              Keep Editing
            </Button>
            <Button type="button" variant="destructive" onClick={discardChanges}>
              Discard Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={leaveDialogOpen}
        onOpenChange={(open) => {
          setLeaveDialogOpen(open);
          if (!open) setPendingDestination(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Unsaved Changes</DialogTitle>
            <DialogDescription>
              You have unsaved changes. Do you want to save them before leaving?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleLeaveChoice('stay')}
            >
              Stay on Page
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleLeaveChoice('discard')}
            >
              Discard Changes
            </Button>
            <Button
              type="button"
              onClick={() => void handleLeaveChoice('save')}
              disabled={saving}
            >
              {saving ? <LoaderCircle className="animate-spin" /> : null}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function isDirty(
  draft: MenuVisibilityState | null,
  saved: MenuVisibilityState | null,
): boolean {
  if (!draft || !saved) return false;
  return   MENU_VISIBILITY_ROLES.some((role) =>
    ALL_MENU_IDS.some((menuId) => draft[role].has(menuId) !== saved[role].has(menuId)),
  );
}

function currentLocation(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function cloneVisibility(
  visibility: MenuVisibilityState | null,
): MenuVisibilityState | null {
  if (!visibility) return null;
  return Object.fromEntries(
    MENU_VISIBILITY_ROLES.map((role) => [role, new Set(visibility[role])]),
  ) as MenuVisibilityState;
}

function serializeVisibility(
  visibility: MenuVisibilityState,
): Record<MenuVisibilityRole, Record<string, boolean>> {
  return Object.fromEntries(
    MENU_VISIBILITY_ROLES.map((role) => [
      role,
      Object.fromEntries(
        ALL_MENU_IDS.map((menuId) => [menuId, visibility[role].has(menuId)]),
      ),
    ]),
  ) as Record<MenuVisibilityRole, Record<string, boolean>>;
}

function isSerializedVisibility(
  value: unknown,
): value is Record<MenuVisibilityRole, Record<string, boolean>> {
  if (!isRecord(value)) return false;
  return (
    MENU_VISIBILITY_ROLES.every(
      (role) => {
        const roleVisibility = value[role];
        return (
          isRecord(roleVisibility) &&
          ALL_MENU_IDS.every(
            (menuId) => typeof roleVisibility[menuId] === 'boolean',
          )
        );
      },
    ) &&
    Object.keys(value).length === MENU_VISIBILITY_ROLES.length
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
