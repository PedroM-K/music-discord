import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { UserSession } from '@music-discord/shared';
import { createAppContext, type AppContext } from '../src/app.js';
import { assertProductionConfig, loadConfig, type ApiConfig } from '../src/config.js';
import { buildYtdlpArgs, sanitizeYtdlpError } from '../src/providers/ytdlpHelper.js';
import { SESSION_COOKIE_NAME, createSessionToken } from '../src/security/auth.js';

function makeTestConfig(tmpDir: string): ApiConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    apiUrl: 'http://localhost:4000',
    appUrl: 'http://localhost:5173',
    sessionSecret: 'test-session-secret-very-long-32-chars',
    botInternalSecret: 'test-bot-secret-very-long-32-chars',
    discordClientId: 'test-client',
    discordClientSecret: 'test-secret',
    discordRedirectUri: 'http://localhost:4000/api/auth/discord/callback',
    discordBotToken: '',
    storageDriver: 'sqlite',
    supabaseUrl: '',
    supabaseServiceRoleKey: '',
    supabaseStorageBucket: 'audio-tracks',
    sqlitePath: path.join(tmpDir, 'test.sqlite'),
    localUploadDir: path.join(tmpDir, 'uploads'),
    maxUploadMb: 10,
    inactivityTimeoutMs: 300000,
    ffprobePath: 'ffprobe',
    spotifyClientId: '',
    spotifyClientSecret: '',
    youtubeApiKey: '',
    ytdlpPath: '',
    ytdlpCookiesPath: '',
    ytdlpCookiesB64: '',
    soundcloudClientId: '',
    rateLimitWindowMs: 60000,
    rateLimitMaxRequests: 200,
  };
}

