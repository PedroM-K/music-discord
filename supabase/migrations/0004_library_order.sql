-- ============================================================================
-- Ordem personalizada na Biblioteca Musical (drag-and-drop livre)
-- ============================================================================

ALTER TABLE public.library_tracks
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

WITH ordered AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY guild_id ORDER BY created_at DESC) - 1 AS rn
  FROM public.library_tracks
)
UPDATE public.library_tracks lt
SET sort_order = ordered.rn
FROM ordered
WHERE lt.id = ordered.id;

CREATE INDEX IF NOT EXISTS idx_library_tracks_guild_order
  ON public.library_tracks (guild_id, sort_order ASC, created_at DESC);
