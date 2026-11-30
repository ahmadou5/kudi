import { createRequire } from 'node:module';
import type {} from '@fastify/redis';
import { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import { apiConfig } from '@kudi/config';

const loadIoRedis = () => {
  const localRequire = createRequire(typeof __filename === 'string' ? __filename : process.cwd() + '/package.json');
  const fastifyRedisPath = localRequire.resolve('@fastify/redis');
  const fastifyRedisRequire = createRequire(fastifyRedisPath);
  return fastifyRedisRequire('ioredis');
};

/**
 * Non-blocking, fail-safe Redis plugin.
 *
 * Connects directly via `ioredis` with a hard 2.5s timeout instead of
 * `fastify.register(@fastify/redis)`, because `@fastify/redis` waits
 * indefinitely for `ready` and triggers `AVV_ERR_PLUGIN_EXEC_TIMEOUT` (which
 * poisons Avvio's boot queue and crashes the server even inside try/catch).
 */
const redisPlugin: FastifyPluginAsync = async (fastify) => {
  const redisUrl = apiConfig.REDIS_URL;
  const isRedisEnabled = apiConfig.ENABLE_REDIS === 'true';

  if (!redisUrl || !isRedisEnabled) {
    fastify.log.warn('Redis plugin disabled/skipped. Operating in in-memory mode.');
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(redisUrl);
  } catch {
    fastify.log.warn('⚠️ Invalid REDIS_URL. Operating in in-memory mode.');
    return;
  }

  const isTLS = parsed.protocol === 'rediss:';
  const port = parsed.port ? Number(parsed.port) : (isTLS ? 6380 : 6379);

  let client: any;
  try {
    const Redis = loadIoRedis();
    client = new Redis({
      host: parsed.hostname,
      port,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      tls: isTLS ? {} : undefined,
      connectTimeout: 2500,
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      retryStrategy: () => null
    });
  } catch (err: any) {
    fastify.log.warn(`⚠️ Could not initialize Redis client (${err?.message || err}). Operating in in-memory mode.`);
    return;
  }

  client.on('error', (err: any) => {
    fastify.log.warn(`⚠️ Redis client warning: ${err?.message || err}`);
  });

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const connected = await Promise.race<boolean>([
    client
      .connect()
      .then(() => client.ping())
      .then(() => true)
      .catch(() => false),
    new Promise<boolean>((resolve) => {
      timeoutHandle = setTimeout(() => resolve(false), 2500);
    })
  ]);
  if (timeoutHandle) clearTimeout(timeoutHandle);

  if (!connected) {
    try {
      client.disconnect();
    } catch {
      // ignore disconnect errors
    }
    fastify.log.warn(`⚠️ Redis unreachable or timed out (${parsed.hostname}:${port}). Operating in in-memory mode.`);
    return;
  }

  fastify.decorate('redis', client);
  fastify.addHook('onClose', async () => {
    await client.quit().catch(() => {});
  });
  fastify.log.info(`✅ Redis connected → ${parsed.hostname}:${port}`);
};

export default fp(redisPlugin);


