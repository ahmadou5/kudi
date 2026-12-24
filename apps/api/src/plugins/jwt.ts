import { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import fastifyJwt from '@fastify/jwt';
import { apiConfig } from '@kudi/config';

const jwtPlugin: FastifyPluginAsync = async (fastify) => {
  const secret = apiConfig.JWT_SECRET?.trim();
  if (apiConfig.NODE_ENV === 'production' && !secret) {
    throw new Error('[JWT] JWT_SECRET is required in production (no dev fallback allowed)');
  }

  await fastify.register(fastifyJwt, {
    secret: secret || 'kudi-local-dev-jwt-secret',
  });
};

export default fp(jwtPlugin);
