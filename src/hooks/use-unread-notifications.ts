"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/db/browser-client";
import { isRecord } from "@/lib/type-guards";

/**
 * Count of unread notifications for the current user. Used by the
 * sidebar to surface a badge on the Notifications nav entry.
 *
 * RLS on `notifications` already scopes every read to `auth.uid() =
 * user_id`, so no explicit filter is needed here — same pattern as
 * `useTotalUnread` for conversations.
 */
export function useUnreadNotifications(): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("id")
        .is("read_at", null);
      if (cancelled || error) return;
      setCount(Array.isArray(data) ? data.length : 0);
    })();

    const channel = supabase
      .channel("notifications-unread-count")
      .on(
        "postgres_changes",
        { table: "notifications" },
        (payload: {
          eventType: string;
          new: unknown;
          old: unknown;
        }) => {
          if (payload.eventType === "INSERT") {
            if (isRecord(payload.new) && !payload.new.read_at) setCount((n) => n + 1);
          } else if (payload.eventType === "UPDATE") {
            // Updates here only ever set read_at (marking a notification
            // read). Derive purely from the new row so we don't rely on
            // payload.old columns, which require REPLICA IDENTITY FULL.
            if (isRecord(payload.new) && payload.new.read_at) setCount((n) => Math.max(0, n - 1));
          } else if (payload.eventType === "DELETE") {
            if (isRecord(payload.old) && !payload.old.read_at) setCount((n) => Math.max(0, n - 1));
          }
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, []);

  return count;
}
