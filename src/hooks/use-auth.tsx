"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { DEFAULT_CURRENCY } from "@/lib/currency";
import {
  canEditSettings as canEditSettingsFor,
  canManageMembers as canManageMembersFor,
  canSendMessages as canSendMessagesFor,
  isAccountRole,
  type AccountRole,
} from "@/lib/auth/roles";

interface AuthUser {
  id: string;
  email: string;
  created_at: string;
}

interface Profile {
  id: string;
  full_name: string | null;
  email: string;
  avatar_url: string | null;
  role: string | null;
  beta_features: string[];
  account_id: string | null;
  account_role: AccountRole | null;
}

interface AccountSummary {
  id: string;
  name: string;
  default_currency: string;
}

export type AccountStatus =
  | "loading"
  | "ready"
  | "unlinked"
  | "error";

interface AuthContextValue {
  user: AuthUser | null;
  profile: Profile | null;
  loading: boolean;
  profileLoading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  accountStatus: AccountStatus;
  accountStatusDetail: string | null;
  accountId: string | null;
  accountRole: AccountRole | null;
  account: AccountSummary | null;
  defaultCurrency: string;
  isOwner: boolean;
  isAdmin: boolean;
  isAgent: boolean;
  isViewer: boolean;
  canManageMembers: boolean;
  canEditSettings: boolean;
  canSendMessages: boolean;
}

interface CurrentUserResponse {
  user: AuthUser;
  profile: {
    id: string;
    full_name: string | null;
    email: string;
    avatar_url: string | null;
    role: string | null;
    beta_features: string[] | null;
    account_id: string | null;
    account_role: string | null;
  };
  account: {
    id: string;
    name: string | null;
  } | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const PROFILE_FETCH_ATTEMPTS = 2;
const PROFILE_FETCH_RETRY_MS = 1500;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(true);
  const [statusDetail, setStatusDetail] = useState<string | null>(null);

  const lastFetchedUserIdRef = useRef<string | null>(null);

