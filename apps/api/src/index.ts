import { assertProductionConfig, loadConfig } from './config.js';
import { createAppContext } from './app.js';

const config = loadConfig();
assertProductionConfig(config);
const ctx = createAppContext(config);

ctx.server.listen(config.port, '0.0.0.0', () => {
  console.log(
    `[API] Servidor ativo em http://0.0.0.0:${config.port} (driver=${config.storageDriver})`
  );
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[API] Recebido ${signal}. Encerrando conexões com segurança...`);
  await ctx.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[API] Unhandled Rejection:', reason);
});
