/**
 * PM2 Ecosystem Configuration for Kudi Backend (API + Worker)
 *
 * Runs both processes from the monorepo root so `dotenv/config` loads the
 * root `.env` file automatically.
 *
 * Usage:
 *   pm2 start ecosystem.config.cjs
 *   pm2 restart ecosystem.config.cjs --update-env
 *   pm2 logs
 *   pm2 save
 */
module.exports = {
  apps: [
    {
      name: 'kudi-api',
      cwd: __dirname,
      script: 'apps/api/dist/server.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      min_uptime: '10s',
      max_restarts: 10,
      restart_delay: 3000,
      kill_timeout: 10000,
      merge_logs: true,
      time: true,
      env: {
        PORT: '4000',
        ENABLE_REDIS: 'true',
      },
      env_production: {
        NODE_ENV: 'production',
        PORT: '4000',
        ENABLE_REDIS: 'true',
      },
    },
    {
      name: 'kudi-worker',
      cwd: __dirname,
      script: 'apps/worker/dist/index.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      min_uptime: '10s',
      max_restarts: 10,
      restart_delay: 3000,
      kill_timeout: 15000,
      merge_logs: true,
      time: true,
      env: {
        ENABLE_REDIS: 'true',
      },
      env_production: {
        NODE_ENV: 'production',
        ENABLE_REDIS: 'true',
      },
    },
  ],
};
