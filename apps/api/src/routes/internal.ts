import { Router } from 'express';
import { z } from 'zod';
import { UpdateGuildSettingsSchema, validateClipRange } from '@music-discord/shared';
import type { ApiConfig } from '../config.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { RealtimeHub } from '../realtime/hub.js';
import { requireInternalBotSecret } from '../security/auth.js';
import type { AudioFileStore } from '../storage/fileStorage.js';
import type { DataRepository } from '../storage/repository.js';

export function createInternalRouter(
  config: ApiConfig,
  repo: DataRepository,
  fileStore: AudioFileStore,
  providers: ProviderRegistry,
  hub: RealtimeHub
): Router {
  const router = Router();
  router.use(requireInternalBotSecret(config));

  router.get('/guilds/:guildId/snapshot', async (req, res) => {
    const guildId = String(req.params.guildId);
    const state = await hub.getGuildState(guildId);
    const settings = await repo.getGuildSettings(guildId);
    res.json({ state, settings });
  });

  router.post('/providers/resolve-or-search', async (req, res) => {
    const schema = z.object({ query: z.string().min(1).max(300) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Consulta inválida.' });
      return;
    }

    const q = parsed.data.query.trim();
    const isUrl = /^https?:\/\//i.test(q);
    const hasCloudCookies = Boolean(config.ytdlpCookiesPath || config.ytdlpCookiesB64);
    const botYtdlpActive = hub.botSupportsLocalYtdlp();

    if (isUrl) {
      try {
        if (botYtdlpActive && providers.isYtdlpManagedUrl(q) && config.nodeEnv === 'production' && !hasCloudCookies) {
          const viaBot = await hub.resolveUrlViaBot(q);
          if (viaBot?.playable) {
            res.json({ mode: 'url', resolved: viaBot });
            return;
          }
        }

        let resolved = await providers.resolveUrl(q);
        if (!resolved.playable && botYtdlpActive && providers.isYtdlpManagedUrl(q)) {
          const viaBot = await hub.resolveUrlViaBot(q);
          if (viaBot?.playable) {
            resolved = viaBot;
          }
        }
        res.json({ mode: 'url', resolved });
        return;
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Não foi possível resolver esta URL.',
        });
        return;
      }
    }

    const search = await providers.search(q, 'all');
    if (
      botYtdlpActive &&
      !search.results.some((r) => r.source === 'youtube' || r.source === 'youtube_music')
    ) {
      const botYt = await hub.searchYoutubeViaBot(q, 6);
      if (botYt.length > 0) {
        search.results = [...botYt, ...search.results];
      }
    }

    const playable = search.results.filter((r) => r.playable);
    const chosenList = playable.length > 0 ? playable : search.results;

    // Prioritize residential-bot resolution when active, otherwise open streams first
    const orderedCandidates = botYtdlpActive
      ? chosenList
      : [
          ...chosenList.filter((r) => Boolean(r.streamUrl)),
          ...chosenList.filter((r) => !r.streamUrl && (r.source === 'soundcloud' || r.source === 'audius')),
          ...chosenList.filter((r) => !r.streamUrl && r.source !== 'soundcloud' && r.source !== 'audius'),
        ];

    const resolvedResults: typeof chosenList = [];
    for (const candidate of orderedCandidates.slice(0, 6)) {
      if (candidate.streamUrl) {
        resolvedResults.push(candidate);
        break;
      }
      if (!candidate.playable) continue;
      try {
        if (botYtdlpActive && providers.isYtdlpManagedUrl(candidate.externalUrl)) {
          const viaBot = await hub.resolveUrlViaBot(candidate.externalUrl);
          if (viaBot?.playable && viaBot.streamUrl) {
            resolvedResults.push({
              ...candidate,
              streamUrl: viaBot.streamUrl,
              durationMs: candidate.durationMs ?? viaBot.durationMs,
              coverUrl: candidate.coverUrl ?? viaBot.coverUrl,
              playable: true,
              complianceNote: viaBot.complianceNote,
            });
            break;
          }
        }

        const resolved = await providers.resolveUrl(candidate.externalUrl);
        if (resolved.playable && resolved.streamUrl) {
          resolvedResults.push({
            ...candidate,
            streamUrl: resolved.streamUrl,
            durationMs: candidate.durationMs ?? resolved.durationMs,
            coverUrl: candidate.coverUrl ?? resolved.coverUrl,
            playable: true,
            complianceNote: resolved.complianceNote,
          });
          break;
        }
      } catch {
        // try next playable provider candidate
      }
    }

    res.json({
      mode: 'search',
      results: resolvedResults.length > 0 ? resolvedResults : chosenList,
    });
  });

  router.post('/guilds/:guildId/enqueue', async (req, res) => {
    const guildId = String(req.params.guildId);
    const schema = z.object({
      title: z.string().min(1),
      artist: z.string().default('Desconhecido'),
      coverUrl: z.string().nullable().optional(),
      durationMs: z.number().int().positive().nullable().optional(),
      source: z.enum([
        'upload',
        'direct_url',
        'audius',
        'soundcloud',
        'youtube',
        'youtube_music',
        'spotify',
      ]),
      storageKind: z.enum(['stored_file', 'external_reference']),
      sourceUrl: z.string().nullable().optional(),
      storagePath: z.string().nullable().optional(),
      startMs: z.number().int().nonnegative().nullable().optional(),
      endMs: z.number().int().positive().nullable().optional(),
      requestedByUserId: z.string().min(1),
      requestedByName: z.string().min(1),
      playNow: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos.' });
      return;
    }
    const d = parsed.data;
    const clip = validateClipRange(d.startMs ?? null, d.endMs ?? null, d.durationMs ?? null);
    if (!clip.valid) {
      res.status(400).json({ error: clip.error });
      return;
    }

    const { item, state } = await hub.enqueueTrack(
      guildId,
      {
        guildId,
        title: d.title,
        artist: d.artist,
        coverUrl: d.coverUrl ?? null,
        durationMs: d.durationMs ?? null,
        source: d.source,
        storageKind: d.storageKind,
        sourceUrl: d.sourceUrl ?? null,
        storagePath: d.storagePath ?? null,
        startMs: clip.startMs,
        endMs: clip.endMs,
        requestedByUserId: d.requestedByUserId,
        requestedByName: d.requestedByName,
      },
      { playNow: d.playNow }
    );
    res.status(201).json({ item, state });
  });

  router.patch('/guilds/:guildId/settings', async (req, res) => {
    const guildId = String(req.params.guildId);
    const parsed = UpdateGuildSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Configurações inválidas.' });
      return;
    }
    const state = await hub.updateSettingsAndSync(guildId, parsed.data, true);
    res.json({ state });
  });

  router.post('/guilds/:guildId/skip', async (req, res) => {
    const guildId = String(req.params.guildId);
    const queue = await repo.getQueue(guildId);
    if (queue.length === 0) {
      res.status(400).json({ error: 'A fila está vazia.' });
      return;
    }
    const state = await hub.handleTrackFinished(guildId, queue[0].id, 'skipped');
    res.json({ state });
  });

  router.post('/guilds/:guildId/previous', async (req, res) => {
    const guildId = String(req.params.guildId);
    try {
      const state = await hub.playPrevious(guildId);
      res.json({ state });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Sem faixa anterior.' });
    }
  });

  router.post('/guilds/:guildId/stop', async (req, res) => {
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
      return hub.broadcastGuildState(guildId);
    });
    res.json({ state });
  });

  router.get('/media', async (req, res) => {
    const storagePath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!storagePath) {
      res.status(400).json({ error: 'Parâmetro path obrigatório.' });
      return;
    }
    try {
      const resource = await fileStore.getSignedOrStreamBuffer(storagePath);
      if (resource.signedUrl) {
        res.redirect(resource.signedUrl);
        return;
      }
      if (resource.stream) {
        res.setHeader('Content-Type', resource.contentType);
        resource.stream.pipe(res);
        return;
      }
      res.status(404).end();
    } catch {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
    }
  });

  return router;
}
