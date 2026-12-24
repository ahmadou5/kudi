import { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { apiConfig } from '@kudi/config';

export function isSwaggerEnabled(): boolean {
  if (apiConfig.NODE_ENV !== 'production') return true;
  return process.env.ENABLE_SWAGGER === 'true';
}

const swaggerPlugin: FastifyPluginAsync = async (fastify) => {
  if (!isSwaggerEnabled()) {
    fastify.log.info('[Swagger] Disabled in production (set ENABLE_SWAGGER=true to enable)');
    return;
  }

  await fastify.register(swagger, {
    openapi: {
      info: {
        title: 'Kudi API',
        description: 'Cross-border stablecoin payout & wallet API for Kudi',
        version: '0.1.0',
      },
      servers: [
        {
          url: process.env.PUBLIC_API_URL || `http://localhost:${apiConfig.PORT}`,
          description: apiConfig.NODE_ENV === 'production' ? 'Production Server' : 'Development Server',
        },
      ],
    },
  });

  await fastify.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: false,
    },
  });
};

export default fp(swaggerPlugin);