  const fetchProfile = useCallback(async (userId: string) => {
    setProfileLoading(true);
    setStatusDetail(null);
    lastFetchedUserIdRef.current = userId;

    try {
      let result: CurrentUserResponse | null = null;
      let lastError = "Unable to load your profile";

      for (let attempt = 1; attempt <= PROFILE_FETCH_ATTEMPTS; attempt++) {
        try {
          const response = await fetch("/api/auth/me", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
          });

          if (response.ok) {
            result = (await response.json()) as CurrentUserResponse;
            break;
          }

          if (response.status === 401) {
            setUser(null);
            setProfile(null);
            setAccount(null);
            lastFetchedUserIdRef.current = null;
            setStatusDetail("Your session has expired. Please sign in again.");
            return;
          }

          const body = await response.json().catch(() => null);
          lastError =
            typeof body?.error === "string"
              ? body.error
              : "Unable to load your profile";

          if (response.status === 404) {
            lastError = "No profile is linked to this user.";
            break;
          }
        } catch (error) {
          lastError =
            error instanceof Error ? error.message : "Profile request failed";
        }

        if (attempt < PROFILE_FETCH_ATTEMPTS) {
          await sleep(PROFILE_FETCH_RETRY_MS);
        }
      }

      if (!result) {
        lastFetchedUserIdRef.current = null;
        setStatusDetail(lastError);
        return;
      }

      if (result.user.id !== userId) {
        setUser(null);
        setProfile(null);
        setAccount(null);
        lastFetchedUserIdRef.current = null;
        setStatusDetail("The authenticated user changed. Please sign in again.");
        return;
      }

      const data = result.profile;
      const accountRole = isAccountRole(data.account_role)
        ? data.account_role
        : null;

      setUser(result.user);

      setProfile({
        id: data.id,
        full_name: data.full_name,
        email: data.email,
        avatar_url: data.avatar_url,
        role: data.role,
        beta_features: data.beta_features ?? [],
        account_id: data.account_id,
        account_role: accountRole,
      });

      setAccount(
        result.account && result.profile.account_id
          ? {
              id: result.account.id,
              name: result.account.name ?? "",
              default_currency: DEFAULT_CURRENCY,
            }
          : null,
      );

      if (!data.account_id || !accountRole) {
        setStatusDetail(
          `Profile ${data.id} has no ${
            !data.account_id ? "account_id" : "account_role"
          }.`,
        );
      }
    } catch (error) {
      console.error("[AuthProvider] fetchProfile failed:", error);
      lastFetchedUserIdRef.current = null;
      setStatusDetail(
        error instanceof Error ? error.message : "Profile fetch failed",
      );
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user?.id) return;
    await fetchProfile(user.id);
  }, [user?.id, fetchProfile]);

  useEffect(() => {
    let mounted = true;

    const safetyTimer = setTimeout(() => {
      if (mounted) {
        setLoading(false);
        setProfileLoading(false);
      }
    }, 5000);

    const init = async () => {
      try {
        const response = await fetch("/api/auth/me", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });

        if (!mounted) return;

        if (response.status === 401) {
          setUser(null);
          setProfile(null);
          setAccount(null);
          setProfileLoading(false);
          return;
        }

        if (!response.ok) {
          const body = await response.json().catch(() => null);
          setStatusDetail(
            typeof body?.error === "string"
              ? body.error
              : "Unable to check your session",
          );
          setProfileLoading(false);
          return;
        }

        const result = (await response.json()) as CurrentUserResponse;

        if (!mounted) return;

        setUser(result.user);
        await fetchProfile(result.user.id);
      } catch (error) {
        if (mounted) {
          console.error("[AuthProvider] Session check failed:", error);
          setStatusDetail("Unable to check your session");
          setProfileLoading(false);
        }
      } finally {
        if (mounted) setLoading(false);
        clearTimeout(safetyTimer);
      }
    };

    void init();

    return () => {
      mounted = false;
      clearTimeout(safetyTimer);
    };
  }, [fetchProfile]);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch (error) {
      console.error("[AuthProvider] Sign-out request failed:", error);
    } finally {
      setUser(null);
      setProfile(null);
      setAccount(null);
      lastFetchedUserIdRef.current = null;
      window.location.href = "/login";
    }
  }, []);

  const derived = useMemo(() => {
    const role = profile?.account_role ?? null;

    return {
      accountRole: role,
      accountId: profile?.account_id ?? null,
      isOwner: role === "owner",
      isAdmin: role === "admin",
      isAgent: role === "agent",
      isViewer: role === "viewer",
      canManageMembers: role ? canManageMembersFor(role) : false,
      canEditSettings: role ? canEditSettingsFor(role) : false,
      canSendMessages: role ? canSendMessagesFor(role) : false,
    };
  }, [profile?.account_role, profile?.account_id]);

  const accountStatus: AccountStatus = !user
    ? "loading"
    : profileLoading
      ? "loading"
      : !profile
        ? "error"
        : derived.accountId && derived.accountRole
          ? "ready"
          : "unlinked";

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        profileLoading,
        signOut,
        refreshProfile,
        account,
        defaultCurrency: account?.default_currency ?? DEFAULT_CURRENCY,
        accountStatus,
        accountStatusDetail: statusDetail,
        ...derived,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);

  if (!ctx) {
    return {
      user: null,
      profile: null,
      loading: false,
      profileLoading: false,
      signOut: async () => {
        window.location.href = "/login";
      },
      refreshProfile: async () => {},
      account: null,
      defaultCurrency: DEFAULT_CURRENCY,
      accountStatus: "loading",
      accountStatusDetail: null,
      accountId: null,
      accountRole: null,
      isOwner: false,
      isAdmin: false,
      isAgent: false,
      isViewer: false,
      canManageMembers: false,
      canEditSettings: false,
      canSendMessages: false,
    };
  }

  return ctx;
}