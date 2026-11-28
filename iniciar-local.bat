@echo off
setlocal
cd /d "%~dp0"

echo ============================================================================
echo   Sonora - Modo 100%% Local (Site + API + Bot no seu proprio PC)
echo ============================================================================
echo.

if not exist ".env" (
  copy /Y ".env.example" ".env" >nul
  echo [INFO] Arquivo .env criado a partir de .env.example.
  echo Preencha DISCORD_BOT_TOKEN, DISCORD_CLIENT_ID e DISCORD_CLIENT_SECRET.
  echo Para rodar sem Supabase, troque STORAGE_DRIVER=supabase por STORAGE_DRIVER=sqlite.
  start "" notepad ".env"
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [Setup] Instalando dependencias...
  call npm install
  if errorlevel 1 exit /b 1
)

if not exist "packages\shared\dist\index.js" (
  call npm run build --workspace=@music-discord/shared
  if errorlevel 1 exit /b 1
)
if not exist "apps\api\dist\index.js" (
  call npm run build --workspace=@music-discord/api
  if errorlevel 1 exit /b 1
)
if not exist "apps\bot\dist\index.js" (
  call npm run build --workspace=@music-discord/bot
  if errorlevel 1 exit /b 1
)

echo [1/3] Iniciando API local (porta 4000)...
start "Sonora API" cmd /k "cd /d "%~dp0" && npm run start:api"

echo [2/3] Iniciando Bot Discord local (porta 4001)...
start "Sonora Bot" cmd /k "cd /d "%~dp0" && npm run start:bot"

echo [3/3] Iniciando Painel Web local (porta 5173)...
start "Sonora Web" cmd /k "cd /d "%~dp0" && npm run dev:web"

timeout /t 4 >nul
start "" "http://localhost:5173"
echo Tudo iniciado! Para encerrar depois, feche as 3 janelas abertas.
