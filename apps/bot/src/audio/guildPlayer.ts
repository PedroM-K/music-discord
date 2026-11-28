import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  type AudioPlayer,
  type AudioResource,
  type VoiceConnection,
} from '@discordjs/voice';
import { ChannelType, type Guild } from 'discord.js';
import type {
  AudioFilter,
  GuildSettings,
  PlaybackStatus,
  QueueItem,
  VoiceChannelSummary,
} from '@music-discord/shared';
import type { BotConfig } from '../config.js';
import {
  SegmentClock,
  computeGradualVolumeSteps,
  spawnFfmpegPcmStream,
} from './ffmpegPipeline.js';

export interface GuildPlayerCallbacks {
  onStateChanged: (guildId: string) => void;
  onTrackFinished: (
    guildId: string,
    finishedQueueItemId: string,
    reason: 'ended' | 'segment_ended' | 'error' | 'skipped',
    errorMessage?: string
  ) => void;
  resolveExternalStreamUrl?: (url: string) => Promise<string | null>;
}

export class GuildPlayer {
  public readonly guildId: string;
  private readonly guild: Guild;
  private readonly config: BotConfig;
  private readonly callbacks: GuildPlayerCallbacks;

  private connection: VoiceConnection | null = null;
  private connectedChannelId: string | null = null;
  private connectedChannelName: string | null = null;

  private readonly player: AudioPlayer;
  private currentResource: AudioResource | null = null;
  private currentFfmpeg: ChildProcessWithoutNullStreams | null = null;
  private currentTrack: QueueItem | null = null;
  private activeInputUrl = '';
  private activeHeaders: Record<string, string> = {};
  private queue: QueueItem[] = [];
  private settings: GuildSettings;
  private currentAppliedVolume: number;

  private status: PlaybackStatus = 'idle';
  private lastError: string | null = null;
  private clock: SegmentClock | null = null;

  private segmentEndTimer: NodeJS.Timeout | null = null;
  private progressInterval: NodeJS.Timeout | null = null;
  private inactivityTimer: NodeJS.Timeout | null = null;
  private volumeRampTimer: NodeJS.Timeout | null = null;
  private suppressIdleFinish = false;

