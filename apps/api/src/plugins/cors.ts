import { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import cors from '@fastify/cors';
import { apiConfig } from '@kudi/config';

const corsPlugin: FastifyPluginAsync = async (fastify) => {
  const configuredOrigins = apiConfig.CORS_ORIGIN
    ? apiConfig.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
    : [];

  if (apiConfig.NODE_ENV === 'production' && configuredOrigins.length === 0) {
    fastify.log.warn('[CORS] CORS_ORIGIN is unset in production; allowing all origins until configured.');
  }

  await fastify.register(cors, {
    origin: configuredOrigins.length > 0 ? configuredOrigins : '*',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  });
};

export default fp(corsPlugin);