function makeSessionCookie(config: ApiConfig, guildId = 'guild-1'): string {
  const session: UserSession = {
    userId: 'user-123',
    username: 'pedro',
    globalName: 'Pedro',
    avatarUrl: null,
    guilds: [
      {
        id: guildId,
        name: 'Servidor Teste',
        iconUrl: null,
        canManageBot: true,
        botPresent: true,
      },
    ],
  };
  const token = createSessionToken(session, config.sessionSecret);
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Music Discord API integration', () => {
  let tmpDir: string;
  let config: ApiConfig;
  let ctx: AppContext;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-api-test-'));
    config = makeTestConfig(tmpDir);
    ctx = createAppContext(config);
  });

  afterEach(async () => {
    await ctx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces authentication and guild authorization on protected routes', async () => {
    const unauth = await request(ctx.app).get('/api/guilds/guild-1/state');
    expect(unauth.status).toBe(401);

    const cookie = makeSessionCookie(config, 'guild-1');
    const forbidden = await request(ctx.app)
      .get('/api/guilds/other-guild/state')
      .set('Cookie', cookie);
    expect(forbidden.status).toBe(403);

    const allowed = await request(ctx.app)
      .get('/api/guilds/guild-1/state')
      .set('Cookie', cookie);
    expect(allowed.status).toBe(200);
    expect(allowed.body.state.guildId).toBe('guild-1');
  });

  it('validates clip ranges, manages queue ordering, and rejects Spotify direct playback', async () => {
    const cookie = makeSessionCookie(config, 'guild-1');

    // Reject invalid clip range (start > end)
    const invalidClip = await request(ctx.app)
      .post('/api/guilds/guild-1/queue')
      .set('Cookie', cookie)
      .send({
        title: 'Faixa 1',
        artist: 'Artista',
        durationMs: 180000,
        source: 'direct_url',
        storageKind: 'external_reference',
        sourceUrl: 'https://example.com/song.mp3',
        startMs: 90000,
        endMs: 60000,
      });
    expect(invalidClip.status).toBe(400);

    // Reject Spotify direct playback
    const spotifyQueue = await request(ctx.app)
      .post('/api/guilds/guild-1/queue')
      .set('Cookie', cookie)
      .send({
        title: 'Spotify Track',
        artist: 'Artist',
        source: 'spotify',
        storageKind: 'external_reference',
        sourceUrl: 'https://open.spotify.com/track/123',
      });
    expect(spotifyQueue.status).toBe(422);

    // Add 2 valid tracks with specific segment [01:00, 01:13]
    const add1 = await request(ctx.app)
      .post('/api/guilds/guild-1/queue')
      .set('Cookie', cookie)
      .send({
        title: 'Trecho Exato',
        artist: 'Banda A',
        durationMs: 180000,
        source: 'direct_url',
        storageKind: 'external_reference',
        sourceUrl: 'https://example.com/a.mp3',
        startMs: 60000,
        endMs: 73000,
      });
    expect(add1.status).toBe(201);
    expect(add1.body.item.startMs).toBe(60000);
    expect(add1.body.item.endMs).toBe(73000);

    const add2 = await request(ctx.app)
      .post('/api/guilds/guild-1/queue')
      .set('Cookie', cookie)
      .send({
        title: 'Segunda Faixa',
        artist: 'Banda B',
        durationMs: 200000,
        source: 'direct_url',
        storageKind: 'external_reference',
        sourceUrl: 'https://example.com/b.mp3',
      });
    expect(add2.status).toBe(201);

    // Reorder queue
    const id1 = add1.body.item.id;
    const id2 = add2.body.item.id;
    const reorder = await request(ctx.app)
      .put('/api/guilds/guild-1/queue/reorder')
      .set('Cookie', cookie)
      .send({ orderedIds: [id2, id1] });
    expect(reorder.status).toBe(200);
    expect(reorder.body.state.queue.map((q: { id: string }) => q.id)).toEqual([id2, id1]);
  });

  it('supports real audio file upload, library persistence, and playlist segment playback', async () => {
    const cookie = makeSessionCookie(config, 'guild-1');

    // Minimal valid WAV header (RIFF....WAVE)
    const wavHeader = Buffer.alloc(44);
    wavHeader.write('RIFF', 0, 'ascii');
    wavHeader.writeUInt32LE(36, 4);
    wavHeader.write('WAVE', 8, 'ascii');
    wavHeader.write('fmt ', 12, 'ascii');
    wavHeader.writeUInt32LE(16, 16);
    wavHeader.writeUInt16LE(1, 20);
    wavHeader.writeUInt16LE(2, 22);
    wavHeader.writeUInt32LE(48000, 24);
    wavHeader.writeUInt32LE(192000, 28);
    wavHeader.writeUInt16LE(4, 32);
    wavHeader.writeUInt16LE(16, 34);
    wavHeader.write('data', 36, 'ascii');
    wavHeader.writeUInt32LE(0, 40);

    // Upload real stored audio file
    const uploadRes = await request(ctx.app)
      .post('/api/guilds/guild-1/library/upload')
      .set('Cookie', cookie)
      .field('title', 'Vinheta Oficial')
      .field('artist', 'Estúdio')
      .field('defaultStartMs', '1000')
      .field('defaultEndMs', '5000')
      .attach('file', wavHeader, { filename: 'vinheta.wav', contentType: 'audio/wav' });

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.track.storageKind).toBe('stored_file');
    expect(uploadRes.body.track.playable).toBe(true);
    expect(uploadRes.body.track.defaultStartMs).toBe(1000);
    expect(uploadRes.body.track.defaultEndMs).toBe(5000);

    // Reject non-audio disguised file
    const badUpload = await request(ctx.app)
      .post('/api/guilds/guild-1/library/upload')
      .set('Cookie', cookie)
      .attach('file', Buffer.from('not-audio-content'), {
        filename: 'fake.mp3',
        contentType: 'audio/mpeg',
      });
    expect(badUpload.status).toBe(400);

    // Create playlist and add track with custom interval
    const plRes = await request(ctx.app)
      .post('/api/guilds/guild-1/playlists')
      .set('Cookie', cookie)
      .send({ name: 'Setlist Principal', repeatMode: 'queue', shuffle: false });
    expect(plRes.status).toBe(201);
    const playlistId = plRes.body.playlist.id;

    const addPt = await request(ctx.app)
      .post(`/api/guilds/guild-1/playlists/${playlistId}/tracks`)
      .set('Cookie', cookie)
      .send({ trackId: uploadRes.body.track.id, startMs: 2000, endMs: 4000 });
    expect(addPt.status).toBe(201);

    // Play playlist into guild queue
    const playPl = await request(ctx.app)
      .post(`/api/guilds/guild-1/playlists/${playlistId}/play`)
      .set('Cookie', cookie)
      .send({ replaceQueue: true });
    expect(playPl.status).toBe(200);
    expect(playPl.body.state.queue).toHaveLength(1);
    expect(playPl.body.state.queue[0].startMs).toBe(2000);
    expect(playPl.body.state.queue[0].endMs).toBe(4000);
    expect(playPl.body.state.repeatMode).toBe('queue');

    // Verify persistence across API restart (new AppContext on same SQLite file)
    await ctx.close();
    ctx = createAppContext(config);
    const afterRestart = await request(ctx.app)
      .get('/api/guilds/guild-1/playlists')
      .set('Cookie', cookie);
    expect(afterRestart.status).toBe(200);
    expect(afterRestart.body.playlists).toHaveLength(1);
    expect(afterRestart.body.playlists[0].tracks[0].startMs).toBe(2000);
  });

  it('synchronizes bot and web client over WebSockets in real time and advances segments', async () => {
    await new Promise<void>((resolve) => ctx.server.listen(0, resolve));
    const addr = ctx.server.address() as { port: number };
    const wsBase = `ws://127.0.0.1:${addr.port}`;
    const cookie = makeSessionCookie(config, 'guild-1');

    // Connect bot WS
    const botWs = new WebSocket(`${wsBase}/ws/bot`, {
      headers: { 'x-bot-secret': config.botInternalSecret },
    });
    await new Promise<void>((resolve) => botWs.once('open', resolve));
    botWs.send(JSON.stringify({ type: 'bot:hello', uptimeMs: 1000, guildIds: ['guild-1'] }));

    // Connect authenticated web client WS
    const clientWs = new WebSocket(`${wsBase}/ws/client`, {
      headers: { Cookie: cookie },
    });
    await new Promise<void>((resolve) => clientWs.once('open', resolve));

    const updates: Array<{ volume: number; botOnline: boolean; queue: Array<{ id: string }> }> = [];
    clientWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; state?: (typeof updates)[number] };
      if (msg.type === 'state:update' && msg.state) {
        updates.push(msg.state);
      }
    });

    clientWs.send(JSON.stringify({ type: 'subscribe', guildId: 'guild-1' }));
    await new Promise((r) => setTimeout(r, 100));

    // Change volume via API -> should broadcast to web client & send command to bot
    const botCommands: string[] = [];
    botWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as {
        type: string;
        command?: { requestId: string; guildId: string; type: string };
      };
      if (msg.type === 'api:command' && msg.command) {
        botCommands.push(msg.command.type);
        botWs.send(
          JSON.stringify({
            type: 'bot:command_ack',
            requestId: msg.command.requestId,
            guildId: msg.command.guildId,
            ok: true,
          })
        );
      }
    });

    const volRes = await request(ctx.app)
      .post('/api/guilds/guild-1/player/volume')
      .set('Cookie', cookie)
      .send({ volume: 55 });
    expect(volRes.status).toBe(200);
    await new Promise((r) => setTimeout(r, 100));

    expect(botCommands).toContain('set_volume');
    expect(updates.some((u) => u.volume === 55 && u.botOnline)).toBe(true);

    // Enqueue 2 tracks and verify segment_ended automatically advances to track 2 & supports previous
    const q1 = await request(ctx.app)
      .post('/api/guilds/guild-1/queue')
      .set('Cookie', cookie)
      .send({
        title: 'Faixa 1',
        artist: 'Artista',
        durationMs: 120000,
        source: 'direct_url',
        storageKind: 'external_reference',
        sourceUrl: 'https://example.com/1.mp3',
        startMs: 60000,
        endMs: 73000,
      });
    const q2 = await request(ctx.app)
      .post('/api/guilds/guild-1/queue')
      .set('Cookie', cookie)
      .send({
        title: 'Faixa 2',
        artist: 'Artista',
        durationMs: 120000,
        source: 'direct_url',
        storageKind: 'external_reference',
        sourceUrl: 'https://example.com/2.mp3',
      });
    expect(q1.status).toBe(201);
    expect(q2.status).toBe(201);

    botWs.send(
      JSON.stringify({
        type: 'bot:track_finished',
        guildId: 'guild-1',
        finishedQueueItemId: q1.body.item.id,
        reason: 'segment_ended',
      })
    );
    await new Promise((r) => setTimeout(r, 150));

    const stateAfter = await request(ctx.app)
      .get('/api/guilds/guild-1/state')
      .set('Cookie', cookie);
    expect(stateAfter.body.state.queue).toHaveLength(1);
    expect(stateAfter.body.state.currentTrack.id).toBe(q2.body.item.id);
    expect(stateAfter.body.state.canGoPrevious).toBe(true);

    const prevRes = await request(ctx.app)
      .post('/api/guilds/guild-1/player/previous')
      .set('Cookie', cookie);
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.state.queue[0].title).toBe('Faixa 1');
    expect(prevRes.body.state.queue[0].startMs).toBe(60000);
    expect(prevRes.body.state.queue[0].endMs).toBe(73000);

    // Verify local-agent RPC resolution bridge (Render API -> connected PC bot -> API)
    botWs.send(
      JSON.stringify({
        type: 'bot:hello',
        uptimeMs: 1200,
        guildIds: ['guild-1'],
        supportsLocalYtdlp: true,
      })
    );
    await new Promise((r) => setTimeout(r, 80));

    botWs.on('message', (raw) => {
      const m = JSON.parse(raw.toString()) as {
        type: string;
        requestId?: string;
        url?: string;
      };
      if (m.type === 'api:resolve_url' && m.requestId) {
        botWs.send(
          JSON.stringify({
            type: 'bot:resolve_url_result',
            requestId: m.requestId,
            ok: true,
            result: {
              playable: true,
              source: 'youtube',
              storageKind: 'external_reference',
              title: 'Faixa via Agente Local',
              artist: 'Canal Teste',
              coverUrl: null,
              durationMs: 120000,
              externalUrl: m.url,
              streamUrl: 'https://cdn.example.com/audio.webm',
              complianceNote: null,
            },
          })
        );
      }
    });

    const resolvedViaBot = await ctx.hub.resolveUrlViaBot('https://youtu.be/IzLqCzYqNfQ');
    expect(resolvedViaBot?.playable).toBe(true);
    expect(resolvedViaBot?.title).toBe('Faixa via Agente Local');

    botWs.close();
    clientWs.close();
  });

  it('builds bot invite URLs, production validation guards, and yt-dlp cloud flags', async () => {
    const inviteRes = await request(ctx.app).get('/api/auth/invite-url?guildId=123456');
    expect(inviteRes.status).toBe(200);
    expect(inviteRes.body.url).toContain('client_id=test-client');
    expect(inviteRes.body.url).toContain('guild_id=123456');

    expect(() =>
      assertProductionConfig({
        ...config,
        nodeEnv: 'production',
        sessionSecret: 'dev-only-insecure-session-secret-change-in-production',
      })
    ).toThrow(/SESSION_SECRET/);

    const cookieB64 = Buffer.from('# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tTEST\t1\n').toString('base64');
    const args = buildYtdlpArgs(['-j', 'https://youtube.com/watch?v=dQw4w9WgXcQ'], {
      cookiesB64: cookieB64,
    });
    expect(args).toContain('--js-runtimes');
    expect(args).toContain('node');
    expect(args).toContain('--cookies');

    const friendly = sanitizeYtdlpError(
      new Error("Command failed: /usr/local/bin/yt-dlp ERROR: [youtube] xyz: Sign in to confirm you're not a bot."),
      'YouTube'
    );
    expect(friendly).toContain('bloqueou a extração automática');
    expect(friendly).not.toContain('/usr/local/bin/yt-dlp');

    const prevEnv = {
      RENDER_EXTERNAL_URL: process.env.RENDER_EXTERNAL_URL,
      API_URL: process.env.API_URL,
      APP_URL: process.env.APP_URL,
      DISCORD_REDIRECT_URI: process.env.DISCORD_REDIRECT_URI,
    };
    try {
      process.env.RENDER_EXTERNAL_URL = 'https://sonora-test.onrender.com/';
      delete process.env.API_URL;
      delete process.env.APP_URL;
      delete process.env.DISCORD_REDIRECT_URI;
      const loaded = loadConfig();
      expect(loaded.apiUrl).toBe('https://sonora-test.onrender.com');
      expect(loaded.appUrl).toBe('https://sonora-test.onrender.com');
      expect(loaded.discordRedirectUri).toBe(
        'https://sonora-test.onrender.com/api/auth/discord/callback'
      );
    } finally {
      Object.entries(prevEnv).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });
});
