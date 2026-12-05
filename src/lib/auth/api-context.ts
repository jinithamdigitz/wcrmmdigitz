// ============================================================
// Public API authentication — resolve a request's API key into an
// account context.
//
// This is the machine-to-machine counterpart of `getCurrentAccount`
// (cookie session → account). Where the dashboard authenticates a
// human via Supabase cookies, the public API authenticates a caller
// via `Authorization: Bearer wacrm_live_…`.
//
// Legacy `/api/v1` data routes request the service-role client:
//
//   try {
//     const ctx = await requireApiKey(request, "messages:send");
//     // ctx.supabase   — service-role client for legacy data operations
//     // ctx.accountId  — the key's account; scope every query by it
//     // ctx.scopes     — granted scopes
//     // ctx.keyId      — for logging / the rate-limit bucket
//   } catch (err) {
//     return toApiErrorResponse(err);   // maps ApiError → envelope
//   }
//
// MySQL-only routes should pass `{ includeSupabase: false }`.
//
// Legacy routes need a service-role client because API callers have no
// Supabase session and therefore no `auth.uid()` for RLS. The key lookup
// fixes the account; all downstream queries must still scope by accountId.
// ============================================================

import { findActiveKeyByHash, touchLastUsed } from '@/lib/api-keys/store';
import pool from '@/lib/db/mysql';
import { isAccountRole } from '@/lib/auth/roles';
import { canAccessAnyMenuRoute } from '@/lib/menu-visibility-store';
import { hashApiKey, looksLikeApiKey } from '@/lib/api-keys/keys';
import { hasScope, type ApiScope } from '@/lib/api-keys/scopes';
import {
  ApiError,
  forbidden,
  rateLimited,
  unauthorized,
} from '@/lib/api/v1/respond';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';

interface ApiKeyContextBase {
  /** Discriminant — lets shared logic tell key auth from cookie auth. */
  authType: 'api_key';
  /** The account this key belongs to. */
  accountId: string;
  /** The key row id — for audit logging and the rate-limit bucket. */
  keyId: string;
  /** Scopes granted to this key. */
  scopes: string[];
  /** Who minted the key (null if that user was later removed). */
  createdBy: string | null;
}

export interface ApiKeyContext extends ApiKeyContextBase {
  /** Service-role client for legacy public API data routes. */
  supabase: ReturnType<typeof import('@/lib/db/mysql-admin').mysqlAdmin>;
}

export type ApiKeyContextMySql = ApiKeyContextBase;

/**
 * Extract the bearer token from the `Authorization` header.
 * Tolerates the `Bearer ` prefix being absent (some clients send the
 * bare key) but requires the value to look like one of our keys.
 */
function extractKey(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const value = header.startsWith('Bearer ')
    ? header.slice('Bearer '.length).trim()
    : header.trim();
  return value.length > 0 ? value : null;
}

/**
 * Authenticate a public-API request and (optionally) enforce a
 * single scope. Throws an `ApiError` (mapped to the envelope by
 * `toApiErrorResponse`) on any failure:
 *
 *   401 unauthorized — no key, malformed, unknown, revoked, expired
 *   403 forbidden    — valid key without the required scope
 *   429 rate_limited — per-key budget exhausted
 *
 * On success, bumps `last_used_at` (fire-and-forget) and returns the
 * account context. MySQL-only callers can omit the legacy Supabase
 * client with `{ includeSupabase: false }`.
 */
export function requireApiKey(
  request: Request,
  scope?: ApiScope,
  options?: { includeSupabase?: true }
): Promise<ApiKeyContext>;
export function requireApiKey(
  request: Request,
  scope: ApiScope | undefined,
  options: { includeSupabase: false }
): Promise<ApiKeyContextMySql>;
export async function requireApiKey(
  request: Request,
  scope?: ApiScope,
  options: { includeSupabase?: boolean } = {}
): Promise<ApiKeyContext | ApiKeyContextMySql> {
  const presented = extractKey(request);
  if (!presented || !looksLikeApiKey(presented)) {
    throw unauthorized();
  }

  const row = await findActiveKeyByHash(hashApiKey(presented));
  if (!row) {
    // Covers unknown, revoked, and expired keys alike — we don't
    // distinguish them on the wire so a probe can't learn whether a
    // key ever existed.
    throw unauthorized();
  }

  // Rate-limit per key, before the scope check, so an unauthorized-
  // scope caller still can't hammer the endpoint for free.
  const limit = checkRateLimit(`apikey:${row.id}`, RATE_LIMITS.publicApi);
  if (!limit.success) {
    throw rateLimited(limit);
  }

  if (scope && !hasScope(row.scopes, scope)) {
    throw forbidden(`This API key is missing the '${scope}' scope`);
  }

  const requiredMenus = request.headers
    .get('x-wcrm-required-menus')
    ?.split(',')
    .filter(Boolean);
  if (requiredMenus?.length) {
    if (!row.created_by) {
      throw new ApiError('not_found', 'Not Found', 404);
    }
    const [profileRows] = await pool.execute(
      `SELECT account_role
       FROM profiles
       WHERE user_id = ? AND account_id = ?
       LIMIT 1`,
      [row.created_by, row.account_id]
    );
    const accountRole = (
      profileRows as Array<{ account_role: string | null }>
    )[0]?.account_role;
    if (!accountRole || !isAccountRole(accountRole)) {
      throw new ApiError('not_found', 'Not Found', 404);
    }
    if (
      accountRole !== 'owner' &&
      !(await canAccessAnyMenuRoute(row.account_id, accountRole, requiredMenus))
    ) {
      throw new ApiError('not_found', 'Not Found', 404);
    }
  }

  touchLastUsed(row.id);

  const context: ApiKeyContextBase = {
    authType: 'api_key',
    accountId: row.account_id,
    keyId: row.id,
    scopes: row.scopes,
    createdBy: row.created_by,
  };
  if (options.includeSupabase === false) return context;

  const { mysqlAdmin } = await import('@/lib/db/mysql-admin');
  return { ...context, supabase: mysqlAdmin() };
}
