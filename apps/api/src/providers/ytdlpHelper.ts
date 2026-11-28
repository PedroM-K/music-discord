import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface YtdlpOptions {
  cookiesPath?: string;
  cookiesB64?: string;
}

const DEFAULT_COOKIES_TEMP_PATH = path.join(os.tmpdir(), 'music-discord-ytdlp-cookies.txt');

/**
 * Resolves an optional Netscape cookies.txt file path from YTDLP_COOKIES_PATH
 * or base64-encoded YTDLP_COOKIES_B64 so cloud VPS instances can pass user-supplied cookies safely.
 */
export function resolveYtdlpCookiesPath(options?: YtdlpOptions): string | null {
  const explicitPath = options?.cookiesPath?.trim();
  if (explicitPath && fs.existsSync(explicitPath)) {
    return explicitPath;
  }

  const rawB64 = options?.cookiesB64?.trim();
  if (!rawB64) return null;

  try {
    const decoded = Buffer.from(rawB64, 'base64').toString('utf8');
    if (!decoded.trim()) return null;
    fs.writeFileSync(DEFAULT_COOKIES_TEMP_PATH, decoded, { encoding: 'utf8', mode: 0o600 });
    return DEFAULT_COOKIES_TEMP_PATH;
  } catch {
    return null;
  }
}

/**
 * Prepends Node.js JS-runtime and optional cookies flags to yt-dlp CLI arguments.
 */
export function buildYtdlpArgs(baseArgs: string[], options?: YtdlpOptions): string[] {
  const args = ['--js-runtimes', 'node'];
  const cookiesFile = resolveYtdlpCookiesPath(options);
  if (cookiesFile) {
    args.push('--cookies', cookiesFile);
  }
  return [...args, ...baseArgs];
}

/**
 * Converts verbose yt-dlp CLI failures into concise user-facing guidance without leaking shell flags.
 */
export function sanitizeYtdlpError(err: unknown, providerLabel = 'YouTube'): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (lower.includes('not a bot') || lower.includes('sign in') || lower.includes('cookies')) {
    return `O ${providerLabel} bloqueou a extração automática pelo IP do servidor na nuvem. Busque uma alternativa no SoundCloud/Audius, envie um arquivo de áudio ou configure YTDLP_COOKIES_B64.`;
  }

  if (lower.includes('unavailable') || lower.includes('private video')) {
    return `Este vídeo ou faixa está indisponível ou privado no ${providerLabel}.`;
  }

  if (lower.includes('command failed')) {
    return `Não foi possível extrair o fluxo de áudio do ${providerLabel} neste servidor.`;
  }

  return raw.slice(0, 180) || `Falha na extração externa do ${providerLabel}.`;
}
