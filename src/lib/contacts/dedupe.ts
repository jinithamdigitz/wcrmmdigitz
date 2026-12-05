import { normalizePhone, phonesMatch } from "@/lib/whatsapp/phone-utils";
import type { DatabaseClient } from "@/lib/db-client";
import { isArrayOf, isRecord } from "@/lib/type-guards";

/**
 * Contact de-duplication helpers, shared by the WhatsApp webhook, the
 * manual contact form, and CSV import so all paths agree on what
 * "same number" means (issue #212).
 *
 * The canonical key is `normalizePhone` (digits-only) — the same form
 * the DB stores in the generated `contacts.phone_normalized` column
 * and enforces unique per account. `phonesMatch` adds trunk-prefix
 * tolerance (last-8-digit match) for the softer "possible duplicate"
 * surfaces.
 */

/** Canonical de-dup key for a phone string (digits only). */
export function normalizeKey(phone: string): string {
  return normalizePhone(phone);
}

/** Minimal shape we need back from a contacts lookup. */
export interface ExistingContact {
  id: string;
  phone: string;
  name?: string | null;
  [key: string]: unknown;
}

function isExistingContact(value: unknown): value is ExistingContact {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.phone === "string"
  );
}

/**
 * Find an existing contact in `accountId` whose phone matches `phone`,
 * or null. Filters the account's rows by the last-8-digit suffix and
 * then applies the strict `phonesMatch` in JS. Keeping suffix matching
 * in JS makes the lookup portable across the browser and MySQL adapters.
 */
export async function findExistingContact(
  db: DatabaseClient,
  accountId: string,
  phone: string,
): Promise<ExistingContact | null> {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;

  const suffix = normalized.length >= 8 ? normalized.slice(-8) : normalized;

  const query = db
    .from("contacts")
    .select("*")
    .eq("account_id", accountId);
  const { data, error } = await query.like("phone", `%${suffix}`);

  if (error || !isArrayOf(data, isExistingContact)) return null;

  return data.find(
    (contact) =>
      contact.phone.endsWith(suffix) && phonesMatch(contact.phone, phone),
  ) ?? null;
}

/**
 * True when an existing contact is an *exact* normalized match for
 * `phone` (vs only a fuzzy trunk-variant match). The form hard-blocks
 * exact matches but only warns on fuzzy ones.
 */
export function isExactMatch(existing: ExistingContact, phone: string): boolean {
  return normalizeKey(existing.phone) === normalizeKey(phone);
}

/**
 * True for a Postgres unique-constraint violation (SQLSTATE 23505).
 * Used as the backstop when the DB unique index rejects a racing or
 * format-equal insert that slipped past the in-app check.
 */
export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? error.code : undefined;
  const message =
    "message" in error && typeof error.message === "string"
      ? error.message
      : "";
  return (
    code === "23505" ||
    code === "ER_DUP_ENTRY" ||
    /duplicate entry/i.test(message)
  );
}

/**
 * De-duplicate parsed CSV rows by normalized phone, keeping the first
 * occurrence of each. Rows with an empty normalized phone can't be a
 * valid contact and are dropped too, but counted separately as
 * `invalid` rather than folded into `duplicates` — they never
 * duplicated anything, and the import result should say so instead of
 * telling the user a contact with a real, unique number was skipped
 * as a dupe.
 */
export function dedupeByPhone<T extends { phone: string }>(
  rows: T[],
): { unique: T[]; duplicates: number; invalid: number } {
  const seen = new Set<string>();
  const unique: T[] = [];
  let duplicates = 0;
  let invalid = 0;

  for (const row of rows) {
    const key = normalizeKey(row.phone);
    if (!key) {
      invalid++;
      continue;
    }
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    unique.push(row);
  }

  return { unique, duplicates, invalid };
}
