"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { createClient } from "@/lib/db/browser-client";
import type { Message, Conversation } from "@/types";
import { isRecord } from "@/lib/type-guards";

interface RealtimeEvent<T> {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: T | null;
  old: Partial<T>;
}

interface UseRealtimeOptions {
  channelName: string;
  onMessageEvent?: (event: RealtimeEvent<Message>) => void;
  onConversationEvent?: (event: RealtimeEvent<Conversation>) => void;
  enabled?: boolean;
}

type BrowserRealtimeChannel = ReturnType<
  ReturnType<typeof createClient>["channel"]
>;

const senderTypes = new Set(["customer", "agent", "bot"]);
const contentTypes = new Set([
  "text",
  "image",
  "document",
  "audio",
  "video",
  "location",
  "template",
  "interactive",
]);

function isMessage(value: unknown): value is Message {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.conversation_id === "string" &&
    typeof value.sender_type === "string" &&
    senderTypes.has(value.sender_type) &&
    typeof value.content_type === "string" &&
    contentTypes.has(value.content_type) &&
    typeof value.status === "string" &&
    typeof value.created_at === "string"
  );
}

function isConversation(value: unknown): value is Conversation {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.user_id === "string" &&
    typeof value.contact_id === "string" &&
    typeof value.status === "string" &&
    typeof value.unread_count === "number" &&
    typeof value.created_at === "string" &&
    typeof value.updated_at === "string"
  );
}

export function useRealtime({
  channelName,
  onMessageEvent,
  onConversationEvent,
  enabled = true,
}: UseRealtimeOptions) {
  const channelRef = useRef<BrowserRealtimeChannel | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  // Store latest callbacks in refs to avoid re-subscribing when the
  // parent re-renders with fresh closures. Assigned inside an effect
  // so the mutation doesn't happen during render (React 19's refs
  // rule) — subscribers only read `.current` inside async Realtime
  // callbacks, which always run after the render that updates it.
  const onMessageRef = useRef(onMessageEvent);
  const onConversationRef = useRef(onConversationEvent);
  useEffect(() => {
    onMessageRef.current = onMessageEvent;
    onConversationRef.current = onConversationEvent;
  });

  useEffect(() => {
    if (!enabled) return;

    const supabase = createClient();

    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { table: "messages" },
        (payload: {
          eventType: string;
          new: unknown;
          old: unknown;
        }) => {
          if (payload.eventType === "DELETE" && isMessage(payload.old)) {
            onMessageRef.current?.({
              eventType: "DELETE",
              new: null,
              old: payload.old,
            });
          } else if (
            (payload.eventType === "INSERT" ||
              payload.eventType === "UPDATE") &&
            isMessage(payload.new)
          ) {
            onMessageRef.current?.({
              eventType: payload.eventType,
              new: payload.new,
              old: isMessage(payload.old) ? payload.old : {},
            });
          }
        }
      )
      .on(
        "postgres_changes",
        { table: "conversations" },
        (payload: {
          eventType: string;
          new: unknown;
          old: unknown;
        }) => {
          if (payload.eventType === "DELETE" && isConversation(payload.old)) {
            onConversationRef.current?.({
              eventType: "DELETE",
              new: null,
              old: payload.old,
            });
          } else if (
            (payload.eventType === "INSERT" ||
              payload.eventType === "UPDATE") &&
            isConversation(payload.new)
          ) {
            onConversationRef.current?.({
              eventType: payload.eventType,
              new: payload.new,
              old: isConversation(payload.old) ? payload.old : {},
            });
          }
        }
      )
      .subscribe((status: string) => {
        setIsConnected(status === "SUBSCRIBED");
      });

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
      setIsConnected(false);
    };
  }, [channelName, enabled]);

  const unsubscribe = useCallback(() => {
    if (channelRef.current) {
      const supabase = createClient();
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
      setIsConnected(false);
    }
  }, []);

  return { isConnected, unsubscribe };
}
