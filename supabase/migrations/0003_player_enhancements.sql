-- ============================================================================
-- Melhorias inspiradas no player de referência:
-- Filtros de áudio, Modo 24/7 e Favoritos na Biblioteca
-- ============================================================================

ALTER TABLE public.guild_settings
  ADD COLUMN IF NOT EXISTS audio_filter TEXT NOT NULL DEFAULT 'off'
    CHECK (audio_filter IN ('off', 'bassboost', 'nightcore', 'vaporwave', '8d', 'karaoke')),
  ADD COLUMN IF NOT EXISTS stay_247 BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.library_tracks
  ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT FALSE;
