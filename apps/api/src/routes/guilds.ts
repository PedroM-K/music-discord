import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  AddPlaylistTrackSchema,
  AddQueueItemSchema,
  CreateLibraryTrackSchema,
  CreatePlaylistSchema,
  ReorderPlaylistTracksSchema,
  ReorderQueueSchema,
  UpdateGuildSettingsSchema,
  UpdateLibraryTrackSchema,
  UpdatePlaylistSchema,
  UpdateQueueItemClipSchema,
  validateClipRange,
} from '@music-discord/shared';
import type { ApiConfig } from '../config.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { RealtimeHub } from '../realtime/hub.js';
import { requireGuildAccess, type AuthenticatedRequest } from '../security/auth.js';
import { validateAudioMagicBytes, type AudioFileStore } from '../storage/fileStorage.js';
import type { DataRepository } from '../storage/repository.js';

export function createGuildsRouter(
  config: ApiConfig,
  repo: DataRepository,
  fileStore: AudioFileStore,
  hub: RealtimeHub,
  providers: ProviderRegistry
): Router {
  const router = Router();

  async function resolveStreamForQueue(
    source: string,
    storageKind: 'stored_file' | 'external_reference',
    rawUrl: string | null
  ): Promise<{ ok: boolean; streamUrl: string | null; durationMs?: number | null; error?: string }> {
    if (storageKind === 'stored_file') {
      return { ok: true, streamUrl: null };
    }
    if (source === 'spotify') {
      return {
        ok: false,
        streamUrl: null,
        error:
          'Faixas do Spotify são protegidas por DRM e não podem ser reproduzidas diretamente. Use "Buscar versão reproduzível" ou envie um arquivo próprio.',
      };
    }
    if (!rawUrl) {
      return { ok: false, streamUrl: null, error: 'Esta faixa não possui fonte de áudio reproduzível.' };
    }
    if (
      (source === 'youtube' || source === 'youtube_music' || source === 'soundcloud') &&
      providers.canHandleExternalWebpage(rawUrl)
    ) {
      const resolved = await providers.resolveUrl(rawUrl);
      if (!resolved.playable || !resolved.streamUrl) {
        return {
          ok: false,
          streamUrl: null,
          error:
            resolved.complianceNote ||
            'Não foi possível resolver o fluxo de áudio desta faixa no momento.',
        };
      }
      return {
        ok: true,
        streamUrl: resolved.streamUrl,
        durationMs: resolved.durationMs,
      };
    }
    return { ok: true, streamUrl: rawUrl };
  }

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadMb * 1024 * 1024 },
  });

  router.use('/:guildId', requireGuildAccess);

  // --- Estado e Configurações ---
  router.get('/:guildId/state', async (req, res) => {
    const guildId = String(req.params.guildId);
    const state = await hub.getGuildState(guildId);
    res.json({ state });
  });

  router.get('/:guildId/settings', async (req, res) => {
    const guildId = String(req.params.guildId);
    const settings = await repo.getGuildSettings(guildId);
    res.json({ settings });
  });

  router.patch('/:guildId/settings', async (req, res) => {
    const guildId = String(req.params.guildId);
    const parsed = UpdateGuildSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }
    const state = await hub.updateSettingsAndSync(guildId, parsed.data, true);
    res.json({ state });
  });

  // --- Controles do Player ---
  router.post('/:guildId/player/join', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const bodySchema = z.object({ voiceChannelId: z.string().min(1) });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Informe voiceChannelId.' });
      return;
    }
    const result = await hub.dispatchBotCommand({
      guildId,
      type: 'join',
      voiceChannelId: parsed.data.voiceChannelId,
      requestedByUserId: req.userSession!.userId,
      requestedByName: req.userSession!.globalName || req.userSession!.username,
    });
    if (!result.sent || !result.ok) {
      res.status(result.sent ? 400 : 503).json({ error: result.error ?? 'Falha ao entrar no canal.' });
      return;
    }
    res.json({ state: await hub.getGuildState(guildId) });
  });

  router.post('/:guildId/player/leave', async (req, res) => {
    const guildId = String(req.params.guildId);
    const result = await hub.dispatchBotCommand({ guildId, type: 'leave' });
    if (!result.sent) {
      res.status(503).json({ error: result.error });
      return;
    }
    res.json({ state: await hub.getGuildState(guildId) });
  });

  router.post('/:guildId/player/play', async (req, res) => {
    const guildId = String(req.params.guildId);
    const bodySchema = z.object({ queueItemId: z.string().uuid().optional() }).optional();
    const parsed = bodySchema.safeParse(req.body);
    const queueItemId = parsed.success ? parsed.data?.queueItemId : undefined;

    if (queueItemId) {
      try {
        const state = await hub.jumpToQueueItem(guildId, queueItemId);
        res.json({ state });
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'Item não encontrado.' });
      }
      return;
    }

    const queue = await repo.getQueue(guildId);
    if (queue.length === 0) {
      res.status(400).json({ error: 'A fila está vazia. Adicione uma música primeiro.' });
      return;
    }

    const result = await hub.dispatchBotCommand({
      guildId,
      type: 'play_now',
      queueItemId: queue[0].id,
    });
    if (!result.sent || !result.ok) {
      res.status(result.sent ? 400 : 503).json({ error: result.error ?? 'Falha ao reproduzir.' });
      return;
    }
    res.json({ state: await hub.getGuildState(guildId) });
  });

  router.post('/:guildId/player/pause', async (req, res) => {
    const guildId = String(req.params.guildId);
    const result = await hub.dispatchBotCommand({ guildId, type: 'pause' });
    if (!result.sent) {
      res.status(503).json({ error: result.error });
      return;
    }
    res.json({ state: await hub.getGuildState(guildId) });
  });

  router.post('/:guildId/player/resume', async (req, res) => {
    const guildId = String(req.params.guildId);
    const result = await hub.dispatchBotCommand({ guildId, type: 'resume' });
    if (!result.sent) {
      res.status(503).json({ error: result.error });
      return;
    }
    res.json({ state: await hub.getGuildState(guildId) });
  });

  router.post('/:guildId/player/skip', async (req, res) => {
    const guildId = String(req.params.guildId);
    const queue = await repo.getQueue(guildId);
    if (queue.length === 0) {
      res.status(400).json({ error: 'Não há música na fila para pular.' });
      return;
    }
    if (hub.isBotOnline()) {
      await hub.dispatchBotCommand({ guildId, type: 'skip' }, 1500);
      res.json({ state: await hub.getGuildState(guildId) });
      return;
    }
    const state = await hub.handleTrackFinished(guildId, queue[0].id, 'skipped');
    res.json({ state });
  });

  router.post('/:guildId/player/previous', async (req, res) => {
    const guildId = String(req.params.guildId);
    try {
      const state = await hub.playPrevious(guildId);
      res.json({ state });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Sem faixa anterior.' });
    }
  });

  router.post('/:guildId/player/stop', async (req, res) => {
    const guildId = String(req.params.guildId);
    const state = await hub.withGuildLock(guildId, async () => {
      await repo.clearQueue(guildId);
      await repo.upsertPlayerSnapshot({
        guildId,
        currentQueueItemId: null,
        status: 'stopped',
        positionMs: 0,
        voiceChannelId: null,
        voiceChannelName: null,
        revision: 0,
      });
      await hub.pushGuildSnapshotToBot(guildId);
      if (hub.isBotOnline()) {
        await hub.dispatchBotCommand({ guildId, type: 'stop' }, 1500);
      }
      return hub.broadcastGuildState(guildId);
    });
    res.json({ state });
  });

  router.post('/:guildId/player/seek', async (req, res) => {
    const guildId = String(req.params.guildId);
    const schema = z.object({ positionMs: z.number().int().nonnegative() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Posição de tempo inválida.' });
      return;
    }
    const result = await hub.dispatchBotCommand(
      { guildId, type: 'seek', positionMs: parsed.data.positionMs },
      2000
    );
    if (!result.sent || !result.ok) {
      res.status(result.sent ? 400 : 503).json({
        error: result.error ?? 'Não foi possível avançar para este tempo.',
      });
      return;
    }
    res.json({ state: await hub.getGuildState(guildId) });
  });

  router.get('/:guildId/history', async (req, res) => {
    const guildId = String(req.params.guildId);
    const history = await repo.getHistory(guildId, 25);
    res.json({ history });
  });

  router.post('/:guildId/player/volume', async (req, res) => {
    const guildId = String(req.params.guildId);
    const schema = z.object({
      volume: z.number().int().min(0).max(150).optional(),
      delta: z.number().int().min(-150).max(150).optional(),
      gradual: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Volume inválido (use 0 a 150).' });
      return;
    }
    const current = await repo.getGuildSettings(guildId);
    let target = current.volume;
    if (parsed.data.volume !== undefined) {
      target = parsed.data.volume;
    } else if (parsed.data.delta !== undefined) {
      target = Math.max(0, Math.min(150, current.volume + parsed.data.delta));
    }
    const state = await hub.updateSettingsAndSync(
      guildId,
      { volume: target },
      parsed.data.gradual ?? true
    );
    res.json({ state });
  });

  // --- Fila de Reprodução ---
  router.post('/:guildId/queue', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const parsed = AddQueueItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados da faixa inválidos.' });
      return;
    }

    const d = parsed.data;
    const resolvedStream = await resolveStreamForQueue(
      d.source,
      d.storageKind,
      d.sourceUrl ?? null
    );
    if (!resolvedStream.ok) {
      res.status(d.source === 'spotify' ? 422 : 400).json({ error: resolvedStream.error });
      return;
    }
    if (!resolvedStream.streamUrl && !d.storagePath) {
      res.status(400).json({ error: 'Esta faixa não possui fonte de áudio reproduzível.' });
      return;
    }

    const effectiveDurationMs = d.durationMs ?? resolvedStream.durationMs ?? null;
    const clipCheck = validateClipRange(d.startMs ?? null, d.endMs ?? null, effectiveDurationMs);
    if (!clipCheck.valid) {
      res.status(400).json({ error: clipCheck.error });
      return;
    }

    const { item, state } = await hub.enqueueTrack(
      guildId,
      {
        guildId,
        trackId: d.trackId ?? null,
        title: d.title,
        artist: d.artist,
        coverUrl: d.coverUrl ?? null,
        durationMs: effectiveDurationMs,
        source: d.source,
        storageKind: d.storageKind,
        sourceUrl: resolvedStream.streamUrl,
        storagePath: d.storagePath ?? null,
        startMs: clipCheck.startMs,
        endMs: clipCheck.endMs,
        requestedByUserId: req.userSession!.userId,
        requestedByName: req.userSession!.globalName || req.userSession!.username,
      },
      { playNow: d.playNow }
    );

    res.status(201).json({ item, state });
  });

  router.patch('/:guildId/queue/:itemId/clip', async (req, res) => {
    const guildId = String(req.params.guildId);
    const itemId = String(req.params.itemId);
    const parsed = UpdateQueueItemClipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Intervalo inválido.' });
      return;
    }

    const existing = await repo.getQueueItem(guildId, itemId);
    if (!existing) {
      res.status(404).json({ error: 'Item da fila não encontrado.' });
      return;
    }

    const clip = validateClipRange(parsed.data.startMs, parsed.data.endMs, existing.durationMs);
    if (!clip.valid) {
      res.status(400).json({ error: clip.error });
      return;
    }

    const state = await hub.withGuildLock(guildId, async () => {
      await repo.updateQueueItemClip(guildId, itemId, clip.startMs, clip.endMs);
      await hub.pushGuildSnapshotToBot(guildId);
      // If editing currently active track, tell bot to reload from new clip range
      const currentState = await hub.getGuildState(guildId);
      if (currentState.currentTrack?.id === itemId && currentState.status === 'playing') {
        await hub.dispatchBotCommand({ guildId, type: 'play_now', queueItemId: itemId }, 1500);
      }
      return hub.broadcastGuildState(guildId);
    });

    res.json({ state });
  });

  router.delete('/:guildId/queue/:itemId', async (req, res) => {
    const guildId = String(req.params.guildId);
    const itemId = String(req.params.itemId);
    const state = await hub.withGuildLock(guildId, async () => {
      const removed = await repo.removeQueueItem(guildId, itemId);
      if (!removed) return null;
      await hub.pushGuildSnapshotToBot(guildId);
      return hub.broadcastGuildState(guildId);
    });
    if (!state) {
      res.status(404).json({ error: 'Item não encontrado na fila.' });
      return;
    }
    res.json({ state });
  });

  router.delete('/:guildId/queue', async (req, res) => {
    const guildId = String(req.params.guildId);
    const state = await hub.withGuildLock(guildId, async () => {
      await repo.clearQueue(guildId);
      await hub.pushGuildSnapshotToBot(guildId);
      if (hub.isBotOnline()) {
        await hub.dispatchBotCommand({ guildId, type: 'stop' }, 1000);
      }
      return hub.broadcastGuildState(guildId);
    });
    res.json({ state });
  });

  router.put('/:guildId/queue/reorder', async (req, res) => {
    const guildId = String(req.params.guildId);
    const parsed = ReorderQueueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Ordem da fila inválida.' });
      return;
    }
    const state = await hub.withGuildLock(guildId, async () => {
      await repo.reorderQueue(guildId, parsed.data.orderedIds);
      await hub.pushGuildSnapshotToBot(guildId);
      return hub.broadcastGuildState(guildId);
    });
    res.json({ state });
  });

  router.post('/:guildId/queue/save-playlist', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const schema = z.object({
      name: z.string().min(1).max(120),
      description: z.string().max(500).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Informe um nome válido para a playlist.' });
      return;
    }

    const queue = await repo.getQueue(guildId);
    if (queue.length === 0) {
      res.status(400).json({ error: 'A fila está vazia.' });
      return;
    }

    const playlist = await repo.createPlaylist({
      guildId,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      createdByUserId: req.userSession!.userId,
    });

    for (const q of queue) {
      let trackId = q.trackId;
      if (!trackId) {
        const createdTrack = await repo.createLibraryTrack({
          guildId,
          title: q.title,
          artist: q.artist,
          coverUrl: q.coverUrl,
          durationMs: q.durationMs,
          source: q.source,
          storageKind: q.storageKind,
          externalUrl: q.sourceUrl,
          storagePath: q.storagePath,
          playable: true,
          defaultStartMs: q.startMs,
          defaultEndMs: q.endMs,
          addedByUserId: req.userSession!.userId,
        });
        trackId = createdTrack.id;
      }
      await repo.addPlaylistTrack({
        guildId,
        playlistId: playlist.id,
        trackId,
        startMs: q.startMs,
        endMs: q.endMs,
      });
    }

    const full = await repo.getPlaylist(guildId, playlist.id);
    res.status(201).json({ playlist: full });
  });

  // --- Biblioteca Musical ---
  router.get('/:guildId/library', async (req, res) => {
    const guildId = String(req.params.guildId);
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const source = typeof req.query.source === 'string' ? req.query.source : undefined;
    const tracks = await repo.getLibraryTracks(guildId, q, source);
    res.json({ tracks });
  });

  router.post('/:guildId/library', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const parsed = CreateLibraryTrackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }
    const d = parsed.data;
    const clip = validateClipRange(
      d.defaultStartMs ?? null,
      d.defaultEndMs ?? null,
      d.durationMs ?? null
    );
    if (!clip.valid) {
      res.status(400).json({ error: clip.error });
      return;
    }

    const track = await repo.createLibraryTrack({
      guildId,
      title: d.title,
      artist: d.artist,
      coverUrl: d.coverUrl ?? null,
      durationMs: d.durationMs ?? null,
      source: d.source,
      storageKind: d.storageKind,
      externalUrl: d.externalUrl ?? null,
      storagePath: d.storagePath ?? null,
      mimeType: d.mimeType ?? null,
      fileSizeBytes: d.fileSizeBytes ?? null,
      playable: d.playable,
      complianceNote: d.complianceNote ?? null,
      defaultStartMs: clip.startMs,
      defaultEndMs: clip.endMs,
      addedByUserId: req.userSession!.userId,
    });
    res.status(201).json({ track });
  });

  router.post(
    '/:guildId/library/upload',
    upload.single('file'),
    async (req: AuthenticatedRequest, res) => {
      const guildId = String(req.params.guildId);
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Envie um arquivo de áudio no campo "file".' });
        return;
      }

      const ext = path.extname(file.originalname).toLowerCase();
      if (!validateAudioMagicBytes(file.buffer, ext, file.mimetype)) {
        res.status(400).json({
          error:
            'Arquivo rejeitado. Envie um arquivo de áudio válido (.mp3, .wav, .ogg, .opus, .flac, .m4a, .webm).',
        });
        return;
      }

      const { storagePath, durationMs } = await fileStore.saveAudioFile({
        guildId,
        originalName: file.originalname,
        mimeType: file.mimetype,
        buffer: file.buffer,
      });

      const title =
        typeof req.body.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : file.originalname.replace(/\.[a-z0-9]+$/i, '');
      const artist =
        typeof req.body.artist === 'string' && req.body.artist.trim()
          ? req.body.artist.trim()
          : 'Arquivo Enviado';

      const startMs =
        req.body.defaultStartMs !== undefined && req.body.defaultStartMs !== ''
          ? Number(req.body.defaultStartMs)
          : null;
      const endMs =
        req.body.defaultEndMs !== undefined && req.body.defaultEndMs !== ''
          ? Number(req.body.defaultEndMs)
          : null;

      const clip = validateClipRange(startMs, endMs, durationMs);
      if (!clip.valid) {
        await fileStore.deleteAudioFile(storagePath);
        res.status(400).json({ error: clip.error });
        return;
      }

      const track = await repo.createLibraryTrack({
        guildId,
        title,
        artist,
        coverUrl: null,
        durationMs,
        source: 'upload',
        storageKind: 'stored_file',
        externalUrl: null,
        storagePath,
        mimeType: file.mimetype,
        fileSizeBytes: file.size,
        playable: true,
        complianceNote: 'Arquivo armazenado de forma privada no sistema.',
        defaultStartMs: clip.startMs,
        defaultEndMs: clip.endMs,
        addedByUserId: req.userSession!.userId,
      });

      res.status(201).json({ track });
    }
  );

  router.patch('/:guildId/library/:trackId', async (req, res) => {
    const guildId = String(req.params.guildId);
    const trackId = String(req.params.trackId);
    const parsed = UpdateLibraryTrackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }

    const existing = await repo.getLibraryTrack(guildId, trackId);
    if (!existing) {
      res.status(404).json({ error: 'Faixa não encontrada.' });
      return;
    }

    const nextStart =
      parsed.data.defaultStartMs !== undefined
        ? parsed.data.defaultStartMs
        : existing.defaultStartMs;
    const nextEnd =
      parsed.data.defaultEndMs !== undefined ? parsed.data.defaultEndMs : existing.defaultEndMs;

    const clip = validateClipRange(nextStart, nextEnd, existing.durationMs);
    if (!clip.valid) {
      res.status(400).json({ error: clip.error });
      return;
    }

    const track = await repo.updateLibraryTrack(guildId, trackId, parsed.data);

    if (
      track &&
      (parsed.data.defaultStartMs !== undefined || parsed.data.defaultEndMs !== undefined)
    ) {
      await hub.withGuildLock(guildId, async () => {
        const queue = await repo.getQueue(guildId);
        const activeMatches = queue.filter((q) => q.trackId === trackId);
        if (activeMatches.length > 0) {
          for (const q of activeMatches) {
            await repo.updateQueueItemClip(guildId, q.id, track.defaultStartMs, track.defaultEndMs);
          }
          await hub.pushGuildSnapshotToBot(guildId);
          const currentState = await hub.getGuildState(guildId);
          if (currentState.currentTrack?.trackId === trackId && currentState.status === 'playing') {
            await hub.dispatchBotCommand(
              { guildId, type: 'play_now', queueItemId: currentState.currentTrack.id },
              1500
            );
          }
          await hub.broadcastGuildState(guildId);
        }
      });
    }

    res.json({ track });
  });

  router.post('/:guildId/library/play', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const schema = z.object({
      trackIds: z.array(z.string().uuid()).min(1),
      startTrackId: z.string().uuid().optional(),
      shuffle: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Selecione ao menos uma faixa para reproduzir.' });
      return;
    }

    const allTracks = await repo.getLibraryTracks(guildId);
    const byId = new Map(allTracks.map((t) => [t.id, t]));
    const caps = providers.listCapabilities();
    const canResolve = (src: string) =>
      caps.some(
        (c) =>
          (c.id === src || (src === 'youtube_music' && c.id === 'youtube')) &&
          c.supportsDirectPlayback
      );

    let ordered = parsed.data.trackIds
      .map((id) => byId.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t && (t.playable || canResolve(t.source))));

    if (ordered.length === 0) {
      res.status(422).json({
        error: 'Nenhuma das faixas selecionadas possui áudio reproduzível direto.',
      });
      return;
    }

    if (parsed.data.startTrackId) {
      const idx = ordered.findIndex((t) => t.id === parsed.data.startTrackId);
      if (idx > 0) {
        ordered = [...ordered.slice(idx), ...ordered.slice(0, idx)];
      }
    }

    if (parsed.data.shuffle && ordered.length > 1) {
      const first = parsed.data.startTrackId ? ordered[0] : null;
      const rest = first ? ordered.slice(1) : [...ordered];
      for (let i = rest.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      ordered = first ? [first, ...rest] : rest;
    }

    const items = ordered.map((t) => ({
      guildId,
      trackId: t.id,
      title: t.title,
      artist: t.artist,
      coverUrl: t.coverUrl,
      durationMs: t.durationMs,
      source: t.source,
      storageKind: t.storageKind,
      sourceUrl: t.externalUrl,
      storagePath: t.storagePath,
      startMs: t.defaultStartMs,
      endMs: t.defaultEndMs,
      requestedByUserId: req.userSession!.userId,
      requestedByName: req.userSession!.globalName || req.userSession!.username,
    }));

    const state = await hub.withGuildLock(guildId, async () => {
      const queue = await repo.replaceQueue(guildId, items);
      if (queue[0]) {
        await repo.upsertPlayerSnapshot({
          guildId,
          currentQueueItemId: queue[0].id,
          status: 'buffering',
          positionMs: queue[0].startMs ?? 0,
          voiceChannelId: null,
          voiceChannelName: null,
          revision: 0,
        });
      }
      await hub.pushGuildSnapshotToBot(guildId);
      if (queue[0] && hub.isBotOnline()) {
        await hub.dispatchBotCommand({ guildId, type: 'play_now', queueItemId: queue[0].id }, 1500);
      }
      return hub.broadcastGuildState(guildId);
    });

    res.json({ state, enqueuedCount: items.length });
  });

  router.put('/:guildId/library/reorder', async (req, res) => {
    const guildId = String(req.params.guildId);
    const schema = z.object({ orderedIds: z.array(z.string().uuid()).min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Ordem das músicas inválida.' });
      return;
    }
    const tracks = await repo.reorderLibraryTracks(guildId, parsed.data.orderedIds);
    res.json({ tracks });
  });

  router.delete('/:guildId/library/:trackId', async (req, res) => {
    const guildId = String(req.params.guildId);
    const trackId = String(req.params.trackId);
    const deleted = await repo.deleteLibraryTrack(guildId, trackId);
    if (!deleted) {
      res.status(404).json({ error: 'Faixa não encontrada.' });
      return;
    }
    if (deleted.storageKind === 'stored_file' && deleted.storagePath) {
      await fileStore.deleteAudioFile(deleted.storagePath).catch(() => {});
    }
    res.json({ ok: true });
  });

  router.get('/:guildId/library/:trackId/audio', async (req, res) => {
    const guildId = String(req.params.guildId);
    const trackId = String(req.params.trackId);
    const track = await repo.getLibraryTrack(guildId, trackId);
    if (!track || track.storageKind !== 'stored_file' || !track.storagePath) {
      res.status(404).json({ error: 'Arquivo armazenado não encontrado.' });
      return;
    }

    try {
      const resource = await fileStore.getSignedOrStreamBuffer(track.storagePath);
      if (resource.signedUrl) {
        res.redirect(resource.signedUrl);
        return;
      }
      if (resource.stream) {
        res.setHeader('Content-Type', track.mimeType || resource.contentType);
        resource.stream.pipe(res);
      }
    } catch {
      res.status(404).json({ error: 'Arquivo de áudio indisponível.' });
    }
  });

  router.post('/:guildId/library/:trackId/enqueue', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const trackId = String(req.params.trackId);
    const track = await repo.getLibraryTrack(guildId, trackId);
    if (!track) {
      res.status(404).json({ error: 'Faixa não encontrada na biblioteca.' });
      return;
    }

    const resolvedStream = await resolveStreamForQueue(
      track.source,
      track.storageKind,
      track.externalUrl
    );
    if (!resolvedStream.ok && !track.playable) {
      res.status(422).json({
        error:
          resolvedStream.error ||
          track.complianceNote ||
          'Esta faixa está salva apenas como referência externa e não possui fluxo de áudio reproduzível.',
      });
      return;
    }
    if (!resolvedStream.ok) {
      res.status(422).json({ error: resolvedStream.error });
      return;
    }

    const bodySchema = z
      .object({
        startMs: z.number().int().nonnegative().nullable().optional(),
        endMs: z.number().int().positive().nullable().optional(),
        playNow: z.boolean().optional(),
      })
      .optional();
    const parsed = bodySchema.safeParse(req.body);
    const startMs =
      parsed.success && parsed.data?.startMs !== undefined
        ? parsed.data.startMs
        : track.defaultStartMs;
    const endMs =
      parsed.success && parsed.data?.endMs !== undefined ? parsed.data.endMs : track.defaultEndMs;

    const effectiveDurationMs = track.durationMs ?? resolvedStream.durationMs ?? null;
    const clip = validateClipRange(startMs, endMs, effectiveDurationMs);
    if (!clip.valid) {
      res.status(400).json({ error: clip.error });
      return;
    }

    const { item, state } = await hub.enqueueTrack(
      guildId,
      {
        guildId,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        coverUrl: track.coverUrl,
        durationMs: effectiveDurationMs,
        source: track.source,
        storageKind: track.storageKind,
        sourceUrl: resolvedStream.streamUrl,
        storagePath: track.storagePath,
        startMs: clip.startMs,
        endMs: clip.endMs,
        requestedByUserId: req.userSession!.userId,
        requestedByName: req.userSession!.globalName || req.userSession!.username,
      },
      { playNow: parsed.success ? parsed.data?.playNow : false }
    );
    res.status(201).json({ item, state });
  });

  // --- Playlists ---
  router.get('/:guildId/playlists', async (req, res) => {
    const guildId = String(req.params.guildId);
    const playlists = await repo.getPlaylists(guildId);
    res.json({ playlists });
  });

  router.post('/:guildId/playlists', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const parsed = CreatePlaylistSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }
    const playlist = await repo.createPlaylist({
      guildId,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      repeatMode: parsed.data.repeatMode,
      shuffle: parsed.data.shuffle,
      createdByUserId: req.userSession!.userId,
    });
    res.status(201).json({ playlist });
  });

  router.patch('/:guildId/playlists/:playlistId', async (req, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const parsed = UpdatePlaylistSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }
    const playlist = await repo.updatePlaylist(guildId, playlistId, parsed.data);
    if (!playlist) {
      res.status(404).json({ error: 'Playlist não encontrada.' });
      return;
    }
    res.json({ playlist });
  });

  router.delete('/:guildId/playlists/:playlistId', async (req, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const ok = await repo.deletePlaylist(guildId, playlistId);
    if (!ok) {
      res.status(404).json({ error: 'Playlist não encontrada.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/:guildId/playlists/:playlistId/tracks', async (req, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const parsed = AddPlaylistTrackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos.' });
      return;
    }

    const track = await repo.getLibraryTrack(guildId, parsed.data.trackId);
    if (!track) {
      res.status(404).json({ error: 'Faixa da biblioteca não encontrada.' });
      return;
    }

    const startMs =
      parsed.data.startMs !== undefined ? parsed.data.startMs : track.defaultStartMs;
    const endMs = parsed.data.endMs !== undefined ? parsed.data.endMs : track.defaultEndMs;
    const clip = validateClipRange(startMs, endMs, track.durationMs);
    if (!clip.valid) {
      res.status(400).json({ error: clip.error });
      return;
    }

    const item = await repo.addPlaylistTrack({
      guildId,
      playlistId,
      trackId: parsed.data.trackId,
      startMs: clip.startMs,
      endMs: clip.endMs,
    });
    if (!item) {
      res.status(404).json({ error: 'Playlist não encontrada.' });
      return;
    }
    res.status(201).json({ item, playlist: await repo.getPlaylist(guildId, playlistId) });
  });

  router.post('/:guildId/playlists/:playlistId/tracks/batch', async (req, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const schema = z.object({
      items: z
        .array(
          z.object({
            trackId: z.string().uuid(),
            startMs: z.number().int().nonnegative().nullable().optional(),
            endMs: z.number().int().positive().nullable().optional(),
          })
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Lista de faixas inválida.' });
      return;
    }

    const playlist = await repo.getPlaylist(guildId, playlistId);
    if (!playlist) {
      res.status(404).json({ error: 'Playlist não encontrada.' });
      return;
    }

    let addedCount = 0;
    for (const entry of parsed.data.items) {
      const track = await repo.getLibraryTrack(guildId, entry.trackId);
      if (!track) continue;
      const startMs = entry.startMs !== undefined ? entry.startMs : track.defaultStartMs;
      const endMs = entry.endMs !== undefined ? entry.endMs : track.defaultEndMs;
      const clip = validateClipRange(startMs, endMs, track.durationMs);
      if (!clip.valid) continue;
      await repo.addPlaylistTrack({
        guildId,
        playlistId,
        trackId: track.id,
        startMs: clip.startMs,
        endMs: clip.endMs,
      });
      addedCount += 1;
    }

    res.status(201).json({
      addedCount,
      playlist: await repo.getPlaylist(guildId, playlistId),
    });
  });

  router.post('/:guildId/playlists/:playlistId/duplicate', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const source = await repo.getPlaylist(guildId, playlistId);
    if (!source) {
      res.status(404).json({ error: 'Playlist não encontrada.' });
      return;
    }

    const schema = z.object({ name: z.string().min(1).max(120).optional() }).optional();
    const parsed = schema.safeParse(req.body);
    const copyName =
      parsed.success && parsed.data?.name ? parsed.data.name : `${source.name} (Cópia)`;

    const created = await repo.createPlaylist({
      guildId,
      name: copyName,
      description: source.description,
      repeatMode: source.repeatMode,
      shuffle: source.shuffle,
      createdByUserId: req.userSession!.userId,
    });

    for (const pt of source.tracks) {
      await repo.addPlaylistTrack({
        guildId,
        playlistId: created.id,
        trackId: pt.trackId,
        startMs: pt.startMs,
        endMs: pt.endMs,
      });
    }

    res.status(201).json({ playlist: await repo.getPlaylist(guildId, created.id) });
  });

  router.patch('/:guildId/playlists/:playlistId/tracks/:ptId/clip', async (req, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const ptId = String(req.params.ptId);
    const parsed = UpdateQueueItemClipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Intervalo inválido.' });
      return;
    }

    const playlist = await repo.getPlaylist(guildId, playlistId);
    const pt = playlist?.tracks.find((t) => t.id === ptId);
    if (!pt) {
      res.status(404).json({ error: 'Faixa da playlist não encontrada.' });
      return;
    }

    const clip = validateClipRange(parsed.data.startMs, parsed.data.endMs, pt.track.durationMs);
    if (!clip.valid) {
      res.status(400).json({ error: clip.error });
      return;
    }

    await repo.updatePlaylistTrackClip(guildId, playlistId, ptId, clip.startMs, clip.endMs);
    res.json({ playlist: await repo.getPlaylist(guildId, playlistId) });
  });

  router.delete('/:guildId/playlists/:playlistId/tracks/:ptId', async (req, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const ptId = String(req.params.ptId);
    const ok = await repo.removePlaylistTrack(guildId, playlistId, ptId);
    if (!ok) {
      res.status(404).json({ error: 'Faixa da playlist não encontrada.' });
      return;
    }
    res.json({ playlist: await repo.getPlaylist(guildId, playlistId) });
  });

  router.put('/:guildId/playlists/:playlistId/reorder', async (req, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const parsed = ReorderPlaylistTracksSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Ordem inválida.' });
      return;
    }
    const playlist = await repo.reorderPlaylistTracks(
      guildId,
      playlistId,
      parsed.data.orderedPlaylistTrackIds
    );
    if (!playlist) {
      res.status(404).json({ error: 'Playlist não encontrada.' });
      return;
    }
    res.json({ playlist });
  });

  router.post('/:guildId/playlists/:playlistId/play', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const playlistId = String(req.params.playlistId);
    const bodySchema = z
      .object({
        shuffle: z.boolean().optional(),
        replaceQueue: z.boolean().optional(),
      })
      .optional();
    const parsed = bodySchema.safeParse(req.body);

    const playlist = await repo.getPlaylist(guildId, playlistId);
    if (!playlist) {
      res.status(404).json({ error: 'Playlist não encontrada.' });
      return;
    }

    const caps = providers.listCapabilities();
    const canResolveProvider = (src: string) =>
      caps.some(
        (c) => (c.id === src || (src === 'youtube_music' && c.id === 'youtube')) && c.supportsDirectPlayback
      );

    const playableTracks = playlist.tracks.filter(
      (pt) => pt.track.playable || canResolveProvider(pt.track.source)
    );
    if (playableTracks.length === 0) {
      res.status(422).json({
        error:
          'Nenhuma faixa desta playlist possui áudio reproduzível direto (ex.: faixas salvas apenas como referência do Spotify).',
      });
      return;
    }

    const useShuffle = parsed.success && parsed.data?.shuffle !== undefined
      ? parsed.data.shuffle
      : playlist.shuffle;

    const ordered = [...playableTracks];
    if (useShuffle) {
      for (let i = ordered.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      }
    }

    const items = ordered.map((pt) => ({
      guildId,
      trackId: pt.track.id,
      title: pt.track.title,
      artist: pt.track.artist,
      coverUrl: pt.track.coverUrl,
      durationMs: pt.track.durationMs,
      source: pt.track.source,
      storageKind: pt.track.storageKind,
      sourceUrl: pt.track.externalUrl,
      storagePath: pt.track.storagePath,
      startMs: pt.startMs ?? pt.track.defaultStartMs,
      endMs: pt.endMs ?? pt.track.defaultEndMs,
      requestedByUserId: req.userSession!.userId,
      requestedByName: req.userSession!.globalName || req.userSession!.username,
    }));

    const state = await hub.withGuildLock(guildId, async () => {
      await repo.upsertGuildSettings(guildId, {
        repeatMode: playlist.repeatMode,
        shuffle: useShuffle,
      });

      const replace = parsed.success ? (parsed.data?.replaceQueue ?? true) : true;
      let queue = await repo.getQueue(guildId);
      const wasEmpty = queue.length === 0;

      if (replace) {
        queue = await repo.replaceQueue(guildId, items);
      } else {
        for (const it of items) {
          await repo.addQueueItem(it);
        }
        queue = await repo.getQueue(guildId);
      }

      if ((replace || wasEmpty) && queue[0]) {
        await repo.upsertPlayerSnapshot({
          guildId,
          currentQueueItemId: queue[0].id,
          status: 'buffering',
          positionMs: queue[0].startMs ?? 0,
          voiceChannelId: null,
          voiceChannelName: null,
          revision: 0,
        });
      }

      await hub.pushGuildSnapshotToBot(guildId);
      if ((replace || wasEmpty) && queue[0] && hub.isBotOnline()) {
        await hub.dispatchBotCommand({ guildId, type: 'play_now', queueItemId: queue[0].id }, 1500);
      }
      return hub.broadcastGuildState(guildId);
    });

    res.json({ state, enqueuedCount: items.length });
  });

  router.post('/:guildId/playlists/play-favorites', async (req: AuthenticatedRequest, res) => {
    const guildId = String(req.params.guildId);
    const tracks = await repo.getLibraryTracks(guildId);
    const caps = providers.listCapabilities();
    const canResolve = (src: string) =>
      caps.some(
        (c) =>
          (c.id === src || (src === 'youtube_music' && c.id === 'youtube')) &&
          c.supportsDirectPlayback
      );

    const favs = tracks.filter((t) => t.isFavorite && (t.playable || canResolve(t.source)));
    if (favs.length === 0) {
      res.status(422).json({
        error: 'Nenhuma faixa favorita reproduzível encontrada na biblioteca.',
      });
      return;
    }

    const items = favs.map((t) => ({
      guildId,
      trackId: t.id,
      title: t.title,
      artist: t.artist,
      coverUrl: t.coverUrl,
      durationMs: t.durationMs,
      source: t.source,
      storageKind: t.storageKind,
      sourceUrl: t.externalUrl,
      storagePath: t.storagePath,
      startMs: t.defaultStartMs,
      endMs: t.defaultEndMs,
      requestedByUserId: req.userSession!.userId,
      requestedByName: req.userSession!.globalName || req.userSession!.username,
    }));

    const state = await hub.withGuildLock(guildId, async () => {
      const queue = await repo.replaceQueue(guildId, items);
      if (queue[0]) {
        await repo.upsertPlayerSnapshot({
          guildId,
          currentQueueItemId: queue[0].id,
          status: 'buffering',
          positionMs: queue[0].startMs ?? 0,
          voiceChannelId: null,
          voiceChannelName: null,
          revision: 0,
        });
      }
      await hub.pushGuildSnapshotToBot(guildId);
      if (queue[0] && hub.isBotOnline()) {
        await hub.dispatchBotCommand({ guildId, type: 'play_now', queueItemId: queue[0].id }, 1500);
      }
      return hub.broadcastGuildState(guildId);
    });

    res.json({ state, enqueuedCount: items.length });
  });

  return router;
}
