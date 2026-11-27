import { SlashCommandBuilder } from 'discord.js';

export const slashCommandDefinitions = [
  new SlashCommandBuilder()
    .setName('join')
    .setDescription('Conecta o bot ao seu canal de voz atual.'),

  new SlashCommandBuilder()
    .setName('leave')
    .setDescription('Desconecta o bot do canal de voz.'),

  new SlashCommandBuilder()
    .setName('play')
    .setDescription('Adiciona uma música (link ou pesquisa) com trecho inicial/final opcional.')
    .addStringOption((opt) =>
      opt
        .setName('musica')
        .setDescription('Link ou nome da música para pesquisar')
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('inicio')
        .setDescription('Tempo inicial opcional (ex: 01:00 ou 01:30.500)')
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName('fim')
        .setDescription('Tempo final opcional (ex: 01:13 ou 00:01:30)')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('pause')
    .setDescription('Pausa a música em reprodução.'),

  new SlashCommandBuilder()
    .setName('resume')
    .setDescription('Retoma a reprodução pausada.'),

  new SlashCommandBuilder()
    .setName('skip')
    .setDescription('Pula para a próxima música da fila.'),

  new SlashCommandBuilder()
    .setName('previous')
    .setDescription('Volta para a música anterior reproduzida.'),

  new SlashCommandBuilder()
    .setName('stop')
    .setDescription('Para a reprodução e limpa a fila atual.'),

  new SlashCommandBuilder()
    .setName('queue')
    .setDescription('Mostra as músicas atuais na fila de reprodução.'),

  new SlashCommandBuilder()
    .setName('nowplaying')
    .setDescription('Mostra a música atual, progresso, trecho configurado e volume.'),

  new SlashCommandBuilder()
    .setName('volume')
    .setDescription('Exibe ou ajusta gradualmente o volume do servidor.')
    .addIntegerOption((opt) =>
      opt
        .setName('porcentagem')
        .setDescription('Define o volume exato (0% a 150%)')
        .setMinValue(0)
        .setMaxValue(150)
        .setRequired(false)
    )
    .addIntegerOption((opt) =>
      opt
        .setName('ajuste')
        .setDescription('Aumenta ou diminui gradualmente (ex: 5 ou -10)')
        .setMinValue(-150)
        .setMaxValue(150)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('shuffle')
    .setDescription('Ativa ou desativa o modo aleatório na fila.'),

  new SlashCommandBuilder()
    .setName('repeat')
    .setDescription('Define o modo de repetição.')
    .addStringOption((opt) =>
      opt
        .setName('modo')
        .setDescription('Modo de repetição')
        .setRequired(true)
        .addChoices(
          { name: 'Desativado', value: 'off' },
          { name: 'Repetir música atual', value: 'track' },
          { name: 'Repetir fila/playlist', value: 'queue' }
        )
    ),
].map((cmd) => cmd.toJSON());
