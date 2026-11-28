import { Router } from 'express';
import { z } from 'zod';
import { MusicSourceSchema, type LyricsResult } from '@music-discord/shared';
import type { ApiConfig } from '../config.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { RealtimeHub } from '../realtime/hub.js';
import { requireAuth } from '../security/auth.js';

const ResolveUrlSchema = z.object({
  url: z.string().url('Informe uma URL válida começando com http:// ou https://'),
});

const SearchQuerySchema = z.object({
  q: z.string().min(1).max(200),
  source: z.union([z.literal('all'), z.literal('open'), MusicSourceSchema]).optional(),
});

export function createMusicRouter(
  providers: ProviderRegistry,
  hub?: RealtimeHub,
  config?: ApiConfig
): Router {
  const router = Router();
  const hasCloudCookies = Boolean(config?.ytdlpCookiesPath || config?.ytdlpCookiesB64);

  router.use(requireAuth);

  router.get('/providers', (_req, res) => {
    res.json({ providers: providers.listCapabilities() });
  });

  router.post('/resolve', async (req, res) => {
    const parsed = ResolveUrlSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'URL inválida.' });
      return;
    }

    const url = parsed.data.url;
    try {
      const preferBot =
        Boolean(hub?.botSupportsLocalYtdlp()) &&
        providers.isYtdlpManagedUrl(url) &&
        config?.nodeEnv === 'production' &&
        !hasCloudCookies;

      if (preferBot && hub) {
        const viaBot = await hub.resolveUrlViaBot(url);
        if (viaBot?.playable) {
          res.json({ result: viaBot });
          return;
        }
      }

      let result = await providers.resolveUrl(url);
      if (!result.playable && hub?.botSupportsLocalYtdlp() && providers.isYtdlpManagedUrl(url)) {
        const viaBot = await hub.resolveUrlViaBot(url);
        if (viaBot?.playable) {
          result = viaBot;
        }
      }
      res.json({ result });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Não foi possível resolver esta URL.',
      });
    }
  });

  router.get('/search', async (req, res) => {
    const parsed = SearchQuerySchema.safeParse({
      q: typeof req.query.q === 'string' ? req.query.q : '',
      source:
        req.query.source === 'open' || req.query.source === 'all'
          ? req.query.source
          : typeof req.query.source === 'string'
            ? req.query.source
            : 'all',
    });
    if (!parsed.success) {
      res.status(400).json({ error: 'Informe um termo de pesquisa válido.' });
      return;
    }

    try {
      const source = parsed.data.source ?? 'all';
      const wantsYoutube =
        source === 'all' || source === 'youtube' || source === 'youtube_music';

      const data = await providers.search(parsed.data.q, source);
      if (
        wantsYoutube &&
        hub?.botSupportsLocalYtdlp() &&
        !data.results.some((r) => r.source === 'youtube' || r.source === 'youtube_music')
      ) {
        const botYt = await hub.searchYoutubeViaBot(parsed.data.q, 6);
        if (botYt.length > 0) {
          data.results = [...botYt, ...data.results];
        }
      }

      res.json(data);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao pesquisar músicas.',
      });
    }
  });

  router.get('/lyrics', async (req, res) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    if (!title) {
      res.status(400).json({ error: 'Informe o título da música.' });
      return;
    }

    const cleanTitle = title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim() || title;
    const cleanArtist =
      artist && !artist.includes('Desconhecido') && !artist.includes('Referência') ? artist : '';

    try {
      const searchUrl = new URL('https://lrclib.net/api/search');
      searchUrl.searchParams.set('track_name', cleanTitle);
      if (cleanArtist) searchUrl.searchParams.set('artist_name', cleanArtist);

      const lrRes = await fetch(searchUrl, { signal: AbortSignal.timeout(8000) });
      if (!lrRes.ok) {
        const empty: LyricsResult = {
          found: false,
          title,
          artist,
          plainLyrics: null,
          syncedLyrics: null,
          source: 'lrclib',
        };
        res.json({ lyrics: empty });
        return;
      }

      const items = (await lrRes.json()) as Array<{
        trackName?: string;
        artistName?: string;
        plainLyrics?: string | null;
        syncedLyrics?: string | null;
      }>;
      const best = items.find((i) => i.plainLyrics || i.syncedLyrics) ?? items[0];
      const lyrics: LyricsResult = best
        ? {
            found: Boolean(best.plainLyrics || best.syncedLyrics),
            title: best.trackName || title,
            artist: best.artistName || artist,
            plainLyrics: best.plainLyrics ?? null,
            syncedLyrics: best.syncedLyrics ?? null,
            source: 'lrclib',
          }
        : {
            found: false,
            title,
            artist,
            plainLyrics: null,
            syncedLyrics: null,
            source: 'lrclib',
          };

      res.json({ lyrics });
    } catch {
      res.json({
        lyrics: {
          found: false,
          title,
          artist,
          plainLyrics: null,
          syncedLyrics: null,
          source: 'lrclib',
        } satisfies LyricsResult,
      });
    }
  });

  return router;
}
