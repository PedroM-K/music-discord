# Guia de Hospedagem Contínua (Bot Sempre Online)

Um bot de música para Discord exige **processos persistentes 24/7**, conexão WebSocket contínua com o Discord Gateway e pacotes **UDP** abertos para transmissão de áudio em canais de voz (`@discordjs/voice` + DAVE E2EE).

Por isso, plataformas puramente serverless (Vercel Functions, Cloudflare Workers, Netlify Functions, Supabase Edge Functions) **não podem hospedar o processo do bot nem manter a sessão de voz ativa**. O **Supabase** atua como banco PostgreSQL e armazenamento privado de arquivos (`Storage`), enquanto a **API** e o **Bot** rodam continuamente em infraestrutura dedicada.

## Comparativo de Opções de Hospedagem

| Plataforma | Suporte a Voz Discord (UDP) | Hiberna por inatividade? | Custo Estimado | Prós e Limitações |
|---|---|---|---|---|
| **VPS (Hetzner, DigitalOcean, Oracle Cloud, Vultr)** | Sim (total) | Não (processo contínuo via Docker/systemd) | ~US\$ 4 a US\$ 6/mês (ou Oracle Always Free ARM) | **Melhor custo-benefício e estabilidade.** IP fixo, FFmpeg nativo, zero limite de execução. Exige manutenção básica de Linux/Docker. |
| **Railway** | Sim | Não (enquanto houver créditos) | Hobby: US\$ 5/mês + uso | Deploy direto via `Dockerfile.api` e `Dockerfile.bot`. Rede interna privada (`ws://api.railway.internal:4000/ws/bot`). |
| **Modo Híbrido (Site no Render Free + Bot no seu PC)** | Sim (100% no IP residencial) | Site dorme após 15m sem bot; **com o bot ligado no PC, nunca dorme** | **Grátis sem cartão** | **Melhor equilíbrio para YouTube sem cookies:** `DISABLE_CLOUD_BOT=true` no Render e `iniciar-bot-remoto.bat` no seu PC. |
| **Render Free (sem cartão)** | Sim (com ressalvas de CPU) | **Sim, hiberna após 15 min sem acesso HTTP** | Grátis (750h/mês) | Usa `render.yaml` (`Dockerfile.all`, container único Web + API + Bot). Sem `YTDLP_COOKIES_B64`, YouTube bloqueia IP do Render. |
| **Render (Starter+ pago)** | Sim | Não | A partir de US\$ 7/mês | Mesmo `render.yaml` alterando `plan` para `starter` quando quiser 24/7 sem hibernação. |
| **Fly.io** | Sim | Configurável (`min_machines_running = 1`) | ~US\$ 3 a US\$ 6/mês | Exige cartão na conta para rodar mais de 5 min (franquia grátis de US\$ 5/mês após vincular cartão). |

## Arquitetura Recomendada em Produção

1. **Banco de Dados e Storage:** Supabase (PostgreSQL + Storage privado `audio-tracks`).
2. **Painel Web (`apps/web`):**
   - Servido diretamente pelo container da API (`Dockerfile.all` / `Dockerfile.api` já compilam e servem `apps/web/dist`) **ou** publicado separadamente na Vercel/Cloudflare Pages apontando `VITE_API_URL` e `VITE_WS_URL` para a URL HTTPS/WSS da API.
3. **API (`apps/api`) + Bot (`apps/bot`):**
   - **Render Free (sem cartão):** importe o `render.yaml` pelo botão/link de Blueprint; `RENDER_EXTERNAL_URL` configura `APP_URL` e `DISCORD_REDIRECT_URI` automaticamente.
   - **Oracle Cloud Always Free (permanente em VPS):** siga o guia [docs/ORACLE_CLOUD.md](./ORACLE_CLOUD.md).
   - **Outras VPS:** execute `docker compose up -d --build` (reinício automático com `restart: unless-stopped` e proxy HTTPS automático via `APP_DOMAIN`).
   - **Railway:** crie 2 serviços a partir do mesmo repositório (`Dockerfile.api` e `Dockerfile.bot`), ligando `BOT_API_WS_URL` ao domínio interno da API.
