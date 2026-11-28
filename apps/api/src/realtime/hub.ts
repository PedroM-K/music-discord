import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { WebSocket, WebSocketServer } from 'ws';
import type {
  BotCommand,
  DistributiveOmit,
  GuildRuntimeState,
  GuildSettings,
  PlaybackStatus,
  ProviderResolveResult,
  ProviderSearchResult,
  QueueItem,
  UserSession,
  VoiceChannelSummary,
  WsBotInboundMessage,
  WsBotOutboundMessage,
  WsClientMessage,
} from '@music-discord/shared';
import type { ApiConfig } from '../config.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { AddQueueItemInput, DataRepository } from '../storage/repository.js';
import {
  SESSION_COOKIE_NAME,
  constantTimeSecretMatch,
  verifySessionToken,
} from '../security/auth.js';

interface BotLiveGuildState {
  guildName: string;
  connectedVoiceChannelId: string | null;
  connectedVoiceChannelName: string | null;
  availableVoiceChannels: VoiceChannelSummary[];
  status: PlaybackStatus;
  currentTrackId: string | null;
  positionMs: number;
  lastError: string | null;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

export class RealtimeHub {
  private readonly repo: DataRepository;
  private readonly config: ApiConfig;
  private readonly providers?: ProviderRegistry;

  private botSocket: WebSocket | null = null;
  private botConnectedAt: number | null = null;
  private botUptimeMs = 0;
  private botLastHeartbeat = 0;
  private botSupportsYtdlp = false;
  private botGuildIds = new Set<string>();

  private readonly liveByGuild = new Map<string, BotLiveGuildState>();
  private readonly revisions = new Map<string, number>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly clientSocketsByGuild = new Map<string, Set<WebSocket>>();
  private readonly pendingAcks = new Map<
    string,
    { resolve: (res: { ok: boolean; error?: string }) => void; timer: NodeJS.Timeout }
  >();
  private readonly pendingBotResolves = new Map<
    string,
    { resolve: (res: ProviderResolveResult | null) => void; timer: NodeJS.Timeout }
  >();
  private readonly pendingBotSearches = new Map<
    string,
    { resolve: (res: ProviderSearchResult[]) => void; timer: NodeJS.Timeout }
  >();

  constructor(repo: DataRepository, config: ApiConfig, providers?: ProviderRegistry) {
    this.repo = repo;
    this.config = config;
    this.providers = providers;
  }

  public isBotOnline(): boolean {
    return Boolean(this.botSocket && this.botSocket.readyState === 1);
  }

  public botSupportsLocalYtdlp(): boolean {
    return this.isBotOnline() && this.botSupportsYtdlp;
  }

  public getBotGuildIds(): Set<string> {
    return new Set(this.botGuildIds);
  }

  public getUptimeMs(): number {
    if (!this.isBotOnline() || this.botConnectedAt === null) return 0;
    return this.botUptimeMs + (Date.now() - this.botConnectedAt);
  }

  public async withGuildLock<T>(guildId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(guildId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(guildId, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private nextRevision(guildId: string): number {
    const rev = (this.revisions.get(guildId) ?? 0) + 1;
    this.revisions.set(guildId, rev);
    return rev;
  }

  public attachWebSockets(botWss: WebSocketServer, clientWss: WebSocketServer): void {
    botWss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const secret = req.headers['x-bot-secret'];
      const provided = Array.isArray(secret) ? secret[0] : secret;
      if (!constantTimeSecretMatch(provided, this.config.botInternalSecret)) {
        ws.close(1008, 'Unauthorized bot connection');
        return;
      }

      if (this.botSocket && this.botSocket !== ws) {
        try {
          this.botSocket.close(1000, 'Replaced by new bot instance');
        } catch {
          // ignore
        }
      }

      this.botSocket = ws;
      this.botConnectedAt = Date.now();
      this.botLastHeartbeat = Date.now();

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as WsBotInboundMessage;
          this.handleBotMessage(msg).catch((err) => {
            console.error('[RealtimeHub] Error handling bot message:', err);
          });
        } catch (err) {
          console.error('[RealtimeHub] Invalid bot WS payload:', err);
        }
      });

      ws.on('close', () => {
        if (this.botSocket === ws) {
          this.botSocket = null;
          this.botConnectedAt = null;
          this.botSupportsYtdlp = false;
          for (const [, p] of this.pendingBotResolves) {
            clearTimeout(p.timer);
            p.resolve(null);
          }
          this.pendingBotResolves.clear();
          for (const [, p] of this.pendingBotSearches) {
            clearTimeout(p.timer);
            p.resolve([]);
          }
          this.pendingBotSearches.clear();
          for (const guildId of this.botGuildIds) {
            this.broadcastGuildState(guildId).catch((err) => {
              console.error('[RealtimeHub] Error broadcasting offline state:', err);
            });
          }
        }
      });
    });

