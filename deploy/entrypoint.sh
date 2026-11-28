#!/bin/sh
set -eu

PORT="${PORT:-10000}"
BOT_HEALTH_PORT="${BOT_HEALTH_PORT:-4001}"
API_PID=""
BOT_PID=""

if [ "${DISABLE_CLOUD_BOT:-false}" = "true" ]; then
  echo "[Container] Modo hibrido ativo (DISABLE_CLOUD_BOT=true): rodando apenas API + Painel Web na nuvem."
  cd /app/apps/api
  exec node --max-old-space-size=256 dist/index.js
fi

cleanup() {
  if [ -n "$BOT_PID" ] && kill -0 "$BOT_PID" 2>/dev/null; then
    kill -TERM "$BOT_PID" 2>/dev/null || true
  fi
  if [ -n "$API_PID" ] && kill -0 "$API_PID" 2>/dev/null; then
    kill -TERM "$API_PID" 2>/dev/null || true
  fi
  wait || true
}

trap cleanup INT TERM

echo "[Container] Iniciando servidor API + Painel Web na porta ${PORT}..."
(
  cd /app/apps/api
  PORT="$PORT" exec node --max-old-space-size=160 dist/index.js
) &
API_PID=$!

# Aguarda API responder /health antes de conectar o Bot via WebSocket localhost
READY=0
i=0
while [ "$i" -lt 30 ]; do
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "[Container] Processo da API encerrou durante a inicializacao."
    exit 1
  fi
  if node -e "fetch('http://127.0.0.1:${PORT}/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" 2>/dev/null; then
    READY=1
    break
  fi
  i=$((i + 1))
  sleep 1
done

if [ "$READY" -ne 1 ]; then
  echo "[Container] Timeout aguardando API responder /health."
  cleanup
  exit 1
fi

echo "[Container] Iniciando Bot Discord conectado em ws://127.0.0.1:${PORT}/ws/bot..."
(
  cd /app/apps/bot
  BOT_API_WS_URL="ws://127.0.0.1:${PORT}/ws/bot" \
  BOT_API_HTTP_URL="http://127.0.0.1:${PORT}" \
  BOT_HEALTH_PORT="$BOT_HEALTH_PORT" \
  exec node --max-old-space-size=160 dist/index.js
) &
BOT_PID=$!

# Monitora ambos os processos; se algum encerrar, finaliza o container para reinicio limpo
while true; do
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "[Container] API encerrou inesperadamente."
    cleanup
    exit 1
  fi
  if ! kill -0 "$BOT_PID" 2>/dev/null; then
    echo "[Container] Bot encerrou inesperadamente."
    cleanup
    exit 1
  fi
  sleep 2
done
