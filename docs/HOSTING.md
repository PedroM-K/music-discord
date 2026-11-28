# Guia de Hospedagem Contínua (Bot Sempre Online)

Um bot de música para Discord exige **processos persistentes 24/7**, conexão WebSocket contínua com o Discord Gateway e pacotes **UDP** abertos para transmissão de áudio em canais de voz (`@discordjs/voice` + DAVE E2EE).

Por isso, plataformas puramente serverless (Vercel Functions, Cloudflare Workers, Netlify Functions, Supabase Edge Functions) **não podem hospedar o processo do bot nem manter a sessão de voz ativa**. O **Supabase** atua como banco PostgreSQL e armazenamento privado de arquivos (`Storage`), enquanto a **API** e o **Bot** rodam continuamente em infraestrutura dedicada.

## Comparativo de Opções de Hospedagem

| Plataforma | Suporte a Voz Discord (UDP) | Hiberna por inatividade? | Custo Estimado | Prós e Limitações |
|---|---|---|---|---|
| **VPS (Hetzner, DigitalOcean, Oracle Cloud, Vultr)** | Sim (total) | Não (processo contínuo via Docker/systemd) | ~US\$ 4 a US\$ 6/mês (ou Oracle Always Free ARM) | **Melhor custo-benefício e estabilidade.** IP fixo, FFmpeg nativo, zero limite de execução. Exige manutenção básica de Linux/Docker. |
| **Railway** | Sim | Não (enquanto houver créditos) | Hobby: US\$ 5/mês + uso | Deploy direto via `Dockerfile.api` e `Dockerfile.bot`. Rede interna privada (`ws://api.railway.internal:4000/ws/bot`). |
| **Render** | Sim (em planos pagos) | **Plano Free hiberna em 15 min.** Planos pagos (Starter+) não hibernam | A partir de US\$ 7/mês por serviço (`Starter`) | Use `render.yaml` com plano `starter` ou superior (`web` para API + `worker` para Bot). Nunca use plano Free para o bot. |
| **Fly.io** | Sim | Configurável (`min_machines_running = 1`, `auto_stop_machines = false`) | ~US\$ 3 a US\$ 6/mês | Baixa latência, ótimo suporte a Docker; exige desativar `auto_stop_machines`. |

## Arquitetura Recomendada em Produção

1. **Banco de Dados e Storage:** Supabase (PostgreSQL + Storage privado `audio-tracks`).
2. **Painel Web (`apps/web`):**
   - Servido diretamente pelo container da API (`Dockerfile.api` já compila e serve `apps/web/dist`) atrás do **Caddy** (`Caddyfile` + `docker-compose.yml`) para ter HTTPS automático no mesmo domínio, **ou** publicado separadamente na Vercel/Cloudflare Pages apontando `VITE_API_URL` e `VITE_WS_URL` para a URL HTTPS/WSS da API.
3. **API (`apps/api`) + Bot (`apps/bot`):**
   - **Fly.io (mais rápido para CPF, container único 24h):** siga [docs/FLY_IO.md](./FLY_IO.md) usando `Dockerfile.fly` + `fly.toml` + `fly deploy --ha=false`.
   - **Oracle Cloud Always Free (permanente em VPS, passo a passo completo):** siga o guia [docs/ORACLE_CLOUD.md](./ORACLE_CLOUD.md).
   - **Outras VPS:** execute `docker compose up -d --build` (reinício automático com `restart: unless-stopped` e proxy HTTPS automático via `APP_DOMAIN`).
   - **Railway:** crie 2 serviços a partir do mesmo repositório (`Dockerfile.api` e `Dockerfile.bot`), ligando `BOT_API_WS_URL` ao domínio interno da API.
   - **Render:** importe o `render.yaml` usando plano `starter` ou superior para ambos os serviços.
