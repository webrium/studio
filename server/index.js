import { HOST, PORT, MAX_CONCURRENT_JOBS } from './config.js';
import { getDb } from './db.js';
import { buildApp } from './app.js';
import { startQueue, stopActiveJobs } from './jobs/runner.js';
import { loadModules } from './modules/loader.js';

getDb();
await loadModules(); // before the queue: jobs of module types must be known
const queue = startQueue({ max: MAX_CONCURRENT_JOBS });
const app = buildApp({ queue, logger: { level: process.env.STUDIO_LOG_LEVEL || 'warn' } });

try {
  await app.listen({ host: HOST, port: PORT });
  console.log(`WebriumStudio API listening on http://${HOST}:${PORT}`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

// Jobs still running are cancelled (child processes killed) and can be resumed later.
// If the process is killed hard instead, they are detected as interrupted on next start.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, async () => {
    queue.stop();
    await stopActiveJobs();
    await app.close();
    process.exit(0);
  });
}
