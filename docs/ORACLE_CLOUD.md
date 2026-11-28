# Hospedagem 24h Grátis para Sempre — Oracle Cloud Always Free

Este guia coloca **Site Web + API + Bot do Discord + HTTPS automático** rodando **24/7 gratuitamente** em uma VPS **Oracle Cloud Always Free**, usando o mesmo banco e storage já configurados no **Supabase** (`BotdcCarlos`).

---

## Parte 1 — Criar a VPS Gratuita na Oracle Cloud (~10 min)

1. Crie sua conta em [cloud.oracle.com](https://www.oracle.com/cloud/free/).
   - A Oracle pede cartão de crédito apenas para verificação anti-fraude (não cobra dentro do selo **Always Free**).
   - **Escolha da Home Region:** `Brazil East (São Paulo)` ou `Brazil Southeast (Vinhedo)` dá menor latência para voz no Brasil; se preferir mais estoque de máquinas gratuitas, `US East (Ashburn)` costuma ter menos falta de capacidade.

2. No menu **Compute → Instances → Create Instance**:
   - **Name:** `sonora-bot`
   - **Image:** `Canonical Ubuntu 22.04` ou `24.04`
   - **Shape (escolha uma Always Free):**
     - **Melhor opção (ARM):** `VM.Standard.A1.Flex` (`Ampere`) → **1 ou 2 OCPU** e **6 a 12 GB RAM** (mantenha dentro de 4 OCPUs + 24 GB totais da conta Always Free; pedir menos que o máximo reduz erro de *"Out of host capacity"*).
     - **Alternativa caso ARM esteja sem estoque na sua região:** `VM.Standard.E2.1.Micro` (`AMD`, 1 GB RAM) — o script `deploy/oracle-setup.sh` cria **2 GB de swap** automaticamente para o build do Docker rodar sem travar.
   - **Networking:** marque **Assign a public IPv4 address**.
   - **Add SSH keys:** clique em **Save private key** (guarde o arquivo `.key`) e crie a instância.

3. **Abrir portas HTTP/HTTPS na VCN da Oracle:**
   - Abra a página da instância criada → clique na **Subnet** (em *Primary VNIC*) → clique na **Default Security List** → **Add Ingress Rules**:
     - Regra 1: Source CIDR `0.0.0.0/0` | IP Protocol `TCP` | Destination Port Range `80`
     - Regra 2: Source CIDR `0.0.0.0/0` | IP Protocol `TCP` | Destination Port Range `443`
   *(O bot não precisa abrir portas UDP de entrada: o áudio de voz no Discord usa saída UDP normal).*

---

## Parte 2 — Criar Subdomínio HTTPS Gratuito no DuckDNS (~2 min)

Discord OAuth2 e cookies seguros funcionam muito melhor com **HTTPS real**. O **DuckDNS** dá um subdomínio grátis para sempre:

1. Acesse [duckdns.org](https://www.duckdns.org) e entre com Google/GitHub.
2. Crie um subdomínio (ex.: `sonora-carlos` → vira `sonora-carlos.duckdns.org`).
3. Em **current ip**, cole o **Public IPv4 Address** da sua VM Oracle e clique em **update ip**.

---

## Parte 3 — Instalar Docker e Subir o Projeto na VM (~5 min)

Conecte-se na VM via SSH (no PowerShell do Windows, ajuste o caminho da chave salva):

```powershell
ssh -i "C:\caminho\para\ssh-key.key" ubuntu@IP_PUBLICO_DA_VM
```

Dentro da VM Ubuntu, rode:

```bash
git clone https://github.com/PedroM-K/music-discord.git
cd music-discord
bash deploy/oracle-setup.sh
```

> Se o Docker acabou de ser instalado, recarregue o grupo de permissões com:
> ```bash
> newgrp docker
> ```

Agora gere segredos fortes e crie o arquivo `.env` de produção na VM:

```bash
cp .env.example .env
openssl rand -hex 32
openssl rand -hex 32
nano .env
```

Preencha no `.env` da VM:

```env
NODE_ENV=production

PORT=4000
APP_DOMAIN=seu-subdominio.duckdns.org
API_URL=https://seu-subdominio.duckdns.org
APP_URL=https://seu-subdominio.duckdns.org
SESSION_SECRET=<cole_primeiro_openssl_rand>
BOT_INTERNAL_SECRET=<cole_segundo_openssl_rand>

DISCORD_BOT_TOKEN=<seu_token_do_bot>
DISCORD_CLIENT_ID=<seu_client_id>
DISCORD_CLIENT_SECRET=<seu_client_secret>
DISCORD_REDIRECT_URI=https://seu-subdominio.duckdns.org/api/auth/discord/callback
DISCORD_DEV_GUILD_ID=

STORAGE_DRIVER=supabase
SUPABASE_URL=https://qieiawnmumtvqdfsxsws.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<sua_service_role_key>
SUPABASE_STORAGE_BUCKET=audio-tracks
```

Salve no `nano` (`Ctrl+O`, `Enter`, `Ctrl+X`) e suba tudo em 2º plano:

```bash
docker compose up -d --build
```

Verifique se os 3 containers (`music-discord-api`, `music-discord-bot`, `music-discord-caddy`) ficaram **Up / healthy**:

```bash
docker compose ps
docker compose logs -f --tail=50
```

*(Saia dos logs com `Ctrl+C` — os containers continuam rodando 24h com `restart: unless-stopped`.)*

---

## Parte 4 — Atualizar Redirect URI no Discord Developer Portal (~1 min)

1. Acesse [discord.com/developers/applications](https://discord.com/developers/applications) → seu app → **OAuth2**.
2. Em **Redirects**, adicione:
   `https://seu-subdominio.duckdns.org/api/auth/discord/callback`
3. Salve em **Save Changes**.

Pronto! Acesse **`https://seu-subdominio.duckdns.org`**, faça login com sua conta Discord e clique em **"Adicionar em outro servidor"** no menu lateral sempre que outro dono de servidor quiser usar o bot.

---

## Dicas Importantes de Produção (YouTube + 24/7)

### Se o YouTube bloquear o IP da Oracle Cloud ("Sign in to confirm you're not a bot")
IPs de datacenters às vezes recebem desafio anti-bot do YouTube. O projeto já envia `--js-runtimes node` automaticamente e aceita cookies opcionais:
1. Exporte seus cookies em formato Netscape (`cookies.txt`) de uma aba anônima logada e converta para Base64:
   ```bash
   base64 -w0 cookies.txt
   ```
2. Cole no `.env` da VM em `YTDLP_COOKIES_B64=...` e reinicie apenas a API:
   ```bash
   docker compose up -d api
   ```

### Atualizar o site/bot quando houver novidades no GitHub
```bash
cd ~/music-discord
git pull
docker compose up -d --build
```
