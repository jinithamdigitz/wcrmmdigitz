"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/db/browser-client";
import { isArrayOf, isRecord } from "@/lib/type-guards";

interface UnreadConversationRow {
  id: string;
  unread_count: number;
}

function isUnreadConversationRow(value: unknown): value is UnreadConversationRow {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.unread_count === "number"
  );
}

/**
 * Count of conversations with at least one unread inbound message for
 * the current user. Used by the sidebar to surface a green dot on the
 * Inbox nav entry when the user is elsewhere in the app.
 *
 * Lives on its own realtime channel (distinct from the inbox page's
 * "inbox-realtime") so both can coexist without sharing state.
 */
export function useTotalUnread(): number {
  const [total, setTotal] = useState(0);

  // Keep a live local mirror of {id: unread_count} so INSERT/UPDATE/DELETE
  // events can adjust the total in O(1) without refetching.
  const countsRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    // Initial load. RLS scopes this to the signed-in user automatically —
    // no explicit user_id filter needed here.
    (async () => {
      const { data, error } = await supabase
        .from("conversations")
        .select("id, unread_count");
      if (cancelled || error || !data) return;

      const map = new Map<string, number>();
      let sum = 0;
      for (const row of isArrayOf(data, isUnreadConversationRow) ? data : []) {
        const n = row.unread_count ?? 0;
        map.set(row.id, n);
        if (n > 0) sum += 1;
      }
      countsRef.current = map;
      setTotal(sum);
    })();

    const channel = supabase
      .channel("total-unread-realtime")
      .on(
        "postgres_changes",
        { table: "conversations" },
        (payload: {
          eventType: string;
          new: unknown;
          old: unknown;
        }) => {
          const map = countsRef.current;
          if (payload.eventType === "DELETE") {
            if (isRecord(payload.old) && typeof payload.old.id === "string") {
              map.delete(payload.old.id);
            }
          } else if (isUnreadConversationRow(payload.new)) {
            map.set(payload.new.id, payload.new.unread_count);
          }
          // Recompute — cheap, conversations per user stay small.
          let sum = 0;
          for (const n of map.values()) if (n > 0) sum += 1;
          setTotal(sum);
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, []);

  return total;
}
