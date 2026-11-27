import { Router } from 'express';
import { z } from 'zod';
import { MusicSourceSchema } from '@music-discord/shared';
import type { ProviderRegistry } from '../providers/registry.js';
import { requireAuth } from '../security/auth.js';

const ResolveUrlSchema = z.object({
  url: z.string().url('Informe uma URL válida começando com http:// ou https://'),
});

const SearchQuerySchema = z.object({
  q: z.string().min(1).max(200),
  source: z.union([z.literal('all'), MusicSourceSchema]).optional(),
});

export function createMusicRouter(providers: ProviderRegistry): Router {
  const router = Router();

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

    try {
      const result = await providers.resolveUrl(parsed.data.url);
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
      source: typeof req.query.source === 'string' ? req.query.source : 'all',
    });
    if (!parsed.success) {
      res.status(400).json({ error: 'Informe um termo de pesquisa válido.' });
      return;
    }

    try {
      const data = await providers.search(parsed.data.q, parsed.data.source);
      res.json(data);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao pesquisar músicas.',
      });
    }
  });

  return router;
}
