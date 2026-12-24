.PHONY: deploy build install restart status logs health

PATH := $(HOME)/.local/bin:$(PATH)
export PATH

deploy:
	./scripts/deploy-vps.sh main

install:
	pnpm install --no-frozen-lockfile --ignore-scripts \
		--filter @kudi/api... \
		--filter @kudi/worker...
	pnpm --filter @kudi/database db:generate

build:
	pnpm exec turbo run build --concurrency=1 \
		--filter=@kudi/api... \
		--filter=@kudi/worker...

restart:
	pm2 startOrRestart ecosystem.config.cjs --update-env
	pm2 save

status:
	pm2 status | grep -E "name|kudi-"

logs:
	pm2 logs kudi-api kudi-worker --lines 50

health:
	curl -fsS http://127.0.0.1:4000/api/v1/health && echo ""

