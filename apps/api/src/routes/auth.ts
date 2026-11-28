import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import type { UserSession } from '@music-discord/shared';
import type { ApiConfig } from '../config.js';
import type { RealtimeHub } from '../realtime/hub.js';
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  buildAuthorizedGuilds,
  createSessionToken,
  type AuthenticatedRequest,
  type DiscordGuildRaw,
  type DiscordUserRaw,
} from '../security/auth.js';

const DEFAULT_BOT_PERMISSIONS = '36703232';

/**
 * Builds the Discord OAuth2 URL to invite the bot to a server with voice and command permissions.
 */
export function buildBotInviteUrl(clientId: string, guildId?: string): string | null {
  if (!clientId) return null;
  const inviteUrl = new URL('https://discord.com/oauth2/authorize');
  inviteUrl.searchParams.set('client_id', clientId);
  inviteUrl.searchParams.set('permissions', DEFAULT_BOT_PERMISSIONS);
  inviteUrl.searchParams.set('scope', 'bot applications.commands');
  if (guildId) {
    inviteUrl.searchParams.set('guild_id', guildId);
  }
  return inviteUrl.toString();
}

export function createAuthRouter(config: ApiConfig, hub: RealtimeHub): Router {
  const router = Router();

  router.get('/invite-url', (req, res) => {
    const guildId = typeof req.query.guildId === 'string' ? req.query.guildId.trim() : undefined;
    res.json({ url: buildBotInviteUrl(config.discordClientId, guildId || undefined) });
  });

  router.get('/discord/login', (_req, res) => {
    if (!config.discordClientId || !config.discordClientSecret) {
      res.status(503).json({
        error:
          'Discord OAuth2 não está configurado no servidor. Preencha DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET e DISCORD_REDIRECT_URI no .env.',
      });
      return;
    }

    const state = crypto.randomBytes(24).toString('hex');
    const useSecureCookie = config.appUrl.startsWith('https://');
    res.cookie(OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: useSecureCookie,
      maxAge: 10 * 60 * 1000,
    });

    const authorizeUrl = new URL('https://discord.com/api/oauth2/authorize');
    authorizeUrl.searchParams.set('client_id', config.discordClientId);
    authorizeUrl.searchParams.set('redirect_uri', config.discordRedirectUri);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('scope', 'identify guilds');
    authorizeUrl.searchParams.set('state', state);

    res.redirect(authorizeUrl.toString());
  });

  router.get('/discord/callback', async (req, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const expectedState = req.cookies?.[OAUTH_STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(OAUTH_STATE_COOKIE_NAME);

    if (!code || !state || !expectedState || state !== expectedState) {
      res.redirect(`${config.appUrl}/?authError=invalid_state`);
      return;
    }

    try {
      const tokenBody = new URLSearchParams({
        client_id: config.discordClientId,
        client_secret: config.discordClientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.discordRedirectUri,
      });

      const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
        signal: AbortSignal.timeout(10000),
      });

      if (!tokenRes.ok) {
        res.redirect(`${config.appUrl}/?authError=token_exchange_failed`);
        return;
      }

      const tokenJson = (await tokenRes.json()) as { access_token: string };

      const [userRes, guildsRes] = await Promise.all([
        fetch('https://discord.com/api/users/@me', {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
          signal: AbortSignal.timeout(10000),
        }),
        fetch('https://discord.com/api/users/@me/guilds', {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
          signal: AbortSignal.timeout(10000),
        }),
      ]);

      if (!userRes.ok || !guildsRes.ok) {
        res.redirect(`${config.appUrl}/?authError=discord_profile_failed`);
        return;
      }

      const rawUser = (await userRes.json()) as DiscordUserRaw;
      const rawGuilds = (await guildsRes.json()) as DiscordGuildRaw[];

      const session: UserSession = {
        userId: rawUser.id,
        username: rawUser.username,
        globalName: rawUser.global_name,
        avatarUrl: rawUser.avatar
          ? `https://cdn.discordapp.com/avatars/${rawUser.id}/${rawUser.avatar}.png`
          : null,
        guilds: buildAuthorizedGuilds(rawGuilds, hub.getBotGuildIds()),
      };

      const jwt = createSessionToken(session, config.sessionSecret);
      res.cookie(SESSION_COOKIE_NAME, jwt, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.appUrl.startsWith('https://'),
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.redirect(config.appUrl);
    } catch {
      res.redirect(`${config.appUrl}/?authError=unexpected_error`);
    }
  });

  router.get('/me', (req: AuthenticatedRequest, res) => {
    const botInviteUrl = buildBotInviteUrl(config.discordClientId);
    if (!req.userSession) {
      res.status(401).json({
        authenticated: false,
        oauthConfigured: Boolean(config.discordClientId && config.discordClientSecret),
        botInviteUrl,
      });
      return;
    }

    const botGuildIds = hub.getBotGuildIds();
    const guilds = req.userSession.guilds.map((g) => ({
      ...g,
      botPresent: botGuildIds.has(g.id),
    }));

    res.json({
      authenticated: true,
      oauthConfigured: Boolean(config.discordClientId && config.discordClientSecret),
      botInviteUrl,
      user: {
        ...req.userSession,
        guilds,
      },
    });
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME);
    res.json({ ok: true });
  });

  return router;
}
