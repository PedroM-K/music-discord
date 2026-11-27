import { useEffect, useRef, useState } from 'react';
import type { GuildRuntimeState, WsClientMessage } from '@music-discord/shared';
import { api } from './api';

function resolveWsUrl(): string {
  const configured = import.meta.env.VITE_WS_URL as string | undefined;
  if (configured) return configured;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/client`;
}

export function useGuildSocket(guildId: string | null) {
  const [state, setState] = useState<GuildRuntimeState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [displayPositionMs, setDisplayPositionMs] = useState(0);
  const lastSyncTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    if (!guildId) {
      setState(null);
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    api
      .getGuildState(guildId)
      .then((res) => {
        if (!cancelled) {
          setState(res.state);
          setDisplayPositionMs(res.state.positionMs);
          lastSyncTimeRef.current = Date.now();
        }
      })
      .catch(() => {});

    function connect() {
      if (cancelled || !guildId) return;
      ws = new WebSocket(resolveWsUrl());

      ws.onopen = () => {
        setWsConnected(true);
        ws?.send(JSON.stringify({ type: 'subscribe', guildId }));
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as WsClientMessage;
          if (msg.type === 'state:update') {
            setState(msg.state);
            setDisplayPositionMs(msg.state.positionMs);
            lastSyncTimeRef.current = Date.now();
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer) clearInterval(pingTimer);
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      ws?.close();
    };
  }, [guildId]);

  // Smooth local UI interpolation between 1s server ticks while playing
  useEffect(() => {
    if (!state || state.status !== 'playing' || !state.currentTrack) {
      setDisplayPositionMs(state?.positionMs ?? 0);
      return;
    }

    const basePos = state.positionMs;
    const syncAt = lastSyncTimeRef.current;
    const maxPos =
      state.currentTrack.endMs ?? state.currentTrack.durationMs ?? Number.MAX_SAFE_INTEGER;

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - syncAt;
      setDisplayPositionMs(Math.min(maxPos, basePos + elapsed));
    }, 250);

    return () => clearInterval(timer);
  }, [state]);

  return { state, setState, wsConnected, displayPositionMs };
}
