'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';

import { useAuth } from '@/hooks/use-auth';
import {
  MENU_VISIBILITY_ROLES,
  type AccountRole,
  type MenuVisibilityRole,
} from '@/lib/auth/roles';
import {
  createInitialMenuVisibilityState,
  getAllMenuIds,
  type MenuVisibilityState,
} from '@/lib/menu-visibility-state';
import {
  SIDEBAR_BOTTOM_ITEMS,
  SIDEBAR_MAIN_ITEMS,
} from '@/lib/sidebar-navigation';

interface MenuVisibilityContextValue {
  visibility: MenuVisibilityState | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<MenuVisibilityState>;
  setVisibility: (visibility: MenuVisibilityState) => void;
}

const MenuVisibilityContext = createContext<MenuVisibilityContextValue | null>(
  null
);

const MENU_IDS = getAllMenuIds([
  { items: SIDEBAR_MAIN_ITEMS },
  { items: SIDEBAR_BOTTOM_ITEMS },
]);

function isSerializedVisibility(
  value: unknown
): value is Record<MenuVisibilityRole, Record<string, boolean>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    MENU_VISIBILITY_ROLES.every((role) => {
      const roleValue = record[role];
      return (
        typeof roleValue === 'object' &&
        roleValue !== null &&
        !Array.isArray(roleValue) &&
        MENU_IDS.every(
          (menuId) =>
            typeof (roleValue as Record<string, unknown>)[menuId] === 'boolean'
        )
      );
    }) && Object.keys(record).length === MENU_VISIBILITY_ROLES.length
  );
}

export function deserializeClientMenuVisibility(
  value: Record<MenuVisibilityRole, Record<string, boolean>>
): MenuVisibilityState {
  return Object.fromEntries(
    MENU_VISIBILITY_ROLES.map((role) => [
      role,
      new Set(MENU_IDS.filter((menuId) => value[role][menuId])),
    ])
  ) as MenuVisibilityState;
}

export function MenuVisibilityProvider({ children }: { children: ReactNode }) {
  const { accountId } = useAuth();
  const [visibility, setVisibility] = useState<MenuVisibilityState | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visibilityAccountId, setVisibilityAccountId] = useState<string | null>(
    null
  );

  const updateVisibility = useCallback(
    (next: MenuVisibilityState) => {
      setVisibility(next);
      setVisibilityAccountId(accountId);
      setError(null);
    },
    [accountId]
  );

  const fetchVisibility = useCallback(async () => {
    const response = await fetch('/api/account/menu-visibility?effective=1', {
      cache: 'no-store',
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        typeof body.error === 'string'
          ? body.error
          : 'Unable to load menu visibility settings.';
      throw new Error(message);
    }
    if (
      typeof body !== 'object' ||
      body === null ||
      !('visibility' in body) ||
      !isSerializedVisibility(body.visibility)
    ) {
      throw new Error('The server returned invalid menu visibility settings.');
    }
    return deserializeClientMenuVisibility(body.visibility);
  }, []);

  const reload = useCallback(async () => {
    const next = await fetchVisibility();
    updateVisibility(next);
    return next;
  }, [fetchVisibility, updateVisibility]);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    void fetchVisibility()
      .then((next) => {
        if (!active) return;
        setVisibility(next);
        setVisibilityAccountId(accountId);
        setError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error(
          '[MenuVisibilityProvider] Failed to load settings:',
          error
        );
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to load menu visibility settings.';
        setError(message);
        setVisibilityAccountId(accountId);
        toast.error(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [accountId, fetchVisibility]);

  const accountVisibility =
    accountId && visibilityAccountId === accountId ? visibility : null;
  const accountError =
    accountId && visibilityAccountId === accountId ? error : null;
  const accountLoading =
    !!accountId && (loading || visibilityAccountId !== accountId);

  const value = useMemo(
    () => ({
      visibility: accountVisibility,
      loading: accountLoading,
      error: accountError,
      reload,
      setVisibility: updateVisibility,
    }),
    [accountError, accountLoading, accountVisibility, reload, updateVisibility]
  );

  return (
    <MenuVisibilityContext.Provider value={value}>
      {children}
    </MenuVisibilityContext.Provider>
  );
}

export function useMenuVisibility(): MenuVisibilityContextValue {
  const context = useContext(MenuVisibilityContext);
  if (context) return context;

  return {
    visibility: createInitialMenuVisibilityState(MENU_IDS),
    loading: false,
    error: null,
    reload: async () => createInitialMenuVisibilityState(MENU_IDS),
    setVisibility: () => {},
  };
}

export function isVisibleForRole(
  itemHref: string,
  role: AccountRole | null,
  visibility: MenuVisibilityState | null
): boolean {
  if (role === 'owner' || !role || !visibility) return true;
  return visibility[role].has(itemHref);
}
