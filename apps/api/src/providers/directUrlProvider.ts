import net from 'node:net';
import path from 'node:path';
import type { ProviderResolveResult, ProviderSearchResult } from '@music-discord/shared';
import type { MusicProvider } from './types.js';

const AUDIO_EXTENSIONS = new Set(['.mp3', '.ogg', '.opus', '.wav', '.flac', '.m4a', '.aac', '.webm']);

export function isPrivateOrUnsafeHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) {
    return true;
  }

  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const [a, b] = lower.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }

  if (ipVersion === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }

  return false;
}

export class DirectUrlProvider implements MusicProvider {
  readonly id = 'direct_url' as const;
  readonly label = 'URL Direta de Áudio';
  readonly supportsSearch = false;
  readonly supportsDirectPlayback = true;

  canHandleUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const ext = path.extname(parsed.pathname).toLowerCase();
      return AUDIO_EXTENSIONS.has(ext);
    } catch {
      return false;
    }
  }

  async search(_query: string): Promise<ProviderSearchResult[]> {
    return [];
  }

  async resolveUrl(rawUrl: string): Promise<ProviderResolveResult> {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Somente URLs HTTP ou HTTPS são permitidas.');
    }
    if (isPrivateOrUnsafeHostname(parsed.hostname)) {
      throw new Error('Endereços locais ou privados não são permitidos por segurança.');
    }

    let contentType = '';
    try {
      const headRes = await fetch(rawUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(6000),
      });
      contentType = headRes.headers.get('content-type') ?? '';
      if (
        contentType &&
        !contentType.startsWith('audio/') &&
        !contentType.includes('ogg') &&
        !contentType.includes('octet-stream')
      ) {
        throw new Error(`A URL retornou tipo "${contentType}", que não é um fluxo de áudio direto.`);
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('fluxo de áudio')) {
        throw err;
      }
      // Some CDNs block HEAD; allow ffmpeg to probe if extension is valid
    }

    const fileName = decodeURIComponent(path.basename(parsed.pathname) || 'Faixa externa');
    const cleanTitle = fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ');

    return {
      playable: true,
      source: 'direct_url',
      storageKind: 'external_reference',
      title: cleanTitle || 'Áudio via URL Direta',
      artist: parsed.hostname,
      coverUrl: null,
      durationMs: null,
      externalUrl: rawUrl,
      streamUrl: rawUrl,
      complianceNote: null,
    };
  }
}
