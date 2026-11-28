# Sonora — Bot de Música para Discord + Painel Web de Controle

Sistema completo e pronto para produção composto por **Bot Discord (`apps/bot`)**, **API + Hub em Tempo Real (`apps/api`)** e **Painel Web (`apps/web`)**, com persistência no **Supabase (PostgreSQL + Storage)**, reprodução exata de trechos configuráveis (`01:00` → `01:13`), controle gradual de volume por servidor, biblioteca musical separando arquivos próprios de referências externas, playlists persistentes e sincronização bidirecional em tempo real via WebSocket.

---

## Arquitetura do Sistema

```text
music-discord/
├── apps/
│   ├── api/        # Express + WebSockets (/ws/bot, /ws/client) + OAuth2 + Provedores + Supabase/SQLite
│   ├── bot/        # discord.js v14 + @discordjs/voice + DAVE E2EE + FFmpeg segment pipeline
│   └── web/        # React 19 + TypeScript + Tailwind CSS (Painel de Controle)
├── packages/
│   └── shared/     # Tipos TypeScript, schemas Zod, parser/validador de timestamps (MM:SS.mmm)
├── supabase/
│   ├── config.toml
│   └── migrations/0001_initial_schema.sql
├── docs/
│   ├── HOSTING.md       # Comparativo detalhado de Render Free, Modo Híbrido, VPS e Railway
│   └── ORACLE_CLOUD.md  # Passo a passo 24h grátis na Oracle Cloud Always Free
├── deploy/
│   ├── entrypoint.sh    # Supervisor API + Bot para container único (Render/Docker)
│   └── oracle-setup.sh  # Instalador Docker + firewall + swap para VPS Ubuntu
├── .env.remote.example  # Configuração de 3 linhas para modo híbrido (Bot no PC + Site no Render)
├── iniciar-bot-remoto.bat # Inicia o bot no PC conectado ao site do Render (YouTube sem cookies)
├── iniciar-local.bat    # Inicia Site + API + Bot 100% locais no PC
├── Caddyfile            # Proxy reverso HTTPS automático para VPS
├── Dockerfile.all       # Container único Web + API + Bot (usado no render.yaml)
├── Dockerfile.api
├── Dockerfile.bot
├── docker-compose.yml
├── railway.toml
├── render.yaml
└── .env.example
```

### Limitações Técnicas e Conformidade Legal
- **Fontes de áudio e DRM:** O sistema utiliza arquitetura de provedores independentes (`apps/api/src/providers/`).
  - **Arquivos próprios enviados (`upload`):** Armazenados de forma privada no Supabase Storage (ou disco local em modo `sqlite`), com validação de *magic bytes* e limite de tamanho (`MAX_UPLOAD_MB`). **100% reproduzíveis.**
  - **Audius (`audius`) e URLs Diretas (`direct_url`):** Reproduzíveis diretamente via API aberta/HTTP com proteção anti-SSRF.
  - **Spotify (`spotify`):** O Spotify protege seu áudio com DRM e não autoriza transmissão direta em bots. A integração realiza busca e leitura de metadados e permite salvar a faixa **apenas como referência externa** na biblioteca, sugerindo alternativas legítimas (envio de arquivo próprio ou fonte aberta compatível).
  - **SoundCloud / YouTube:** Dependem da configuração opcional pelo administrador (`SOUNDCLOUD_CLIENT_ID`, `YOUTUBE_API_KEY`, `YTDLP_PATH`) e estão sujeitos aos Termos de Uso e bloqueios anti-bot de IPs de datacenter. Nenhuma proteção DRM ou paywall é burlada.
- **Processamento de trechos (`Início` → `Término`):** Executado integralmente no backend/bot usando `ffmpeg -ss <inicio> -t <duracao>` + relógio interno no `GuildPlayer`. Não depende de nenhuma aba do navegador aberta.

---

## 1. Configurar o Bot no Discord Developer Portal

