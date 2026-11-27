import { useEffect, useState } from 'react';
import { Save, Terminal } from 'lucide-react';
import type { GuildRuntimeState, GuildSettings } from '@music-discord/shared';
import { api } from '../lib/api';

interface SettingsViewProps {
  guildId: string;
  onStateChange: (state: GuildRuntimeState) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const SLASH_COMMANDS = [
  { cmd: '/join', desc: 'Conecta o bot ao seu canal de voz atual' },
  { cmd: '/leave', desc: 'Desconecta o bot do canal de voz' },
  { cmd: '/play <musica> [inicio] [fim]', desc: 'Busca/resolve música e reproduz trecho opcional' },
  { cmd: '/pause / /resume', desc: 'Pausa ou retoma a reprodução atual' },
  { cmd: '/skip / /previous', desc: 'Avança para próxima faixa ou retorna à anterior' },
  { cmd: '/stop', desc: 'Para a reprodução e limpa a fila' },
  { cmd: '/volume [porcentagem] [ajuste]', desc: 'Ajusta gradualmente o volume (ex: 50 ou -10)' },
  { cmd: '/seek <tempo>', desc: 'Avança ou volta para um tempo exato (ex: 01:15)' },
  { cmd: '/filter <efeito>', desc: 'Aplica filtro em tempo real (bassboost, nightcore, 8d, etc.)' },
  { cmd: '/247', desc: 'Ativa ou desativa o modo 24/7 no canal de voz' },
  { cmd: '/lyrics [musica]', desc: 'Exibe a letra da música atual ou pesquisada' },
  { cmd: '/queue / /nowplaying', desc: 'Exibe fila atual ou faixa em reprodução' },
  { cmd: '/shuffle / /repeat <modo>', desc: 'Alterna aleatório ou define loop' },
];

export function SettingsView({ guildId, onStateChange, onNotify }: SettingsViewProps) {
  const [settings, setSettings] = useState<GuildSettings | null>(null);
  const [volume, setVolume] = useState(80);
  const [inactivityMinutes, setInactivityMinutes] = useState(5);
  const [recoverQueue, setRecoverQueue] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .getSettings(guildId)
      .then((res) => {
        setSettings(res.settings);
        setVolume(res.settings.volume);
        setInactivityMinutes(Math.round(res.settings.inactivityTimeoutMs / 60000));
        setRecoverQueue(res.settings.recoverQueueOnRestart);
      })
      .catch(() => {});
  }, [guildId]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateSettings(guildId, {
        volume,
        inactivityTimeoutMs: Math.max(1, inactivityMinutes) * 60000,
        recoverQueueOnRestart: recoverQueue,
      });
      onStateChange(res.state);
      onNotify('Configurações do servidor salvas e sincronizadas.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar configurações.', true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form
        onSubmit={handleSave}
        className="rounded-lg border border-zinc-800 bg-[#13151a] p-5 space-y-5"
      >
        <div>
          <h3 className="text-base font-semibold text-zinc-100">Preferências do Servidor</h3>
          <p className="text-xs text-zinc-400">
            Todas as configurações são persistidas no banco de dados por servidor Discord.
          </p>
        </div>

        {!settings ? (
          <div className="text-xs text-zinc-500">Carregando...</div>
        ) : (
          <>
            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Volume persistido ({volume}%)
              </label>
              <input
                type="range"
                min={0}
                max={150}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="mt-2 w-full accent-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Desconexão automática por inatividade (minutos)
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={inactivityMinutes}
                onChange={(e) => setInactivityMinutes(Number(e.target.value))}
                className="mt-1.5 w-32 rounded border border-zinc-700 bg-[#0c0d10] px-3 py-1.5 font-mono text-sm text-zinc-100"
              />
            </div>

            <label className="flex items-start gap-3 rounded border border-zinc-800 bg-[#0c0d10] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={recoverQueue}
                onChange={(e) => setRecoverQueue(e.target.checked)}
                className="mt-0.5 accent-blue-500"
              />
              <div>
                <div className="text-xs font-medium text-zinc-200">
                  Recuperar fila após reinicialização do bot
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-400">
                  Mantém as faixas e trechos configurados na fila quando o processo do bot reiniciar.
                </div>
              </div>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Salvando...' : 'Salvar preferências'}
            </button>
          </>
        )}
      </form>

      <div className="rounded-lg border border-zinc-800 bg-[#13151a] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-blue-400" />
          <h3 className="text-base font-semibold text-zinc-100">Comandos Slash no Discord</h3>
        </div>
        <p className="text-xs text-zinc-400">
          O bot responde em tempo real tanto aos comandos do Discord quanto às ações deste painel.
        </p>

        <div className="divide-y divide-zinc-800/70 rounded border border-zinc-800 bg-[#0c0d10]">
          {SLASH_COMMANDS.map((item) => (
            <div key={item.cmd} className="px-3.5 py-2.5">
              <div className="font-mono text-xs font-medium text-blue-300">{item.cmd}</div>
              <div className="mt-0.5 text-xs text-zinc-400">{item.desc}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
