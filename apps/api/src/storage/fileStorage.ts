import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

const execFileAsync = promisify(execFile);

const ALLOWED_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.ogg',
  '.opus',
  '.flac',
  '.m4a',
  '.mp4',
  '.webm',
]);

const ALLOWED_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'audio/opus',
  'audio/flac',
  'audio/x-flac',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/webm',
  'video/webm',
]);

export function validateAudioMagicBytes(buffer: Buffer, ext: string, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  const normalizedExt = ext.toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(normalizedExt)) return false;
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())) {
    // Some browsers upload .opus/.flac with application/octet-stream; rely on magic bytes below
    if (mimeType.toLowerCase() !== 'application/octet-stream') return false;
  }

  const head4 = buffer.subarray(0, 4);
  const ascii4 = head4.toString('ascii');

  // MP3 (ID3 tag or MPEG sync frame)
  if (ascii4.startsWith('ID3') || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) {
    return true;
  }
  // WAV (RIFF....WAVE)
  if (ascii4 === 'RIFF' && buffer.length >= 12 && buffer.subarray(8, 12).toString('ascii') === 'WAVE') {
    return true;
  }
  // OGG / Opus
  if (ascii4 === 'OggS') {
    return true;
  }
  // FLAC
  if (ascii4 === 'fLaC') {
    return true;
  }
  // M4A / MP4 (....ftyp)
  if (buffer.length >= 8 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return true;
  }
  // WebM / Matroska EBML
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return true;
  }

  return false;
}

export async function probeAudioDurationMs(
  filePathOrUrl: string,
  ffprobePath = 'ffprobe'
): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      ffprobePath,
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePathOrUrl,
      ],
      { timeout: 10000 }
    );
    const seconds = Number(stdout.trim());
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.round(seconds * 1000);
    }
    return null;
  } catch {
    return null;
  }
}

export interface AudioFileStore {
  saveAudioFile(params: {
    guildId: string;
    originalName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ storagePath: string; durationMs: number | null }>;

  getSignedOrStreamBuffer(storagePath: string): Promise<{
    stream?: NodeJS.ReadableStream;
    signedUrl?: string;
    contentType: string;
  }>;

  deleteAudioFile(storagePath: string): Promise<void>;
}

export class LocalAudioFileStore implements AudioFileStore {
  private readonly baseDir: string;
  private readonly ffprobePath: string;

  constructor(baseDir: string, ffprobePath = 'ffprobe') {
    this.baseDir = path.resolve(baseDir);
    this.ffprobePath = ffprobePath;
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  async saveAudioFile(params: {
    guildId: string;
    originalName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ storagePath: string; durationMs: number | null }> {
    const ext = path.extname(params.originalName).toLowerCase() || '.mp3';
    const safeGuild = params.guildId.replace(/[^a-zA-Z0-9_-]/g, '');
    const relativePath = `${safeGuild}/${randomUUID()}${ext}`;
    const fullPath = path.join(this.baseDir, relativePath);
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, params.buffer);
    const durationMs = await probeAudioDurationMs(fullPath, this.ffprobePath);
    return { storagePath: relativePath, durationMs };
  }

  async getSignedOrStreamBuffer(storagePath: string) {
    const resolved = path.resolve(this.baseDir, storagePath);
    if (!resolved.startsWith(this.baseDir)) {
      throw new Error('Caminho de arquivo inválido.');
    }
    if (!fs.existsSync(resolved)) {
      throw new Error('Arquivo de áudio não encontrado.');
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType =
      ext === '.wav'
        ? 'audio/wav'
        : ext === '.ogg' || ext === '.opus'
          ? 'audio/ogg'
          : ext === '.flac'
            ? 'audio/flac'
            : ext === '.m4a'
              ? 'audio/mp4'
              : ext === '.webm'
                ? 'audio/webm'
                : 'audio/mpeg';

    return {
      stream: fs.createReadStream(resolved),
      contentType,
    };
  }

  async deleteAudioFile(storagePath: string): Promise<void> {
    const resolved = path.resolve(this.baseDir, storagePath);
    if (!resolved.startsWith(this.baseDir)) return;
    await fsp.rm(resolved, { force: true });
  }
}

export class SupabaseAudioFileStore implements AudioFileStore {
  private readonly client: SupabaseClient;
  private readonly bucket: string;
  private readonly ffprobePath: string;

  constructor(client: SupabaseClient, bucket: string, ffprobePath = 'ffprobe') {
    this.client = client;
    this.bucket = bucket;
    this.ffprobePath = ffprobePath;
  }

  async saveAudioFile(params: {
    guildId: string;
    originalName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ storagePath: string; durationMs: number | null }> {
    const ext = path.extname(params.originalName).toLowerCase() || '.mp3';
    const safeGuild = params.guildId.replace(/[^a-zA-Z0-9_-]/g, '');
    const storagePath = `${safeGuild}/${randomUUID()}${ext}`;

    // Probe duration via temporary file before upload
    const tempFile = path.join(osTempDir(), `md-probe-${randomUUID()}${ext}`);
    let durationMs: number | null = null;
    try {
      await fsp.writeFile(tempFile, params.buffer);
      durationMs = await probeAudioDurationMs(tempFile, this.ffprobePath);
    } finally {
      await fsp.rm(tempFile, { force: true }).catch(() => {});
    }

    const { error } = await this.client.storage.from(this.bucket).upload(storagePath, params.buffer, {
      contentType: params.mimeType || 'audio/mpeg',
      upsert: false,
    });
    if (error) throw error;

    return { storagePath, durationMs };
  }

  async getSignedOrStreamBuffer(storagePath: string) {
    const { data, error } = await this.client.storage
      .from(this.bucket)
      .createSignedUrl(storagePath, 120);
    if (error || !data?.signedUrl) {
      throw error ?? new Error('Não foi possível gerar URL assinada do Supabase Storage.');
    }
    return {
      signedUrl: data.signedUrl,
      contentType: 'audio/mpeg',
    };
  }

  async deleteAudioFile(storagePath: string): Promise<void> {
    await this.client.storage.from(this.bucket).remove([storagePath]);
  }
}

function osTempDir(): string {
  return process.env.TMPDIR || process.env.TEMP || process.env.TMP || '/tmp';
}