  constructor(guild: Guild, config: BotConfig, callbacks: GuildPlayerCallbacks) {
    this.guildId = guild.id;
    this.guild = guild;
    this.config = config;
    this.callbacks = callbacks;
    this.currentAppliedVolume = 80;
    this.settings = {
      guildId: guild.id,
      guildName: guild.name,
      volume: 80,
      repeatMode: 'off',
      shuffle: false,
      autoplay: false,
      audioFilter: 'off',
      stay247: false,
      inactivityTimeoutMs: config.defaultInactivityTimeoutMs,
      recoverQueueOnRestart: true,
      updatedAt: new Date().toISOString(),
    };

    this.player = createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Pause },
    });

    this.player.on(AudioPlayerStatus.Playing, () => {
      this.status = 'playing';
      this.clock?.start();
      this.scheduleSegmentEndGuard();
      this.startProgressTicker();
      this.clearInactivityTimer();
      this.callbacks.onStateChanged(this.guildId);
    });

    this.player.on(AudioPlayerStatus.Paused, () => {
      if (this.status !== 'stopped' && this.status !== 'idle') {
        this.status = 'paused';
        this.clock?.pause();
        this.clearSegmentEndGuard();
        this.callbacks.onStateChanged(this.guildId);
      }
    });

    this.player.on(AudioPlayerStatus.Idle, () => {
      this.stopProgressTicker();
      this.clearSegmentEndGuard();
      this.cleanupFfmpeg();

      if (this.suppressIdleFinish) {
        this.suppressIdleFinish = false;
        return;
      }

      const finished = this.currentTrack;
      this.currentTrack = null;
      this.currentResource = null;
      this.clock = null;
      this.status = 'idle';
      this.scheduleInactivityDisconnect();
      this.callbacks.onStateChanged(this.guildId);

      if (finished) {
        const reason = finished.endMs !== null ? 'segment_ended' : 'ended';
        this.callbacks.onTrackFinished(this.guildId, finished.id, reason);
      }
    });

    this.player.on('error', (err) => {
      console.error(`[GuildPlayer:${this.guildId}] Erro no player:`, err.message);
      this.lastError = err.message;
      const finished = this.currentTrack;
      this.cleanupCurrentPlayback(true);
      this.status = 'idle';
      this.callbacks.onStateChanged(this.guildId);

      if (finished) {
        this.callbacks.onTrackFinished(this.guildId, finished.id, 'error', err.message);
      }
    });
  }

  public applySnapshot(queue: QueueItem[], settings: GuildSettings, currentTrack: QueueItem | null): void {
    const prevVol = this.settings.volume;
    this.queue = queue;
    this.settings = settings;
    if (prevVol !== settings.volume) {
      this.setVolume(settings.volume, true);
    }
    if (settings.stay247) {
      this.clearInactivityTimer();
    }
    if (!this.currentTrack && currentTrack && this.status === 'idle') {
      this.currentTrack = currentTrack;
    }
  }

  public isConnected(): boolean {
    return Boolean(this.connectedChannelId);
  }

  public getAvailableVoiceChannels(): VoiceChannelSummary[] {
    return this.guild.channels.cache
      .filter((c) => c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice)
      .map((c) => ({
        id: c.id,
        name: c.name,
        memberCount: 'members' in c ? c.members.filter((m) => !m.user.bot).size : 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public getRuntimeState(uptimeMs: number) {
    return {
      guildId: this.guildId,
      guildName: this.guild.name,
      botOnline: true,
      connectedVoiceChannelId: this.connectedChannelId,
      connectedVoiceChannelName: this.connectedChannelName,
      availableVoiceChannels: this.getAvailableVoiceChannels(),
      status: this.status,
      currentTrack: this.currentTrack,
      positionMs: this.clock ? this.clock.getTrackPositionMs() : (this.currentTrack?.startMs ?? 0),
      canGoPrevious: false,
      uptimeMs,
      revision: 0,
      lastError: this.lastError,
      updatedAt: new Date().toISOString(),
    };
  }

  public async joinChannel(voiceChannelId: string): Promise<void> {
    const channel =
      this.guild.channels.cache.get(voiceChannelId) ??
      (await this.guild.channels.fetch(voiceChannelId).catch(() => null));

    if (
      !channel ||
      (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice)
    ) {
      throw new Error('Canal de voz não encontrado.');
    }

    if (this.connection && this.connectedChannelId === channel.id) {
      return;
    }

    if (this.connection) {
      this.connection.destroy();
      this.connection = null;
    }

    const conn = joinVoiceChannel({
      channelId: channel.id,
      guildId: this.guildId,
      adapterCreator: this.guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false,
    });

    conn.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(conn, VoiceConnectionStatus.Signalling, 5000),
          entersState(conn, VoiceConnectionStatus.Connecting, 5000),
        ]);
      } catch {
        this.leaveChannel();
      }
    });

    conn.on('error', (err) => {
      console.error(`[GuildPlayer:${this.guildId}] Erro de conexão de voz:`, err.message);
      this.lastError = `Erro na conexão de voz: ${err.message}`;
      this.callbacks.onStateChanged(this.guildId);
    });

    await entersState(conn, VoiceConnectionStatus.Ready, 15000);
    conn.subscribe(this.player);

    this.connection = conn;
    this.connectedChannelId = channel.id;
    this.connectedChannelName = channel.name;
    this.lastError = null;
    this.scheduleInactivityDisconnect();
    this.callbacks.onStateChanged(this.guildId);
  }

  public leaveChannel(): void {
    this.cleanupCurrentPlayback(true);
    this.clearInactivityTimer();
    if (this.connection) {
      try {
        this.connection.destroy();
      } catch {
        // ignore
      }
      this.connection = null;
    }
    this.connectedChannelId = null;
    this.connectedChannelName = null;
    this.status = 'idle';
    this.currentTrack = null;
    this.callbacks.onStateChanged(this.guildId);
  }

  public async playQueueItem(itemId?: string): Promise<void> {
    const target = itemId
      ? (this.queue.find((q) => q.id === itemId) ?? this.queue[0] ?? null)
      : (this.queue[0] ?? null);

    if (!target) {
      this.stopPlayback();
      return;
    }

    if (!this.connection || !this.connectedChannelId) {
      // Auto-pick first non-empty voice channel if any human is waiting, otherwise report clear error
      const nonEmpty = this.getAvailableVoiceChannels().find((c) => c.memberCount > 0);
      if (nonEmpty) {
        await this.joinChannel(nonEmpty.id);
      } else {
        this.lastError =
          'O bot não está conectado a um canal de voz. Selecione um canal de voz ou use /join.';
        this.callbacks.onStateChanged(this.guildId);
        return;
      }
    }

    this.cleanupCurrentPlayback(true);
    this.clearInactivityTimer();

    let inputUrl = target.sourceUrl ?? '';
    const headers: Record<string, string> = {};

    if (target.storageKind === 'stored_file' && target.storagePath) {
      const url = new URL(`${this.config.apiHttpUrl}/api/internal/media`);
      url.searchParams.set('path', target.storagePath);
      inputUrl = url.toString();
      headers['x-bot-secret'] = this.config.botInternalSecret;
    } else if (
      target.storageKind === 'external_reference' &&
      inputUrl &&
      (target.source === 'youtube' ||
        target.source === 'youtube_music' ||
        target.source === 'soundcloud') &&
      /(youtube\.com|youtu\.be|soundcloud\.com)/i.test(inputUrl) &&
      this.callbacks.resolveExternalStreamUrl
    ) {
      try {
        const fresh = await this.callbacks.resolveExternalStreamUrl(inputUrl);
        if (fresh) inputUrl = fresh;
      } catch (err) {
        this.lastError =
          err instanceof Error ? err.message : 'Falha ao resolver stream da faixa.';
        this.callbacks.onStateChanged(this.guildId);
        this.callbacks.onTrackFinished(this.guildId, target.id, 'error', this.lastError);
        return;
      }
    }

    if (!inputUrl) {
      this.lastError = `A faixa "${target.title}" não possui URL reproduzível.`;
      this.callbacks.onStateChanged(this.guildId);
      this.callbacks.onTrackFinished(this.guildId, target.id, 'error', this.lastError);
      return;
    }

    this.currentTrack = target;
    this.activeInputUrl = inputUrl;
    this.activeHeaders = headers;
    this.startFfmpegAtPosition(target, target.startMs ?? 0);
  }

  private startFfmpegAtPosition(target: QueueItem, startPosMs: number): void {
    this.status = 'buffering';
    this.lastError = null;
    this.clock = new SegmentClock(startPosMs, target.endMs);
    this.callbacks.onStateChanged(this.guildId);

    const ffmpeg = spawnFfmpegPcmStream(this.config.ffmpegPath, {
      inputUrl: this.activeInputUrl,
      startMs: startPosMs,
      endMs: target.endMs,
      headers: this.activeHeaders,
      filter: this.settings.audioFilter,
    });

    let stderrText = '';
    ffmpeg.stderr.on('data', (chunk: Buffer) => {
      stderrText += chunk.toString();
      if (stderrText.length > 500) stderrText = stderrText.slice(-500);
    });

    ffmpeg.on('error', (err) => {
      this.lastError = `Falha ao executar FFmpeg: ${err.message}`;
      this.callbacks.onStateChanged(this.guildId);
    });

    ffmpeg.on('close', (code) => {
      if (code && code !== 0 && !this.suppressIdleFinish && this.currentTrack?.id === target.id) {
        this.lastError = `FFmpeg encerrou com código ${code}: ${stderrText.trim() || 'erro de leitura'}`;
      }
    });

    this.currentFfmpeg = ffmpeg;
    const resource = createAudioResource(ffmpeg.stdout, {
      inputType: StreamType.Raw,
      inlineVolume: true,
    });

    this.currentResource = resource;
    this.currentAppliedVolume = this.settings.volume;
    resource.volume?.setVolumeLogarithmic(this.currentAppliedVolume / 100);

    this.player.play(resource);
  }

  public seek(positionMs: number): void {
    if (!this.currentTrack || !this.activeInputUrl) {
      throw new Error('Nenhuma faixa ativa para avançar ou retroceder.');
    }
    const minMs = this.currentTrack.startMs ?? 0;
    const maxMs = this.currentTrack.endMs ?? this.currentTrack.durationMs ?? null;
    let clamped = Math.max(minMs, Math.round(positionMs));
    if (maxMs !== null) {
      clamped = Math.min(Math.max(minMs, maxMs - 500), clamped);
    }
    this.cleanupCurrentPlayback(true);
    this.startFfmpegAtPosition(this.currentTrack, clamped);
  }

  public setFilter(filter: AudioFilter): void {
    if (this.settings.audioFilter === filter) return;
    this.settings.audioFilter = filter;
    if (this.currentTrack && this.activeInputUrl && (this.status === 'playing' || this.status === 'paused')) {
      const currentPos = this.clock ? this.clock.getTrackPositionMs() : (this.currentTrack.startMs ?? 0);
      this.cleanupCurrentPlayback(true);
      this.startFfmpegAtPosition(this.currentTrack, currentPos);
    }
  }

  public pause(): boolean {
    if (this.status !== 'playing') return false;
    const ok = this.player.pause(true);
    if (ok) {
      this.status = 'paused';
      this.clock?.pause();
      this.clearSegmentEndGuard();
      this.callbacks.onStateChanged(this.guildId);
    }
    return ok;
  }

  public resume(): boolean {
    if (this.status !== 'paused') return false;
    const ok = this.player.unpause();
    if (ok) {
      this.status = 'playing';
      this.clock?.start();
      this.scheduleSegmentEndGuard();
      this.callbacks.onStateChanged(this.guildId);
    }
    return ok;
  }

  public skip(): void {
    const current = this.currentTrack;
    this.cleanupCurrentPlayback(true);
    this.status = 'idle';
    this.currentTrack = null;
    this.callbacks.onStateChanged(this.guildId);
    if (current) {
      this.callbacks.onTrackFinished(this.guildId, current.id, 'skipped');
    }
  }

  public stopPlayback(): void {
    this.cleanupCurrentPlayback(true);
    this.currentTrack = null;
    this.status = 'stopped';
    this.clock = null;
    this.scheduleInactivityDisconnect();
    this.callbacks.onStateChanged(this.guildId);
  }

  public setVolume(targetVolume: number, gradual = true): void {
    const clamped = Math.max(0, Math.min(150, Math.round(targetVolume)));
    this.settings.volume = clamped;

    if (this.volumeRampTimer) {
      clearInterval(this.volumeRampTimer);
      this.volumeRampTimer = null;
    }

    const volumeNode = this.currentResource?.volume;
    if (!volumeNode) {
      this.currentAppliedVolume = clamped;
      return;
    }

    if (!gradual) {
      this.currentAppliedVolume = clamped;
      volumeNode.setVolumeLogarithmic(clamped / 100);
      return;
    }

    const steps = computeGradualVolumeSteps(this.currentAppliedVolume, clamped, 14);
    let idx = 0;
    this.volumeRampTimer = setInterval(() => {
      if (!this.currentResource?.volume || idx >= steps.length) {
        if (this.volumeRampTimer) clearInterval(this.volumeRampTimer);
        this.volumeRampTimer = null;
        return;
      }
      const nextVal = steps[idx++];
      this.currentAppliedVolume = nextVal;
      this.currentResource.volume.setVolumeLogarithmic(nextVal / 100);
    }, 20);
  }

  public handleVoiceChannelOccupancyChange(): void {
    if (!this.connectedChannelId) return;
    const ch = this.guild.channels.cache.get(this.connectedChannelId);
    if (!ch || !ch.isVoiceBased()) return;
    const humans = ch.members.filter((m) => !m.user.bot).size;
    if (humans === 0) {
      this.scheduleInactivityDisconnect();
    } else if (this.status === 'playing') {
      this.clearInactivityTimer();
    }
  }

  private scheduleSegmentEndGuard(): void {
    this.clearSegmentEndGuard();
    if (!this.clock || this.currentTrack?.endMs === null || this.currentTrack?.endMs === undefined) {
      return;
    }
    const remaining = this.clock.getRemainingSegmentMs();
    if (remaining === null) return;

    const targetId = this.currentTrack.id;
    this.segmentEndTimer = setTimeout(() => {
      if (this.currentTrack?.id !== targetId) return;
      console.log(
        `[GuildPlayer:${this.guildId}] Trecho encerrado exatamente no limite (${this.currentTrack.endMs}ms). Avançando...`
      );
      this.cleanupCurrentPlayback(true);
      this.currentTrack = null;
      this.status = 'idle';
      this.clock = null;
      this.callbacks.onStateChanged(this.guildId);
      this.callbacks.onTrackFinished(this.guildId, targetId, 'segment_ended');
    }, remaining + 40);
  }

  private clearSegmentEndGuard(): void {
    if (this.segmentEndTimer) {
      clearTimeout(this.segmentEndTimer);
      this.segmentEndTimer = null;
    }
  }

  private startProgressTicker(): void {
    this.stopProgressTicker();
    this.progressInterval = setInterval(() => {
      if (this.status === 'playing') {
        this.callbacks.onStateChanged(this.guildId);
      }
    }, 1000);
  }

  private stopProgressTicker(): void {
    if (this.progressInterval) {
      clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
  }

  private scheduleInactivityDisconnect(): void {
    this.clearInactivityTimer();
    if (!this.connectedChannelId || this.settings.stay247) return;
    const timeout = this.settings.inactivityTimeoutMs || this.config.defaultInactivityTimeoutMs;
    this.inactivityTimer = setTimeout(() => {
      if (this.status !== 'playing') {
        console.log(`[GuildPlayer:${this.guildId}] Desconectando por inatividade.`);
        this.leaveChannel();
      }
    }, timeout);
  }

  private clearInactivityTimer(): void {
    if (this.inactivityTimer) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
  }

  private cleanupFfmpeg(): void {
    if (this.currentFfmpeg) {
      try {
        this.currentFfmpeg.kill('SIGKILL');
      } catch {
        // ignore
      }
      this.currentFfmpeg = null;
    }
  }

  private cleanupCurrentPlayback(suppressIdle: boolean): void {
    this.stopProgressTicker();
    this.clearSegmentEndGuard();
    if (this.volumeRampTimer) {
      clearInterval(this.volumeRampTimer);
      this.volumeRampTimer = null;
    }
    if (suppressIdle && this.player.state.status !== AudioPlayerStatus.Idle) {
      this.suppressIdleFinish = true;
    }
    this.player.stop(true);
    this.cleanupFfmpeg();
    this.currentResource = null;
  }

  public destroy(): void {
    this.leaveChannel();
  }
}
