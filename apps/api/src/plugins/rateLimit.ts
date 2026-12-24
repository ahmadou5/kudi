import { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';

const rateLimitPlugin: FastifyPluginAsync = async (fastify) => {
  const redisClient = (fastify as any).redis;
  await fastify.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
    ...(redisClient ? { redis: redisClient } : {}),
  });
};

export default fp(rateLimitPlugin);
