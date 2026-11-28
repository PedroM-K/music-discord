# Hospedagem 24h no Fly.io (Container Único API + Web + Bot)

Esta configuração empacota **Painel Web + API + Bot Discord + FFmpeg + yt-dlp** dentro de **1 único container** (`Dockerfile.fly`), mantendo uma máquina `shared-cpu-1x` (`512 MB RAM`) ligada **24/7** dentro da franquia gratuita de **US\$ 5/mês** do Fly.io (para contas pessoais com cartão cadastrado para verificação).

## Como funciona

- `Dockerfile.fly`: compila `shared`, `web`, `api` e `bot`, instala `ffmpeg`, `python3` e `yt-dlp`, e inicia tudo via `deploy/fly-entrypoint.sh`.
- `fly.toml`:
  - `primary_region = "gru"` (São Paulo — baixa latência para voz no Discord no Brasil)
  - `auto_stop_machines = "off"` e `min_machines_running = 1` (nunca hiberna)
  - `memory = "512mb"`, `size = "shared-cpu-1x"` (IPv4 compartilhado e IPv6 gratuitos)

## Comandos Principais

```powershell
# 1. Autenticar sua conta Fly.io
& "$env:USERPROFILE\.fly\bin\flyctl.exe" auth login

# 2. Criar o app (escolha um nome único; esse nome vira https://<nome>.fly.dev)
& "$env:USERPROFILE\.fly\bin\flyctl.exe" apps create seu-nome-unico

# 3. Configurar secrets (APP_URL, DISCORD_*, SUPABASE_*, SESSION_SECRET, BOT_INTERNAL_SECRET)
& "$env:USERPROFILE\.fly\bin\flyctl.exe" secrets set APP_URL="https://seu-nome-unico.fly.dev" ...

# 4. Deploy em máquina única (evita criar 2 máquinas HA e passar dos US$ 5 grátis)
& "$env:USERPROFILE\.fly\bin\flyctl.exe" deploy --ha=false
```
