import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthorizedGuild, UserSession } from '@music-discord/shared';
import type { ApiConfig } from '../config.js';

export const SESSION_COOKIE_NAME = 'md_session';
export const OAUTH_STATE_COOKIE_NAME = 'md_oauth_state';

interface SignedSessionPayload {
  user: UserSession;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): Buffer {
  return Buffer.from(input, 'base64url');
}

export function signPayload(payload: object, secret: string, ttlSeconds: number): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64UrlEncode(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  const data = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySignedToken<T extends { exp?: number }>(token: string, secret: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const data = `${header}.${body}`;
    const expectedSig = crypto.createHmac('sha256', secret).update(data).digest();
    const actualSig = base64UrlDecode(sig);
    if (expectedSig.length !== actualSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

    const parsed = JSON.parse(base64UrlDecode(body).toString('utf8')) as T;
    if (parsed.exp && Math.floor(Date.now() / 1000) > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createSessionToken(user: UserSession, secret: string, ttlSeconds = 60 * 60 * 24 * 7): string {
  return signPayload({ user }, secret, ttlSeconds);
}

export function verifySessionToken(token: string, secret: string): UserSession | null {
  const decoded = verifySignedToken<SignedSessionPayload>(token, secret);
  return decoded?.user ?? null;
}

export function createMediaStreamToken(
  guildId: string,
  trackId: string,
  secret: string,
  ttlSeconds = 300
): string {
  return signPayload({ guildId, trackId, scope: 'media' }, secret, ttlSeconds);
}

export function verifyMediaStreamToken(
  token: string,
  guildId: string,
  trackId: string,
  secret: string
): boolean {
  const decoded = verifySignedToken<{ guildId: string; trackId: string; scope: string; exp: number }>(
    token,
    secret
  );
  return Boolean(
    decoded &&
      decoded.scope === 'media' &&
      decoded.guildId === guildId &&
      decoded.trackId === trackId
  );
}

export function constantTimeSecretMatch(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hasManagePermissions(permissionsStr: string, isOwner: boolean): boolean {
  if (isOwner) return true;
  try {
    const perms = BigInt(permissionsStr);
    const ADMINISTRATOR = 0x8n;
    const MANAGE_CHANNELS = 0x10n;
    const MANAGE_GUILD = 0x20n;
    return (
      (perms & ADMINISTRATOR) === ADMINISTRATOR ||
      (perms & MANAGE_GUILD) === MANAGE_GUILD ||
      (perms & MANAGE_CHANNELS) === MANAGE_CHANNELS
    );
  } catch {
    return false;
  }
}

export interface AuthenticatedRequest extends Request {
  userSession?: UserSession;
}

export function attachSessionMiddleware(config: ApiConfig) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (token) {
      const session = verifySessionToken(token, config.sessionSecret);
      if (session) {
        req.userSession = session;
      }
    }
    next();
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.userSession) {
    res.status(401).json({ error: 'Autenticação necessária. Faça login com o Discord.' });
    return;
  }
  next();
}

export function requireGuildAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.userSession) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }
  const guildId = String(req.params.guildId ?? '');
  const guild = req.userSession.guilds.find((g) => g.id === guildId);
  if (!guild || !guild.canManageBot) {
    res.status(403).json({
      error: 'Você não possui permissão para administrar o bot neste servidor Discord.',
    });
    return;
  }
  next();
}

export function requireInternalBotSecret(config: ApiConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.header('x-bot-secret');
    if (!constantTimeSecretMatch(header, config.botInternalSecret)) {
      res.status(401).json({ error: 'Credencial interna do bot inválida.' });
      return;
    }
    next();
  };
}

export interface DiscordUserRaw {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

export interface DiscordGuildRaw {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
}

export function buildAuthorizedGuilds(
  userGuilds: DiscordGuildRaw[],
  botGuildIds: Set<string>
): AuthorizedGuild[] {
  return userGuilds
    .map((g) => {
      const canManage = hasManagePermissions(g.permissions, g.owner);
      return {
        id: g.id,
        name: g.name,
        iconUrl: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null,
        canManageBot: canManage,
        botPresent: botGuildIds.has(g.id),
      };
    })
    .filter((g) => g.canManageBot);
}
