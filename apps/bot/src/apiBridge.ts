import WebSocket from 'ws';
import type {
  BotCommand,
  GuildSettings,
  ProviderResolveResult,
  ProviderSearchResult,
  QueueItem,
  WsBotInboundMessage,
  WsBotOutboundMessage,
} from '@music-discord/shared';
import type { BotConfig } from './config.js';

export interface ApiBridgeHandlers {
  getGuildIds: () => string[];
  getUptimeMs: () => number;
  supportsLocalYtdlp: () => boolean;
  onGuildSnapshot: (
    guildId: string,
    queue: QueueItem[],
    settings: GuildSettings,
    currentTrack: QueueItem | null,
    voiceChannelId?: string | null
  ) => Promise<void>;
  onCommand: (command: BotCommand) => Promise<{ ok: boolean; error?: string }>;
  onResolveUrl?: (url: string) => Promise<ProviderResolveResult>;
  onSearchYoutube?: (query: string, limit?: number) => Promise<ProviderSearchResult[]>;
}

export class ApiBridge {
  private readonly config: BotConfig;
  private readonly handlers: ApiBridgeHandlers;

  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(config: BotConfig, handlers: ApiBridgeHandlers) {
    this.config = config;
    this.handlers = handlers;
  }

  public isConnected(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  public start(): void {
    this.stopped = false;
    this.connect();
  }

  public stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.ws) {
      this.ws.close(1000, 'Bot shutdown');
      this.ws = null;
    }
  }

  private connect(): void {
    if (this.stopped) return;

    const ws = new WebSocket(this.config.apiWsUrl, {
      headers: { 'x-bot-secret': this.config.botInternalSecret },
    });
    this.ws = ws;

    ws.on('open', () => {
      this.reconnectAttempts = 0;
      console.log(`[Bot] Conectado à API em tempo real (${this.config.apiWsUrl}).`);

      this.send({
        type: 'bot:hello',
        uptimeMs: this.handlers.getUptimeMs(),
        guildIds: this.handlers.getGuildIds(),
        supportsLocalYtdlp: this.handlers.supportsLocalYtdlp(),
      });

      if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = setInterval(() => {
        this.send({
          type: 'bot:heartbeat',
          uptimeMs: this.handlers.getUptimeMs(),
        });
      }, 15000);
    });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as WsBotOutboundMessage;
        if (msg.type === 'api:guild_snapshot') {
          await this.handlers.onGuildSnapshot(
            msg.guildId,
            msg.queue,
            msg.settings,
            msg.currentTrack,
            msg.voiceChannelId
          );
        } else if (msg.type === 'api:command') {
          const res = await this.handlers.onCommand(msg.command);
          this.send({
            type: 'bot:command_ack',
            requestId: msg.command.requestId,
            guildId: msg.command.guildId,
            ok: res.ok,
            error: res.error,
          });
        } else if (msg.type === 'api:resolve_url') {
          if (!this.handlers.onResolveUrl) {
            this.send({
              type: 'bot:resolve_url_result',
              requestId: msg.requestId,
              ok: false,
              error: 'Resolução local indisponível no agente do bot.',
            });
            return;
          }
          try {
            const result = await this.handlers.onResolveUrl(msg.url);
            this.send({
              type: 'bot:resolve_url_result',
              requestId: msg.requestId,
              ok: true,
              result,
            });
          } catch (err) {
            this.send({
              type: 'bot:resolve_url_result',
              requestId: msg.requestId,
              ok: false,
              error: err instanceof Error ? err.message : 'Falha ao resolver URL no bot.',
            });
          }
        } else if (msg.type === 'api:search_youtube') {
          if (!this.handlers.onSearchYoutube) {
            this.send({
              type: 'bot:search_youtube_result',
              requestId: msg.requestId,
              ok: false,
              error: 'Pesquisa local indisponível no agente do bot.',
            });
            return;
          }
          try {
            const results = await this.handlers.onSearchYoutube(msg.query, msg.limit);
            this.send({
              type: 'bot:search_youtube_result',
              requestId: msg.requestId,
              ok: true,
              results,
            });
          } catch (err) {
            this.send({
              type: 'bot:search_youtube_result',
              requestId: msg.requestId,
              ok: false,
              error: err instanceof Error ? err.message : 'Falha ao pesquisar no YouTube.',
            });
          }
        }
      } catch (err) {
        console.error('[ApiBridge] Erro ao processar mensagem da API:', err);
      }
    });

    ws.on('close', () => {
      if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
      if (!this.stopped) {
        this.scheduleReconnect();
      }
    });

    ws.on('error', (err) => {
      console.warn('[ApiBridge] Erro WS:', err.message);
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.stopped) return;
    const delayMs = Math.min(30000, 1000 * Math.pow(2, Math.min(5, this.reconnectAttempts)));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  public send(msg: WsBotInboundMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public async internalRequest<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.config.apiHttpUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'x-bot-secret': this.config.botInternalSecret,
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(30000),
    });

    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || `Erro da API (${res.status})`);
    }
    return data;
  }
}