1. Acesse o [Discord Developer Portal](https://discord.com/developers/applications) e clique em **New Application**.
2. Dê um nome à aplicação (ex.: `Sonora Music`) e anote o **Application ID** (`DISCORD_CLIENT_ID`).
3. Em **OAuth2 → General**:
   - Copie o **Client Secret** (`DISCORD_CLIENT_SECRET`).
   - Em **Redirects**, adicione a URL de callback:
     - Local: `http://localhost:4000/api/auth/discord/callback`
     - Produção: `https://seu-dominio-da-api.com/api/auth/discord/callback`
4. Em **Bot**:
   - Clique em **Reset Token** e copie o token (`DISCORD_BOT_TOKEN`).
   - Deixe **Public Bot** conforme sua preferência (ou desmarque se for uso privado).
   - Em **Privileged Gateway Intents**, não é necessário ativar *Message Content* (o bot usa Slash Commands e `GuildVoiceStates`), mantendo a aplicação compatível com os requisitos padrão.
5. Em **OAuth2 → URL Generator**:
   - Marque os scopes: `bot` e `applications.commands`.
   - Marque as permissões de bot: `View Channels`, `Connect`, `Speak`, `Use Voice Activity`, `Send Messages`, `Embed Links`.
   - Abra a URL gerada e adicione o bot ao seu servidor Discord.

---

## 2. Configurar o Supabase (Banco de Dados e Storage)

1. Crie um projeto no [Supabase](https://supabase.com/).
2. No painel do Supabase, vá em **SQL Editor** e execute integralmente o conteúdo de:
   - `supabase/migrations/0001_initial_schema.sql`
   (Ou execute via CLI: `supabase db push`).
3. Isso criará as tabelas (`guild_settings`, `library_tracks`, `queue_items`, `playlists`, `playlist_tracks`, `playback_history`, `guild_player_snapshots`), habilitará RLS em todas elas e criará o bucket privado `audio-tracks`.
4. Em **Project Settings → API**, copie:
   - **Project URL** → `SUPABASE_URL`
   - **service_role secret** → `SUPABASE_SERVICE_ROLE_KEY` (mantenha apenas no backend; nunca exponha no frontend).

---

## 3. Configurar Variáveis de Ambiente

Copie o arquivo de exemplo na raiz do projeto:

```bash
cp .env.example .env
```

Preencha as variáveis principais no `.env`:

- `SESSION_SECRET` e `BOT_INTERNAL_SECRET`: strings aleatórias longas (32+ caracteres).
- `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`.
- `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET=audio-tracks`.
  - *Nota:* Para testes locais sem Supabase, é possível definir `STORAGE_DRIVER=sqlite`.
- `BOT_API_WS_URL=ws://localhost:4000/ws/bot` e `BOT_API_HTTP_URL=http://localhost:4000`.
- `FFMPEG_PATH=ffmpeg` (certifique-se de que `ffmpeg` e `ffprobe` estejam instalados e no `PATH`).

---

## 4. Executar Localmente

Pré-requisitos: **Node.js 22+** (testado no Node 24) e **FFmpeg** instalado no sistema.

```bash
# 1. Instalar dependências do monorepo
npm install

# 2. Compilar o pacote compartilhado
npm run build --workspace=@music-discord/shared

# 3. Iniciar os 3 serviços em terminais separados:
npm run dev:api
npm run dev:bot
npm run dev:web
```

Acesse o painel em `http://localhost:5173`.

---

## 5. Como Conectar o Painel ao Bot e Publicar em Produção

Consulte o guia completo em [docs/ORACLE_CLOUD.md](docs/ORACLE_CLOUD.md) (hospedagem 24h gratuita permanente) ou [docs/HOSTING.md](docs/HOSTING.md). Resumo:

1. **Bot sempre online (`apps/bot`):** Hospede em **VPS (Docker)**, **Railway** ou **Render (plano pago Starter+ Worker)**, pois o bot precisa de processo contínuo 24/7 e conexões UDP de voz. Não use serviços que hibernam por inatividade.
2. **API + Painel Web (`apps/api` + `apps/web`):**
   - Com Docker (`docker compose up -d --build`), o container da API já compila e serve o painel React em `https://seu-dominio`, ou você pode publicar `apps/web` na Vercel/Cloudflare Pages configurando `VITE_API_URL` e `VITE_WS_URL` apontando para sua API HTTPS/WSS.
   - Em produção, configure `BOT_API_WS_URL` (ex.: `wss://sua-api.com/ws/bot` ou rede interna Docker/Railway `ws://api:4000/ws/bot`) e mantenha o mesmo `BOT_INTERNAL_SECRET` na API e no Bot.
3. **Health Checks:**
   - API: `GET /health` (porta `4000`)
   - Bot: `GET /health` (porta `4001`)

---

## 6. Como Utilizar Todas as Funcionalidades

- **Painel Web:**
  - **Visão Geral:** Exibe status do bot, servidor, canal de voz conectado (com seletor para entrar/sair), capa, barra de progresso ao vivo, controles de transporte, modo aleatório, repetição e controle gradual de volume (`-10%`, `-5%`, slider, `+5%`).
  - **Adicionar Músicas:** Cole links ou pesquise; visualize avisos de compatibilidade/DRM; defina **Início** e **Término** nos formatos `01:30`, `01:30.500` ou `00:01:30`; ou envie seus próprios arquivos de áudio.
  - **Fila de Reprodução:** Arraste faixas para reordenar, pule direto para qualquer item, edite intervalos na hora ou salve a fila inteira como playlist.
  - **Biblioteca Musical:** Pesquise e filtre por fonte e por tipo (`Arquivo armazenado` vs `Referência externa`), edite intervalos padrão ou envie direto à fila/playlists.
  - **Playlists:** Crie, renomeie, reorganize faixas, defina trechos específicos por faixa dentro da playlist e toque em ordem ou aleatoriamente.
- **Comandos Slash no Discord:**
  `/join`, `/leave`, `/play`, `/pause`, `/resume`, `/skip`, `/previous`, `/stop`, `/queue`, `/nowplaying`, `/volume`, `/shuffle`, `/repeat`.

---

## 7. Testes Automatizados

```bash
npm test
npm run typecheck
npm run build
```
