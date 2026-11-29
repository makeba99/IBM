import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Manager } from './orchestrator.js';
import { createAppServer } from './http/server.js';

const here = dirname(fileURLToPath(import.meta.url));
const webDist = process.env.F4T_WEB_DIST ?? join(here, '../../web/dist');

async function main(): Promise<void> {
  const manager = new Manager();
  await manager.start();

  const app = createAppServer(manager, webDist);
  app.server.listen(manager.config.port, manager.config.host, () => {
    const { port, host } = manager.config;
    const display = host === '0.0.0.0' ? '127.0.0.1' : host;
    manager.log.info('system', `dashboard http://${display}:${port}`);
    manager.log.info('system', `websocket ws://${display}:${port}/ws`);
    if (!manager.adapter.available) {
      manager.log.warn(
        'system',
        'real Free4Talk adapter unavailable — sessions will report an error instead of a confirmed join',
      );
    }
  });

  const shutdown = async (signal: string): Promise<void> => {
    manager.log.info('system', `received ${signal}, shutting down`);
    try {
      await app.close();
      await manager.stop();
    } catch (error) {
      console.error(error);
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});