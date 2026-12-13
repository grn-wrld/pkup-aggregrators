import { createApp } from './app';
import { config } from './config';
import { pool } from './db';

const server = createApp().listen(config.port, () => console.log(`API listening on :${config.port}`));

// ECS sends SIGTERM on deploy/scale-in; finish in-flight requests first.
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 25_000).unref();
  });
}
