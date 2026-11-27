import { z } from 'zod';
import { validateClipRange } from './timestamps.js';

export const MusicSourceSchema = z.enum([
  'upload',
  'direct_url',
  'audius',
  'soundcloud',
  'youtube',
  'youtube_music',
  'spotify',
]);

export const StorageKindSchema = z.enum(['stored_file', 'external_reference']);

export const RepeatModeSchema = z.enum(['off', 'track', 'queue']);

export const AudioFilterSchema = z.enum([
  'off',
  'bassboost',
  'nightcore',
  'vaporwave',
  '8d',
  'karaoke',
]);

export const ClipRangeInputSchema = z
  .object({
    startMs: z.number().int().nonnegative().nullable().optional(),
    endMs: z.number().int().positive().nullable().optional(),
    durationMs: z.number().int().positive().nullable().optional(),
  })
  .superRefine((val, ctx) => {
    const check = validateClipRange(val.startMs ?? null, val.endMs ?? null, val.durationMs ?? null);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.error ?? 'Intervalo de reprodução inválido.',
      });
    }
  });

export const AddQueueItemSchema = z.object({
  trackId: z.string().uuid().nullable().optional(),
  title: z.string().min(1).max(300),
  artist: z.string().min(1).max(200).default('Desconhecido'),
  coverUrl: z.string().url().nullable().optional(),
  durationMs: z.number().int().positive().nullable().optional(),
  source: MusicSourceSchema,
  storageKind: StorageKindSchema,
  sourceUrl: z.string().min(1).nullable().optional(),
  storagePath: z.string().min(1).nullable().optional(),
  startMs: z.number().int().nonnegative().nullable().optional(),
  endMs: z.number().int().positive().nullable().optional(),
  playNow: z.boolean().optional(),
});

export const UpdateQueueItemClipSchema = z.object({
  startMs: z.number().int().nonnegative().nullable(),
  endMs: z.number().int().positive().nullable(),
});

export const ReorderQueueSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1),
  expectedRevision: z.number().int().nonnegative().optional(),
});

export const UpdateGuildSettingsSchema = z.object({
  volume: z.number().int().min(0).max(150).optional(),
  repeatMode: RepeatModeSchema.optional(),
  shuffle: z.boolean().optional(),
  autoplay: z.boolean().optional(),
  audioFilter: AudioFilterSchema.optional(),
  stay247: z.boolean().optional(),
  inactivityTimeoutMs: z.number().int().min(10000).max(3600000).optional(),
  recoverQueueOnRestart: z.boolean().optional(),
});

export const CreateLibraryTrackSchema = z.object({
  title: z.string().min(1).max(300),
  artist: z.string().min(1).max(200).default('Desconhecido'),
  coverUrl: z.string().url().nullable().optional(),
  durationMs: z.number().int().positive().nullable().optional(),
  source: MusicSourceSchema,
  storageKind: StorageKindSchema,
  externalUrl: z.string().min(1).nullable().optional(),
  storagePath: z.string().min(1).nullable().optional(),
  mimeType: z.string().nullable().optional(),
  fileSizeBytes: z.number().int().positive().nullable().optional(),
  playable: z.boolean().default(true),
  complianceNote: z.string().nullable().optional(),
  defaultStartMs: z.number().int().nonnegative().nullable().optional(),
  defaultEndMs: z.number().int().positive().nullable().optional(),
});

export const UpdateLibraryTrackSchema = z.object({
  title: z.string().min(1).max(300).optional(),
  artist: z.string().min(1).max(200).optional(),
  defaultStartMs: z.number().int().nonnegative().nullable().optional(),
  defaultEndMs: z.number().int().positive().nullable().optional(),
  isFavorite: z.boolean().optional(),
});

export const CreatePlaylistSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).nullable().optional(),
  repeatMode: RepeatModeSchema.optional(),
  shuffle: z.boolean().optional(),
});

export const UpdatePlaylistSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(500).nullable().optional(),
  repeatMode: RepeatModeSchema.optional(),
  shuffle: z.boolean().optional(),
});

export const AddPlaylistTrackSchema = z.object({
  trackId: z.string().uuid(),
  startMs: z.number().int().nonnegative().nullable().optional(),
  endMs: z.number().int().positive().nullable().optional(),
});

export const ReorderPlaylistTracksSchema = z.object({
  orderedPlaylistTrackIds: z.array(z.string().uuid()).min(1),
});
