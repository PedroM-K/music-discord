@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ============================================================================
echo   Sonora Bot - Modo Hibrido (Bot + YouTube no seu PC -> Site no Render)
echo ============================================================================
echo.

if not exist ".env" (
  echo [ERRO] Arquivo .env nao encontrado na pasta do projeto.
  echo Copie .env.example para .env e preencha DISCORD_BOT_TOKEN e DISCORD_CLIENT_ID.
  pause
  exit /b 1
)

if not exist ".env.remote" (
  copy /Y ".env.remote.example" ".env.remote" >nul
  echo [INFO] Arquivo .env.remote criado agora!
  echo.
  echo 1. Abra seu painel do Render -> servico sonora-music-a8rg -> Environment.
  echo 2. Copie o valor de BOT_INTERNAL_SECRET.
  echo 3. Cole no arquivo .env.remote que vou abrir e salve.
  echo.
  start "" notepad ".env.remote"
  pause
)

findstr /C:"cole_aqui_" ".env.remote" >nul
if %errorlevel%==0 (
  echo [AVISO] Voce ainda precisa colar o BOT_INTERNAL_SECRET real do Render dentro de .env.remote!
  start "" notepad ".env.remote"
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [Setup] Instalando dependencias...
  call npm install
  if errorlevel 1 exit /b 1
)

if not exist "packages\shared\dist\index.js" (
  echo [Build] Compilando @music-discord/shared...
  call npm run build --workspace=@music-discord/shared
  if errorlevel 1 exit /b 1
)

if not exist "apps\bot\dist\index.js" (
  echo [Build] Compilando @music-discord/bot...
  call npm run build --workspace=@music-discord/bot
  if errorlevel 1 exit /b 1
)

set "BOT_ENV_FILE=.env.remote"
echo.
echo [Bot] Conectando ao Discord e ao site online (pressione Ctrl+C para desligar)...
echo.
call npm run start:bot
pause
