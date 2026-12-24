#!/usr/bin/env bash
set -euo pipefail

# Deploy Kudi API + Worker on a bare-metal VPS with PM2.
# Run from the monorepo root on the VPS:
#   ./scripts/deploy-vps.sh [branch]

BRANCH="${1:-$(git rev-parse --abbrev-ref HEAD)}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f ".env" ]; then
  echo "Error: $ROOT_DIR/.env is missing. Create it from .env.example before deploying."
  exit 1
fi

echo "==> Pulling latest changes on branch: $BRANCH"
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

echo "==> Installing workspace dependencies for @kudi/api and @kudi/worker only"
pnpm install --no-frozen-lockfile --ignore-scripts \
  --filter @kudi/api... \
  --filter @kudi/worker...

echo "==> Generating Prisma client"
pnpm --filter @kudi/database db:generate

echo "==> Building @kudi/api and @kudi/worker"
DEPLOY_START_TS="$(date +%s)"
pnpm exec turbo run build --concurrency=1 \
  --filter=@kudi/api... \
  --filter=@kudi/worker...

DEPLOY_DURATION=$(( $(date +%s) - DEPLOY_START_TS ))
DEPLOY_SHA="$(git rev-parse HEAD 2>/dev/null || echo "")"
DEPLOY_MSG="$(git log -1 --pretty=%s 2>/dev/null || echo "Manual VPS deploy")"
DEPLOY_AUTHOR="$(git log -1 --pretty=%an 2>/dev/null || whoami)"
DEPLOY_BRANCH="$BRANCH" DEPLOY_SHA="$DEPLOY_SHA" DEPLOY_MSG="$DEPLOY_MSG" DEPLOY_AUTHOR="$DEPLOY_AUTHOR" DEPLOY_DURATION="$DEPLOY_DURATION" node -e '
  const fs = require("fs");
  const entry = {
    commitSha: process.env.DEPLOY_SHA || "",
    shortSha: (process.env.DEPLOY_SHA || "").slice(0, 7),
    branch: process.env.DEPLOY_BRANCH || "main",
    author: process.env.DEPLOY_AUTHOR || "manual",
    message: String(process.env.DEPLOY_MSG || "").slice(0, 140),
    source: "manual-vps",
    runUrl: null,
    deployedAt: new Date().toISOString(),
    durationSeconds: Number(process.env.DEPLOY_DURATION || 0),
    nodeVersion: process.version
  };
  fs.writeFileSync(".deploy-meta.json", JSON.stringify(entry, null, 2));
  let history = [];
  try { history = JSON.parse(fs.readFileSync(".deploy-history.json", "utf8")); } catch {}
  if (!Array.isArray(history)) history = [];
  history.unshift(entry);
  fs.writeFileSync(".deploy-history.json", JSON.stringify(history.slice(0, 20), null, 2));
'

echo "==> Starting / restarting PM2 processes"
if pm2 describe kudi-api >/dev/null 2>&1 || pm2 describe kudi-worker >/dev/null 2>&1; then
  pm2 startOrRestart ecosystem.config.cjs --update-env
else
  pm2 start ecosystem.config.cjs
fi

pm2 save

echo "==> Waiting for API health check..."
PORT_VALUE="$(grep -E '^PORT=' .env | tail -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
PORT_VALUE="${PORT_VALUE:-4000}"

for i in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:${PORT_VALUE}/api/v1/health" >/dev/null 2>&1; then
    echo "API is healthy on 127.0.0.1:${PORT_VALUE}"
    pm2 status
    exit 0
  fi
  sleep 2
done

echo "Warning: API did not respond to health check within 30s. Check logs with: pm2 logs kudi-api"
pm2 status
exit 1