    clientWss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      const session: UserSession | null = token
        ? verifySessionToken(token, this.config.sessionSecret)
        : null;

      if (!session) {
        ws.close(1008, 'Authentication required');
        return;
      }

      let subscribedGuildId: string | null = null;

      ws.on('message', async (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { type: string; guildId?: string };
          if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong' }));
            return;
          }
          if (msg.type === 'subscribe' && msg.guildId) {
            const allowed = session.guilds.some(
              (g) => g.id === msg.guildId && g.canManageBot
            );
            if (!allowed) {
              const errPayload: WsClientMessage = {
                type: 'error',
                message: 'Sem permissão para acompanhar este servidor.',
              };
              ws.send(JSON.stringify(errPayload));
              return;
            }
            if (subscribedGuildId) {
              this.clientSocketsByGuild.get(subscribedGuildId)?.delete(ws);
            }
            subscribedGuildId = msg.guildId;
            if (!this.clientSocketsByGuild.has(subscribedGuildId)) {
              this.clientSocketsByGuild.set(subscribedGuildId, new Set());
            }
            this.clientSocketsByGuild.get(subscribedGuildId)!.add(ws);
            const state = await this.getGuildState(subscribedGuildId);
            const update: WsClientMessage = { type: 'state:update', state };
            ws.send(JSON.stringify(update));
          }
        } catch {
          // ignore malformed client frame
        }
      });

      ws.on('close', () => {
        if (subscribedGuildId) {
          this.clientSocketsByGuild.get(subscribedGuildId)?.delete(ws);
        }
      });
    });

    // Heartbeat watcher: mark bot offline if stale (> 45s without heartbeat)
    const watcher = setInterval(() => {
      if (this.botSocket && Date.now() - this.botLastHeartbeat > 45000) {
        try {
          this.botSocket.terminate();
        } catch {
          // ignore
        }
        this.botSocket = null;
        for (const guildId of this.botGuildIds) {
          void this.broadcastGuildState(guildId);
        }
      }
    }, 15000);
    watcher.unref();
  }

  private sendToBot(msg: WsBotOutboundMessage): boolean {
    if (!this.botSocket || this.botSocket.readyState !== 1) return false;
    this.botSocket.send(JSON.stringify(msg));
    return true;
  }

  public async dispatchBotCommand(
    command: DistributiveOmit<BotCommand, 'requestId'>,
    waitForAckMs = 3000
  ): Promise<{ sent: boolean; ok: boolean; error?: string }> {
    const requestId = randomUUID();
    const fullCommand = { ...command, requestId } as BotCommand;

    if (!this.isBotOnline()) {
      return { sent: false, ok: false, error: 'O bot Discord está offline no momento.' };
    }

    const ackPromise = new Promise<{ ok: boolean; error?: string }>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(requestId);
        resolve({ ok: true }); // Command sent; bot may still be connecting to voice
      }, waitForAckMs);
      this.pendingAcks.set(requestId, { resolve, timer });
    });

    this.sendToBot({ type: 'api:command', command: fullCommand });
    const ack = await ackPromise;
    return { sent: true, ok: ack.ok, error: ack.error };
  }

  public async resolveUrlViaBot(url: string, timeoutMs = 20000): Promise<ProviderResolveResult | null> {
    if (!this.botSupportsLocalYtdlp()) return null;
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingBotResolves.delete(requestId);
        resolve(null);
      }, timeoutMs);
      this.pendingBotResolves.set(requestId, { resolve, timer });
      this.sendToBot({ type: 'api:resolve_url', requestId, url });
    });
  }

  public async searchYoutubeViaBot(
    query: string,
    limit = 6,
    timeoutMs = 15000
  ): Promise<ProviderSearchResult[]> {
    if (!this.botSupportsLocalYtdlp()) return [];
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingBotSearches.delete(requestId);
        resolve([]);
      }, timeoutMs);
      this.pendingBotSearches.set(requestId, { resolve, timer });
      this.sendToBot({ type: 'api:search_youtube', requestId, query, limit });
    });
  }

  private async handleBotMessage(msg: WsBotInboundMessage): Promise<void> {
    if (msg.type === 'bot:hello') {
      this.botUptimeMs = msg.uptimeMs;
      this.botConnectedAt = Date.now();
      this.botLastHeartbeat = Date.now();
      this.botSupportsYtdlp = Boolean(msg.supportsLocalYtdlp);
      this.botGuildIds = new Set(msg.guildIds);

      for (const guildId of msg.guildIds) {
        await this.pushGuildSnapshotToBot(guildId);
        await this.broadcastGuildState(guildId);
      }
      return;
    }

    if (msg.type === 'bot:resolve_url_result') {
      const pending = this.pendingBotResolves.get(msg.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingBotResolves.delete(msg.requestId);
        pending.resolve(msg.ok && msg.result ? msg.result : null);
      }
      return;
    }

    if (msg.type === 'bot:search_youtube_result') {
      const pending = this.pendingBotSearches.get(msg.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingBotSearches.delete(msg.requestId);
        pending.resolve(msg.ok && msg.results ? msg.results : []);
      }
      return;
    }

    if (msg.type === 'bot:heartbeat') {
      this.botUptimeMs = msg.uptimeMs;
      this.botConnectedAt = Date.now();
      this.botLastHeartbeat = Date.now();
      return;
    }

    if (msg.type === 'bot:command_ack') {
      const pending = this.pendingAcks.get(msg.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingAcks.delete(msg.requestId);
        pending.resolve({ ok: msg.ok, error: msg.error });
      }
      return;
    }

    if (msg.type === 'bot:guild_state') {
      const { state } = msg;
      this.botGuildIds.add(state.guildId);
      this.liveByGuild.set(state.guildId, {
        guildName: state.guildName ?? 'Servidor Discord',
        connectedVoiceChannelId: state.connectedVoiceChannelId,
        connectedVoiceChannelName: state.connectedVoiceChannelName,
        availableVoiceChannels: state.availableVoiceChannels,
        status: state.status,
        currentTrackId: state.currentTrack?.id ?? null,
        positionMs: state.positionMs,
        lastError: state.lastError,
      });

      if (state.guildName) {
        await this.repo.upsertGuildSettings(state.guildId, { guildName: state.guildName });
      }

      await this.repo.upsertPlayerSnapshot({
        guildId: state.guildId,
        currentQueueItemId: state.currentTrack?.id ?? null,
        status: state.status,
        positionMs: state.positionMs,
        voiceChannelId: state.connectedVoiceChannelId,
        voiceChannelName: state.connectedVoiceChannelName,
        revision: this.nextRevision(state.guildId),
      });

      await this.broadcastGuildState(state.guildId);
      return;
    }

    if (msg.type === 'bot:track_finished') {
      await this.handleTrackFinished(
        msg.guildId,
        msg.finishedQueueItemId,
        msg.reason,
        msg.errorMessage
      );
    }
  }

  public async handleTrackFinished(
    guildId: string,
    finishedQueueItemId: string,
    reason: 'ended' | 'segment_ended' | 'error' | 'skipped',
    errorMessage?: string
  ): Promise<GuildRuntimeState> {
    return this.withGuildLock(guildId, async () => {
      const settings = await this.repo.getGuildSettings(guildId);
      let queue = await this.repo.getQueue(guildId);
      const finishedItem = queue.find((q) => q.id === finishedQueueItemId) ?? queue[0] ?? null;

      if (finishedItem && reason !== 'error') {
        await this.repo.pushHistory(guildId, {
          guildId: finishedItem.guildId,
          trackId: finishedItem.trackId,
          title: finishedItem.title,
          artist: finishedItem.artist,
          coverUrl: finishedItem.coverUrl,
          durationMs: finishedItem.durationMs,
          source: finishedItem.source,
          storageKind: finishedItem.storageKind,
          sourceUrl: finishedItem.sourceUrl,
          storagePath: finishedItem.storagePath,
          startMs: finishedItem.startMs,
          endMs: finishedItem.endMs,
          requestedByUserId: finishedItem.requestedByUserId,
          requestedByName: finishedItem.requestedByName,
        });
      }

      let nextItem: QueueItem | null = null;

      if (finishedItem) {
        if (settings.repeatMode === 'track' && reason !== 'skipped' && reason !== 'error') {
          nextItem = finishedItem;
        } else {
          await this.repo.removeQueueItem(guildId, finishedItem.id);
          if (settings.repeatMode === 'queue' && reason !== 'error') {
            await this.repo.addQueueItem({
              guildId: finishedItem.guildId,
              trackId: finishedItem.trackId,
              title: finishedItem.title,
              artist: finishedItem.artist,
              coverUrl: finishedItem.coverUrl,
              durationMs: finishedItem.durationMs,
              source: finishedItem.source,
              storageKind: finishedItem.storageKind,
              sourceUrl: finishedItem.sourceUrl,
              storagePath: finishedItem.storagePath,
              startMs: finishedItem.startMs,
              endMs: finishedItem.endMs,
              requestedByUserId: finishedItem.requestedByUserId,
              requestedByName: finishedItem.requestedByName,
            });
          }

          queue = await this.repo.getQueue(guildId);
          if (queue.length > 0) {
            if (settings.shuffle && queue.length > 1) {
              const randIdx = Math.floor(Math.random() * queue.length);
              const chosen = queue[randIdx];
              const rest = queue.filter((q) => q.id !== chosen.id).map((q) => q.id);
              queue = await this.repo.reorderQueue(guildId, [chosen.id, ...rest]);
            }
            nextItem = queue[0] ?? null;
          } else if (settings.autoplay && reason !== 'error' && this.providers) {
            try {
              const searchQuery =
                finishedItem.artist && !finishedItem.artist.includes('Desconhecido')
                  ? `${finishedItem.artist} music`
                  : finishedItem.title;
              const autoplaySource =
                this.config.nodeEnv === 'production' &&
                !this.config.ytdlpCookiesPath &&
                !this.config.ytdlpCookiesB64
                  ? 'open'
                  : 'all';
              const { results } = await this.providers.search(searchQuery, autoplaySource);
              const candidate = results.find(
                (r) =>
                  r.playable &&
                  r.title.toLowerCase() !== finishedItem.title.toLowerCase()
              );
              if (candidate) {
                nextItem = await this.repo.addQueueItem({
                  guildId,
                  title: candidate.title,
                  artist: candidate.artist,
                  coverUrl: candidate.coverUrl,
                  durationMs: candidate.durationMs,
                  source: candidate.source,
                  storageKind: candidate.storageKind,
                  sourceUrl: candidate.streamUrl ?? candidate.externalUrl,
                  requestedByUserId: 'autoplay',
                  requestedByName: 'Autoplay',
                });
              }
            } catch {
              // ignore autoplay lookup failures
            }
          }
        }
      }

      const live = this.liveByGuild.get(guildId);
      if (live) {
        live.currentTrackId = nextItem?.id ?? null;
        live.positionMs = nextItem?.startMs ?? 0;
        live.status = nextItem ? 'buffering' : 'idle';
        live.lastError = reason === 'error' ? (errorMessage ?? 'Falha ao reproduzir faixa.') : null;
      }

      await this.repo.upsertPlayerSnapshot({
        guildId,
        currentQueueItemId: nextItem?.id ?? null,
        status: nextItem ? 'buffering' : 'idle',
        positionMs: nextItem?.startMs ?? 0,
        voiceChannelId: live?.connectedVoiceChannelId ?? null,
        voiceChannelName: live?.connectedVoiceChannelName ?? null,
        revision: this.nextRevision(guildId),
      });

      await this.pushGuildSnapshotToBot(guildId);
      if (nextItem) {
        await this.dispatchBotCommand({ guildId, type: 'play_now', queueItemId: nextItem.id }, 1500);
      }

      return this.broadcastGuildState(guildId);
    });
  }

  public async enqueueTrack(
    guildId: string,
    input: AddQueueItemInput,
    options?: { playNow?: boolean }
  ): Promise<{ item: QueueItem; state: GuildRuntimeState }> {
    return this.withGuildLock(guildId, async () => {
      const existing = await this.repo.getQueue(guildId);
      const item = await this.repo.addQueueItem({
        ...input,
        insertAtFront: Boolean(options?.playNow),
      });

      const shouldStartPlayback = options?.playNow || existing.length === 0;
      const rev = this.nextRevision(guildId);

      if (shouldStartPlayback) {
        const live = this.liveByGuild.get(guildId);
        await this.repo.upsertPlayerSnapshot({
          guildId,
          currentQueueItemId: item.id,
          status: 'buffering',
          positionMs: item.startMs ?? 0,
          voiceChannelId: live?.connectedVoiceChannelId ?? null,
          voiceChannelName: live?.connectedVoiceChannelName ?? null,
          revision: rev,
        });
      }

      await this.pushGuildSnapshotToBot(guildId);
      if (shouldStartPlayback && this.isBotOnline()) {
        await this.dispatchBotCommand({ guildId, type: 'play_now', queueItemId: item.id }, 1500);
      }

      const state = await this.broadcastGuildState(guildId);
      return { item, state };
    });
  }

  public async playPrevious(guildId: string): Promise<GuildRuntimeState> {
    return this.withGuildLock(guildId, async () => {
      const prev = await this.repo.popHistory(guildId);
      if (!prev) {
        throw new Error('Não há música anterior no histórico deste servidor.');
      }
      const item = await this.repo.addQueueItem({
        ...prev.track,
        guildId,
        insertAtFront: true,
      });

      const live = this.liveByGuild.get(guildId);
      await this.repo.upsertPlayerSnapshot({
        guildId,
        currentQueueItemId: item.id,
        status: 'buffering',
        positionMs: item.startMs ?? 0,
        voiceChannelId: live?.connectedVoiceChannelId ?? null,
        voiceChannelName: live?.connectedVoiceChannelName ?? null,
        revision: this.nextRevision(guildId),
      });

      await this.pushGuildSnapshotToBot(guildId);
      if (this.isBotOnline()) {
        await this.dispatchBotCommand({ guildId, type: 'play_now', queueItemId: item.id }, 1500);
      }
      return this.broadcastGuildState(guildId);
    });
  }

  public async jumpToQueueItem(guildId: string, queueItemId: string): Promise<GuildRuntimeState> {
    return this.withGuildLock(guildId, async () => {
      const queue = await this.repo.getQueue(guildId);
      const target = queue.find((q) => q.id === queueItemId);
      if (!target) {
        throw new Error('Faixa não encontrada na fila.');
      }
      const remaining = queue.filter((q) => q.id !== queueItemId).map((q) => q.id);
      await this.repo.reorderQueue(guildId, [queueItemId, ...remaining]);

      const live = this.liveByGuild.get(guildId);
      await this.repo.upsertPlayerSnapshot({
        guildId,
        currentQueueItemId: target.id,
        status: 'buffering',
        positionMs: target.startMs ?? 0,
        voiceChannelId: live?.connectedVoiceChannelId ?? null,
        voiceChannelName: live?.connectedVoiceChannelName ?? null,
        revision: this.nextRevision(guildId),
      });

      await this.pushGuildSnapshotToBot(guildId);
      if (this.isBotOnline()) {
        await this.dispatchBotCommand({ guildId, type: 'play_now', queueItemId: target.id }, 1500);
      }
      return this.broadcastGuildState(guildId);
    });
  }

  public async updateSettingsAndSync(
    guildId: string,
    patch: Partial<Omit<GuildSettings, 'guildId' | 'updatedAt'>>,
    gradualVolume = true
  ): Promise<GuildRuntimeState> {
    return this.withGuildLock(guildId, async () => {
      const updated = await this.repo.upsertGuildSettings(guildId, patch);
      this.nextRevision(guildId);
      await this.pushGuildSnapshotToBot(guildId);

      if (patch.volume !== undefined && this.isBotOnline()) {
        await this.dispatchBotCommand(
          { guildId, type: 'set_volume', volume: updated.volume, gradual: gradualVolume },
          1000
        );
      }
      if (patch.audioFilter !== undefined && this.isBotOnline()) {
        await this.dispatchBotCommand(
          { guildId, type: 'set_filter', filter: updated.audioFilter },
          1500
        );
      }
      return this.broadcastGuildState(guildId);
    });
  }

  public async pushGuildSnapshotToBot(guildId: string): Promise<void> {
    if (!this.isBotOnline()) return;
    const [queue, settings, snapshot] = await Promise.all([
      this.repo.getQueue(guildId),
      this.repo.getGuildSettings(guildId),
      this.repo.getPlayerSnapshot(guildId),
    ]);
    const currentTrack =
      (snapshot?.currentQueueItemId
        ? queue.find((q) => q.id === snapshot.currentQueueItemId)
        : null) ??
      queue[0] ??
      null;

    this.sendToBot({
      type: 'api:guild_snapshot',
      guildId,
      queue,
      settings,
      currentTrack,
      voiceChannelId: snapshot?.voiceChannelId ?? null,
      revision: this.revisions.get(guildId) ?? snapshot?.revision ?? 0,
    });
  }

  public async getGuildState(guildId: string): Promise<GuildRuntimeState> {
    const [settings, queue, snapshot, historyCount] = await Promise.all([
      this.repo.getGuildSettings(guildId),
      this.repo.getQueue(guildId),
      this.repo.getPlayerSnapshot(guildId),
      this.repo.getHistoryCount(guildId),
    ]);

    const live = this.liveByGuild.get(guildId);
    const currentTrackId = live?.currentTrackId ?? snapshot?.currentQueueItemId ?? queue[0]?.id ?? null;
    const currentTrack =
      (currentTrackId ? queue.find((q) => q.id === currentTrackId) : null) ?? queue[0] ?? null;

    const botOnline = this.isBotOnline();

    return {
      guildId,
      guildName: live?.guildName || settings.guildName,
      botOnline,
      connectedVoiceChannelId: botOnline ? (live?.connectedVoiceChannelId ?? null) : null,
      connectedVoiceChannelName: botOnline ? (live?.connectedVoiceChannelName ?? null) : null,
      availableVoiceChannels: botOnline ? (live?.availableVoiceChannels ?? []) : [],
      status: botOnline ? (live?.status ?? snapshot?.status ?? 'idle') : 'idle',
      currentTrack,
      positionMs: live?.positionMs ?? snapshot?.positionMs ?? (currentTrack?.startMs ?? 0),
      volume: settings.volume,
      repeatMode: settings.repeatMode,
      shuffle: settings.shuffle,
      autoplay: settings.autoplay,
      audioFilter: settings.audioFilter,
      stay247: settings.stay247,
      queue,
      canGoPrevious: historyCount > 0,
      uptimeMs: this.getUptimeMs(),
      revision: this.revisions.get(guildId) ?? snapshot?.revision ?? 0,
      lastError: live?.lastError ?? null,
      updatedAt: new Date().toISOString(),
    };
  }

  public async broadcastGuildState(guildId: string): Promise<GuildRuntimeState> {
    const state = await this.getGuildState(guildId);
    const sockets = this.clientSocketsByGuild.get(guildId);
    if (sockets && sockets.size > 0) {
      const payload = JSON.stringify({ type: 'state:update', state } satisfies WsClientMessage);
      for (const sock of sockets) {
        if (sock.readyState === 1) {
          sock.send(payload);
        }
      }
    }
    return state;
  }
}
