import { useCallback, useEffect, useState } from 'react';
import {
  AudioLines,
  Library,
  ListMusic,
  ListOrdered,
  LogOut,
  Pause,
  Play,
  PlusCircle,
  Radio,
  Settings,
  SkipForward,
  Sliders,
  Volume2,
} from 'lucide-react';
import { formatTimestamp, type UserSession } from '@music-discord/shared';
import { AddMusicView } from './components/AddMusicView';
import { LibraryView } from './components/LibraryView';
import { PlayerOverview } from './components/PlayerOverview';
import { PlaylistsView } from './components/PlaylistsView';
import { QueueView } from './components/QueueView';
import { SettingsView } from './components/SettingsView';
import { api } from './lib/api';
import { useGuildSocket } from './lib/useGuildSocket';

type Tab = 'overview' | 'add' | 'queue' | 'library' | 'playlists' | 'settings';

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [oauthConfigured, setOauthConfigured] = useState(true);
  const [user, setUser] = useState<UserSession | null>(null);
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [selectedVoiceChannelId, setSelectedVoiceChannelId] = useState('');
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    api
      .getMe()
      .then((res) => {
        setOauthConfigured(res.oauthConfigured);
        if (res.authenticated && res.user) {
          setUser(res.user);
          const preferred =
            res.user.guilds.find((g) => g.botPresent)?.id ?? res.user.guilds[0]?.id ?? null;
          setSelectedGuildId(preferred);
        }
      })
      .catch(() => {})
      .finally(() => setAuthChecked(true));
  }, []);

  const { state, setState, wsConnected, displayPositionMs } = useGuildSocket(selectedGuildId);

  useEffect(() => {
    if (state?.availableVoiceChannels.length && !selectedVoiceChannelId) {
      setSelectedVoiceChannelId(
        state.connectedVoiceChannelId || state.availableVoiceChannels[0].id
      );
    }
  }, [state, selectedVoiceChannelId]);

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0c0d10] text-sm text-zinc-400">
        Verificando sessão...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0c0d10] p-4">
        <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-[#13151a] p-7 space-y-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-zinc-700 bg-[#0c0d10] text-blue-400">
              <AudioLines className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-zinc-100">Sonora Console</h1>
              <p className="text-xs text-zinc-400">Administração de áudio e filas Discord</p>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-zinc-300">
            Autentique-se com sua conta Discord para gerenciar servidores onde você possui
            permissão administrativa, controlar o player em tempo real e configurar trechos de
            reprodução.
          </p>

          {!oauthConfigured && (
            <div className="rounded border border-amber-900/60 bg-amber-950/30 p-3 text-xs text-amber-200">
              OAuth2 do Discord ainda não está configurado no servidor. Preencha{' '}
              <span className="font-mono">DISCORD_CLIENT_ID</span>,{' '}
              <span className="font-mono">DISCORD_CLIENT_SECRET</span> e{' '}
              <span className="font-mono">DISCORD_REDIRECT_URI</span> no <span className="font-mono">.env</span>.
            </div>
          )}

          <a
            href={api.getLoginUrl()}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
          >
            Entrar com Discord
          </a>
        </div>
      </div>
    );
  }

  if (user.guilds.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0c0d10] p-4">
        <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-[#13151a] p-6 space-y-4">
          <h2 className="text-base font-semibold text-zinc-100">
            Nenhum servidor autorizado encontrado
          </h2>
          <p className="text-xs leading-relaxed text-zinc-400">
            Sua conta Discord precisa ter permissão de <strong className="text-zinc-200">Administrador</strong>,{' '}
            <strong className="text-zinc-200">Gerenciar Servidor</strong> ou{' '}
            <strong className="text-zinc-200">Gerenciar Canais</strong> em pelo menos um servidor.
          </p>
          <button
            type="button"
            onClick={() => api.logout().then(() => setUser(null))}
            className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            Encerrar sessão
          </button>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: Tab; label: string; icon: typeof Radio }> = [
    { id: 'overview', label: 'Visão Geral', icon: Radio },
    { id: 'add', label: 'Adicionar Músicas', icon: PlusCircle },
    { id: 'queue', label: 'Fila de Reprodução', icon: ListOrdered },
    { id: 'library', label: 'Biblioteca Musical', icon: Library },
    { id: 'playlists', label: 'Playlists', icon: ListMusic },
    { id: 'settings', label: 'Configurações', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#0c0d10] text-zinc-100 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-zinc-800 bg-[#13151a] flex flex-col">
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <AudioLines className="h-5 w-5 text-blue-400" />
            <span className="text-sm font-semibold tracking-tight">Sonora Console</span>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
              wsConnected ? 'text-emerald-400' : 'text-zinc-500'
            }`}
            title="Sincronização em tempo real"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                wsConnected ? 'bg-emerald-400' : 'bg-zinc-600'
              }`}
            />
            {wsConnected ? 'Live' : 'Sync'}
          </span>
        </div>

        {/* Guild Switcher */}
        <div className="p-4 border-b border-zinc-800 space-y-2.5">
          <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Servidor Discord
          </label>
          <select
            value={selectedGuildId ?? ''}
            onChange={(e) => {
              setSelectedGuildId(e.target.value);
              setSelectedVoiceChannelId('');
            }}
            className="w-full rounded border border-zinc-700 bg-[#0c0d10] px-2.5 py-2 text-xs font-medium text-zinc-100 focus:border-blue-500 focus:outline-none"
          >
            {user.guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} {g.botPresent ? '' : '(Bot ausente)'}
              </option>
            ))}
          </select>

          {state && state.botOnline && (
            <div className="space-y-2 pt-1">
              <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Canal de Voz
              </label>
              <div className="flex gap-1.5">
                <select
                  value={selectedVoiceChannelId}
                  onChange={(e) => setSelectedVoiceChannelId(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-zinc-700 bg-[#0c0d10] px-2 py-1.5 text-xs text-zinc-200"
                >
                  {state.availableVoiceChannels.length === 0 ? (
                    <option value="">Sem canais</option>
                  ) : (
                    state.availableVoiceChannels.map((vc) => (
                      <option key={vc.id} value={vc.id}>
                        {vc.name} ({vc.memberCount})
                      </option>
                    ))
                  )}
                </select>
                {state.connectedVoiceChannelId ? (
                  <button
                    type="button"
                    onClick={() =>
                      selectedGuildId &&
                      api
                        .leaveVoice(selectedGuildId)
                        .then((r) => setState(r.state))
                        .catch((err) => notify(err.message, true))
                    }
                    className="rounded border border-zinc-700 bg-[#0c0d10] px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                  >
                    Sair
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!selectedVoiceChannelId}
                    onClick={() =>
                      selectedGuildId &&
                      api
                        .joinVoice(selectedGuildId, selectedVoiceChannelId)
                        .then((r) => setState(r.state))
                        .catch((err) => notify(err.message, true))
                    }
                    className="rounded bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
                  >
                    Entrar
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-2.5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="p-3.5 border-t border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.username}
                className="h-7 w-7 rounded-full border border-zinc-700"
              />
            ) : (
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-zinc-800 text-xs font-medium">
                {user.username.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-zinc-200">
                {user.globalName || user.username}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => api.logout().then(() => setUser(null))}
            title="Sair"
            className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 pb-20">
        <main className="flex-1 mx-auto w-full max-w-6xl p-4 sm:p-6">
          {!selectedGuildId || !state ? (
            <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-10 text-center text-sm text-zinc-500">
              Carregando estado do servidor...
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <PlayerOverview
                  guildId={selectedGuildId}
                  state={state}
                  displayPositionMs={displayPositionMs}
                  onStateChange={setState}
                  onNotify={notify}
                  onNavigateQueue={() => setTab('queue')}
                />
              )}
              {tab === 'add' && (
                <AddMusicView
                  guildId={selectedGuildId}
                  onStateChange={setState}
                  onNotify={notify}
                />
              )}
              {tab === 'queue' && (
                <QueueView
                  guildId={selectedGuildId}
                  state={state}
                  onStateChange={setState}
                  onNotify={notify}
                />
              )}
              {tab === 'library' && (
                <LibraryView
                  guildId={selectedGuildId}
                  onStateChange={setState}
                  onNotify={notify}
                />
              )}
              {tab === 'playlists' && (
                <PlaylistsView
                  guildId={selectedGuildId}
                  onStateChange={setState}
                  onNotify={notify}
                />
              )}
              {tab === 'settings' && (
                <SettingsView
                  guildId={selectedGuildId}
                  onStateChange={setState}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>

        {/* Persistent Mini-Player Bar */}
        {selectedGuildId && state && (
          <footer className="fixed bottom-0 left-0 right-0 md:left-64 border-t border-zinc-800 bg-[#13151a]/95 px-4 py-2.5 backdrop-blur-xs">
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-zinc-100">
                  {state.currentTrack ? state.currentTrack.title : 'Nenhuma faixa em reprodução'}
                </div>
                <div className="truncate font-mono text-[11px] text-zinc-400">
                  {state.currentTrack
                    ? `${state.currentTrack.artist} • ${formatTimestamp(displayPositionMs)}`
                    : `Volume ${state.volume}%`}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {state.status === 'playing' ? (
                  <button
                    type="button"
                    onClick={() => api.pause(selectedGuildId).then((r) => setState(r.state))}
                    className="rounded border border-zinc-700 bg-[#0c0d10] p-1.5 text-zinc-100 hover:bg-zinc-800"
                    title="Pausar"
                  >
                    <Pause className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={state.queue.length === 0}
                    onClick={() =>
                      (state.status === 'paused'
                        ? api.resume(selectedGuildId)
                        : api.play(selectedGuildId)
                      ).then((r) => setState(r.state))
                    }
                    className="rounded bg-blue-600 p-1.5 text-white hover:bg-blue-500 disabled:opacity-40"
                    title="Reproduzir"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={state.queue.length === 0}
                  onClick={() => api.skip(selectedGuildId).then((r) => setState(r.state))}
                  className="rounded border border-zinc-700 bg-[#0c0d10] p-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  title="Próxima"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>

                <div className="hidden sm:flex items-center gap-1.5 pl-2 font-mono text-xs text-zinc-400">
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>{state.volume}%</span>
                </div>

                <button
                  type="button"
                  onClick={() => setTab('overview')}
                  className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:text-zinc-100"
                  title="Abrir player completo"
                >
                  <Sliders className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </footer>
        )}
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed right-4 top-4 z-50 max-w-sm rounded-md border px-4 py-2.5 text-xs font-medium shadow-xl ${
            toast.isError
              ? 'border-red-900 bg-red-950/90 text-red-200'
              : 'border-zinc-700 bg-[#1a1d24] text-zinc-100'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
export default App;
