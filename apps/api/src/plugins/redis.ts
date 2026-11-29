import net from 'node:net';
import { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import fastifyRedis from '@fastify/redis';
import { apiConfig } from '@kudi/config';

/**
 * Fast TCP reachability probe so we never hand an unreachable host to
 * `@fastify/redis`. In Fastify/Avvio, once a plugin times out with
 * `AVV_ERR_PLUGIN_EXEC_TIMEOUT`, Avvio poisons the entire boot queue even if
 * the registration is wrapped in try/catch.
 */
function canReachRedis(redisUrl: string, timeoutMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    let host = '127.0.0.1';
    let port = 6379;
    try {
      const parsed = new URL(redisUrl);
      host = parsed.hostname || host;
      port = parsed.port ? Number(parsed.port) : 6379;
    } catch {
      resolve(false);
      return;
    }

    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

const redisPlugin: FastifyPluginAsync = async (fastify) => {
  const redisUrl = apiConfig.REDIS_URL;
  const isRedisEnabled = apiConfig.ENABLE_REDIS === 'true';

  if (redisUrl && isRedisEnabled) {
    const reachable = await canReachRedis(redisUrl, 2000);
    if (!reachable) {
      fastify.log.warn('⚠️ Redis server unreachable (TCP probe timed out/refused). Skipping @fastify/redis (operating in in-memory mode).');
      return;
    }

    try {
      await fastify.register(fastifyRedis, {
        url: redisUrl,
        closeClient: true,
        connectTimeout: 2000,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null
      });
      if (fastify.redis) {
        fastify.redis.on('error', (err: any) => {
          fastify.log.warn(`⚠️ Redis client warning: ${err?.message}`);
        });
      }
    } catch (err: any) {
      fastify.log.warn(`⚠️ Redis plugin registration failed (${err?.message}). Operating in in-memory mode.`);
    }
  } else {
    fastify.log.warn('Redis plugin disabled/skipped. Operating in in-memory mode.');
  }
};

export default fp(redisPlugin);


