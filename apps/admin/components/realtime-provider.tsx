"use client";

import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import ReconnectingWebSocket from "partysocket/ws";

export type WsConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline";

export interface RealtimeEvent {
  id: string;
  type: string;
  source: string;
  ts: string;
  data: Record<string, unknown>;
}

export interface RealtimePresence {
  ok?: boolean;
  websocket_clients: number;
  clients_by_type: Record<string, number>;
  clients: Array<{
    id: string;
    client_type: string;
    connected_at: string;
    remote: string;
  }>;
  redis_pubsub_connected: boolean;
  postgres_listen_connected: boolean;
  user_trigger_attached: boolean;
}

export interface RealtimeSnapshot {
  client_id?: string;
  track_total?: number;
  s3_track_total?: number;
  s3?: {
    enabled: boolean;
    configured: boolean;
    active: boolean;
    provider_name: string;
    bucket: string;
  };
  latest_scan?: Record<string, unknown> | null;
  realtime?: RealtimePresence;
}

type EventListener = (event: RealtimeEvent) => void;

interface RealtimeContextValue {
  status: WsConnectionStatus;
  wsUrl: string | null;
  snapshot: RealtimeSnapshot | null;
  presence: RealtimePresence | null;
  events: RealtimeEvent[];
  subscribe: (listener: EventListener) => () => void;
  reconnectNow: () => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

function resolveWsEndpoint(fastApiPort: number, wsUrlOverride: string | null): string {
  if (wsUrlOverride) {
    const url = new URL(wsUrlOverride);
    if (!url.searchParams.has("client")) {
      url.searchParams.set("client", "admin");
    }
    return url.toString();
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.hostname || "127.0.0.1";
  return `${proto}//${host}:${fastApiPort}/ws?client=admin`;
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<WsConnectionStatus>("connecting");
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RealtimeSnapshot | null>(null);
  const [presence, setPresence] = useState<RealtimePresence | null>(null);
  const [events, setEvents] = useState<RealtimeEvent[]>([]);

  const listenersRef = useRef(new Set<EventListener>());
  const socketRef = useRef<ReconnectingWebSocket | null>(null);

  const subscribe = useCallback((listener: EventListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const reconnectNow = useCallback(() => {
    const ws = socketRef.current;
    if (ws) {
      setStatus("reconnecting");
      ws.reconnect();
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let socket: ReconnectingWebSocket | null = null;

    const initSocket = async () => {
      let fastApiPort = 38468;
      let wsUrlOverride: string | null = null;
      try {
        const res = await fetch("/api/realtime/config", { cache: "no-store" });
        if (res.ok) {
          const cfg = (await res.json()) as {
            fastApiPort?: number;
            wsUrlOverride?: string | null;
          };
          if (cfg.fastApiPort) fastApiPort = cfg.fastApiPort;
          wsUrlOverride = cfg.wsUrlOverride ?? null;
        }
      } catch {
        // Use browser hostname + default FastAPI port fallback
      }

      if (disposed) return;

      const endpoint = resolveWsEndpoint(fastApiPort, wsUrlOverride);
      setWsUrl(endpoint);

      socket = new ReconnectingWebSocket(endpoint, [], {
        minReconnectionDelay: 1000,
        maxReconnectionDelay: 10000,
        connectionTimeout: 4000,
      });
      socketRef.current = socket;

      socket.addEventListener("open", () => {
        if (disposed) return;
        setStatus("connected");
      });

      socket.addEventListener("close", () => {
        if (disposed) return;
        setStatus("reconnecting");
      });

      socket.addEventListener("error", () => {
        if (disposed) return;
        setStatus((prev) => (prev === "connected" ? "reconnecting" : "offline"));
      });

      socket.addEventListener("message", (msgEvent) => {
        if (disposed || typeof msgEvent.data !== "string") return;
        try {
          const parsed = JSON.parse(msgEvent.data) as RealtimeEvent;
          if (!parsed || typeof parsed.type !== "string") return;

          if (parsed.type === "heartbeat" || parsed.type === "pong") {
            return;
          }

          if (parsed.type === "hello") {
            const data = parsed.data as RealtimeSnapshot & {
              realtime?: RealtimePresence & { recent_events?: RealtimeEvent[] };
            };
            setSnapshot(data);
            if (data.realtime) {
              setPresence(data.realtime);
              if (Array.isArray(data.realtime.recent_events)) {
                setEvents(data.realtime.recent_events.slice(0, 60));
              }
            }
          } else if (parsed.type === "realtime.presence") {
            setPresence(parsed.data as unknown as RealtimePresence);
          } else {
            setEvents((prev) => [parsed, ...prev].slice(0, 60));
          }

          for (const listener of listenersRef.current) {
            listener(parsed);
          }
        } catch {
          // Ignore malformed frame
        }
      });
    };

    void initSocket();

    return () => {
      disposed = true;
      if (socket) {
        socket.close();
      }
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, []);

  const value = useMemo<RealtimeContextValue>(
    () => ({
      status,
      wsUrl,
      snapshot,
      presence,
      events,
      subscribe,
      reconnectNow,
    }),
    [events, presence, reconnectNow, snapshot, status, subscribe, wsUrl],
  );

  return (
    <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
  );
}

export function useRealtime(): RealtimeContextValue {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error("useRealtime must be used inside RealtimeProvider");
  }
  return ctx;
}
