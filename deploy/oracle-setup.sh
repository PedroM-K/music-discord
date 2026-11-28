#!/usr/bin/env bash
set -euo pipefail

echo "==> [1/4] Atualizando pacotes bÃ¡sicos..."
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl gnupg git ufw

# Se a VM tiver pouca RAM (ex: Oracle AMD E2.1.Micro com 1 GB), cria 2 GB de swap para o build do Docker nÃ£o travar
TOTAL_RAM_MB=$(free -m | awk '/^Mem:/{print $2}')
if [ "${TOTAL_RAM_MB}" -lt 2048 ] && [ ! -f /swapfile ]; then
  echo "==> [Swap] VM com ${TOTAL_RAM_MB} MB de RAM detectada; criando /swapfile de 2 GB..."
  sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> [2/4] Instalando Docker Engine + Docker Compose v2..."
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

echo "==> [3/4] Liberando portas 22, 80 e 443 no firewall da VM..."
if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow 22/tcp
  sudo ufw allow 80/tcp
  sudo ufw allow 443/tcp
  sudo ufw allow 443/udp
elif sudo iptables -L INPUT -n | grep -q "REJECT\|DROP"; then
  # Ubuntu da Oracle Cloud vem com regra REJECT bloqueando portas 80/443 no iptables antes mesmo do UFW
  REJECT_LINE=$(sudo iptables -L INPUT --line-numbers -n | awk '/REJECT|DROP/{print $1; exit}')
  INSERT_AT="${REJECT_LINE:-1}"
  sudo iptables -I INPUT "${INSERT_AT}" -m state --state NEW -p tcp --dport 80 -j ACCEPT
  sudo iptables -I INPUT "${INSERT_AT}" -m state --state NEW -p tcp --dport 443 -j ACCEPT
  sudo iptables -I INPUT "${INSERT_AT}" -m state --state NEW -p udp --dport 443 -j ACCEPT
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent >/dev/null 2>&1 || true
  if command -v netfilter-persistent >/dev/null 2>&1; then
    sudo netfilter-persistent save || true
  fi
fi

echo "==> [4/4] Pronto!"
echo "IMPORTANTE: Se acabou de instalar o Docker, execute 'newgrp docker' (ou reconecte o SSH) antes do docker compose."
echo "PrÃ³ximos passos:"
echo "  1. cp .env.example .env && nano .env   (preencha APP_DOMAIN, APP_URL, DISCORD_REDIRECT_URI, tokens e Supabase)"
echo "  2. docker compose up -d --build"
