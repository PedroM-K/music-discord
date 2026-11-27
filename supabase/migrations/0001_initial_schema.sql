-- ============================================================================
-- Music Discord Platform - Schema Inicial PostgreSQL / Supabase
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Configurações por servidor Discord (Guild)
CREATE TABLE IF NOT EXISTS public.guild_settings (
  guild_id TEXT PRIMARY KEY,
  guild_name TEXT NOT NULL DEFAULT 'Servidor Discord',
  volume INTEGER NOT NULL DEFAULT 80 CHECK (volume >= 0 AND volume <= 150),
  repeat_mode TEXT NOT NULL DEFAULT 'off' CHECK (repeat_mode IN ('off', 'track', 'queue')),
  shuffle BOOLEAN NOT NULL DEFAULT FALSE,
  autoplay BOOLEAN NOT NULL DEFAULT FALSE,
  inactivity_timeout_ms INTEGER NOT NULL DEFAULT 300000 CHECK (inactivity_timeout_ms >= 10000),
  recover_queue_on_restart BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Biblioteca musical (diferencia arquivos próprios armazenados vs referências externas)
CREATE TABLE IF NOT EXISTS public.library_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT 'Desconhecido',
  cover_url TEXT,
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms > 0),
  source TEXT NOT NULL CHECK (source IN ('upload', 'direct_url', 'audius', 'soundcloud', 'youtube', 'youtube_music', 'spotify')),
  storage_kind TEXT NOT NULL CHECK (storage_kind IN ('stored_file', 'external_reference')),
  external_url TEXT,
  storage_path TEXT,
  mime_type TEXT,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes > 0),
  playable BOOLEAN NOT NULL DEFAULT TRUE,
  compliance_note TEXT,
  default_start_ms INTEGER CHECK (default_start_ms IS NULL OR default_start_ms >= 0),
  default_end_ms INTEGER CHECK (default_end_ms IS NULL OR default_end_ms > 0),
  added_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT library_tracks_clip_valid CHECK (
    default_end_ms IS NULL OR default_start_ms IS NULL OR default_end_ms > default_start_ms
  )
);

CREATE INDEX IF NOT EXISTS idx_library_tracks_guild ON public.library_tracks (guild_id, created_at DESC);

-- 3. Fila de reprodução persistente por servidor
CREATE TABLE IF NOT EXISTS public.queue_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  track_id UUID REFERENCES public.library_tracks(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT 'Desconhecido',
  cover_url TEXT,
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms > 0),
  source TEXT NOT NULL CHECK (source IN ('upload', 'direct_url', 'audius', 'soundcloud', 'youtube', 'youtube_music', 'spotify')),
  storage_kind TEXT NOT NULL CHECK (storage_kind IN ('stored_file', 'external_reference')),
  source_url TEXT,
  storage_path TEXT,
  start_ms INTEGER CHECK (start_ms IS NULL OR start_ms >= 0),
  end_ms INTEGER CHECK (end_ms IS NULL OR end_ms > 0),
  position INTEGER NOT NULL,
  requested_by_user_id TEXT NOT NULL,
  requested_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT queue_items_clip_valid CHECK (
    end_ms IS NULL OR start_ms IS NULL OR end_ms > start_ms
  )
);

CREATE INDEX IF NOT EXISTS idx_queue_items_guild_pos ON public.queue_items (guild_id, position ASC);

-- 4. Playlists persistentes
CREATE TABLE IF NOT EXISTS public.playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  repeat_mode TEXT NOT NULL DEFAULT 'off' CHECK (repeat_mode IN ('off', 'track', 'queue')),
  shuffle BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_playlists_guild ON public.playlists (guild_id, updated_at DESC);

-- 5. Faixas dentro das playlists (com suporte a intervalo personalizado por faixa)
CREATE TABLE IF NOT EXISTS public.playlist_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id UUID NOT NULL REFERENCES public.playlists(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES public.library_tracks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  start_ms INTEGER CHECK (start_ms IS NULL OR start_ms >= 0),
  end_ms INTEGER CHECK (end_ms IS NULL OR end_ms > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT playlist_tracks_clip_valid CHECK (
    end_ms IS NULL OR start_ms IS NULL OR end_ms > start_ms
  )
);

CREATE INDEX IF NOT EXISTS idx_playlist_tracks_playlist_pos ON public.playlist_tracks (playlist_id, position ASC);

-- 6. Histórico de reprodução (suporta comando "Anterior")
CREATE TABLE IF NOT EXISTS public.playback_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id TEXT NOT NULL,
  track_payload JSONB NOT NULL,
  played_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_playback_history_guild ON public.playback_history (guild_id, played_at DESC);

-- 7. Snapshot de estado para recuperação controlada após reinicialização
CREATE TABLE IF NOT EXISTS public.guild_player_snapshots (
  guild_id TEXT PRIMARY KEY,
  current_queue_item_id UUID REFERENCES public.queue_items(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'playing', 'paused', 'buffering', 'stopped')),
  position_ms INTEGER NOT NULL DEFAULT 0,
  voice_channel_id TEXT,
  voice_channel_name TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Segurança: habilitar RLS em todas as tabelas (apenas o backend com service_role acessa)
ALTER TABLE public.guild_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlist_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playback_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guild_player_snapshots ENABLE ROW LEVEL SECURITY;

-- Bucket privado no Supabase Storage para arquivos de áudio enviados pelos usuários
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'audio-tracks',
  'audio-tracks',
  FALSE,
  26214400, -- 25 MB padrão
  ARRAY['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/flac', 'audio/mp4', 'audio/x-m4a', 'audio/webm', 'audio/opus']
)
ON CONFLICT (id) DO NOTHING;
