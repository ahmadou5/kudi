import fs from 'node:fs';
import path from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';

type RouteSpec = {
  slug: string;
  path: string;
  public?: boolean;
};

const ALL_ROUTES: RouteSpec[] = [
  { slug: 'login', path: '/login', public: true },
  { slug: 'dashboard', path: '/dashboard' },
  { slug: 'transactions', path: '/transactions' },
  { slug: 'deposits', path: '/deposits' },
  { slug: 'users', path: '/users' },
  { slug: 'user-detail', path: '/users/usr_01' },
  { slug: 'kyc', path: '/kyc' },
  { slug: 'wallet', path: '/wallet' },
  { slug: 'rates', path: '/rates' },
  { slug: 'chains', path: '/chains' },
  { slug: 'notifications', path: '/notifications' },
  { slug: 'settings', path: '/settings' },
];

const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '390x844', width: 390, height: 844 },
] as const;

const THEMES = ['dark', 'light'] as const;

function parseArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function readEnvValue(envPath: string, key: string): string | undefined {
  if (!fs.existsSync(envPath)) return undefined;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  let found: string | undefined;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    if (k === key) {
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      found = val;
    }
  }
  return found;
}

function findCachedChromium(): string | undefined {
  const home = process.env.HOME || '';
  const cacheDir = path.join(home, '.cache', 'ms-playwright');
  if (!fs.existsSync(cacheDir)) return undefined;
  const entries = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium-'));
  for (const entry of entries) {
    const candidate = path.join(cacheDir, entry, 'chrome-linux64', 'chrome');
    if (fs.existsSync(candidate)) return candidate;
    const alt = path.join(cacheDir, entry, 'chrome-linux', 'chrome');
    if (fs.existsSync(alt)) return alt;
  }
  return undefined;
}

async function applyTheme(page: Page, theme: 'dark' | 'light') {
  await page.evaluate((t) => {
    localStorage.setItem('kudi_theme', t);
    if (t === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
  }, theme);
  await page.waitForTimeout(150);
}

async function waitForPageReady(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.locator('[aria-busy="true"]').first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  // Allow 600ms chart draw-in + entrance animations to settle
  await page.waitForTimeout(700);
}

async function checkMetrics(page: Page) {
  return page.evaluate(() => {
    const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
    const scrollHeight = document.documentElement.scrollHeight;
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    // Check computed font families on visible text elements
    const fonts = new Set<string>();
    const nonMonoSamples: string[] = [];
    const els = document.querySelectorAll('h1, h2, h3, p, span, td, th, button, a');
    for (const el of Array.from(els).slice(0, 120)) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const text = (el.textContent || '').trim();
      if (!text) continue;
      fonts.add(style.fontFamily);
      if (!style.fontFamily.toLowerCase().includes('space mono') && nonMonoSamples.length < 5) {
        nonMonoSamples.push(`${el.tagName.toLowerCase()}("${text.slice(0, 28)}"): ${style.fontFamily}`);
      }
    }
    return { overflowX, scrollHeight, scrollWidth, innerWidth, nonMonoSamples };
  });
}

async function loginAdmin(context: BrowserContext, baseUrl: string, password: string) {
  const res = await context.request.post(`${baseUrl}/api/auth/login`, {
    data: { email: 'admin@kudi.app', password },
    timeout: 60000,
  });
  if (!res.ok()) {
    const text = await res.text().catch(() => '');
    throw new Error(`Admin login failed (${res.status()}): ${text}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const baseUrl = String(args['base-url'] || 'http://localhost:3001').replace(/\/+$/, '');
  const repoRoot = path.resolve(__dirname, '..', '..', '..');
  const outDir = path.resolve(String(args.out || path.join(repoRoot, 'design-audit', 'before')));
  const skipStates = Boolean(args['skip-states']);
  const verifyMotion = Boolean(args['motion']);
  const routeFilter = typeof args.routes === 'string'
    ? new Set(args.routes.split(',').map((s) => s.trim()).filter(Boolean))
    : null;

  fs.mkdirSync(outDir, { recursive: true });

  const adminPassword =
    process.env.ADMIN_PASSWORD ||
    readEnvValue(path.join(repoRoot, '.env'), 'ADMIN_PASSWORD') ||
    '';

  if (!adminPassword) {
    throw new Error('ADMIN_PASSWORD not found in environment or .env');
  }

  const executablePath = findCachedChromium();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const report: {
    baseUrl: string;
    outDir: string;
    capturedAt: string;
    screenshots: Array<{
      file: string;
      route: string;
      viewport: string;
      theme: string;
      overflowX: boolean;
      scrollHeight: number;
      scrollWidth: number;
      innerWidth: number;
      nonMonoSamples: string[];
      consoleErrors: string[];
      pageErrors: string[];
    }>;
    states: Array<{ file: string; ok: boolean; note?: string; consoleErrors: string[] }>;
  } = {
    baseUrl,
    outDir,
    capturedAt: new Date().toISOString(),
    screenshots: [],
    states: [],
  };

  const routes = routeFilter
    ? ALL_ROUTES.filter((r) => routeFilter.has(r.slug))
    : ALL_ROUTES;

  // 1. Public routes (e.g. /login)
  const publicRoutes = routes.filter((r) => r.public);
  if (publicRoutes.length > 0) {
    const pubCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    pubCtx.setDefaultNavigationTimeout(90000);
    const page = await pubCtx.newPage();
    for (const route of publicRoutes) {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const onConsole = (msg: { type: () => string; text: () => string }) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      };
      const onPageError = (err: Error) => pageErrors.push(err.message);
      page.on('console', onConsole);
      page.on('pageerror', onPageError);

      await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'domcontentloaded' });
      await waitForPageReady(page);

      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        for (const theme of THEMES) {
          await applyTheme(page, theme);
          const metrics = await checkMetrics(page);
          const filename = `${route.slug}-${vp.name}-${theme}.png`;
          await page.screenshot({ path: path.join(outDir, filename), fullPage: true });
          report.screenshots.push({
            file: filename,
            route: route.path,
            viewport: vp.name,
            theme,
            ...metrics,
            consoleErrors: [...consoleErrors],
            pageErrors: [...pageErrors],
          });
          console.log(`Captured ${filename} (overflowX=${metrics.overflowX}, h=${metrics.scrollHeight}, errs=${consoleErrors.length + pageErrors.length})`);
        }
      }
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
    }
    await pubCtx.close();
  }

  // 2. Authenticated routes
  const authedRoutes = routes.filter((r) => !r.public);
  const authCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  authCtx.setDefaultNavigationTimeout(90000);
  await loginAdmin(authCtx, baseUrl, adminPassword);

  const page = await authCtx.newPage();
  for (const route of authedRoutes) {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const onConsole = (msg: { type: () => string; text: () => string }) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    };
    const onPageError = (err: Error) => pageErrors.push(err.message);
    page.on('console', onConsole);
    page.on('pageerror', onPageError);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'domcontentloaded' });
    await waitForPageReady(page);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      for (const theme of THEMES) {
        await applyTheme(page, theme);
        const metrics = await checkMetrics(page);
        const filename = `${route.slug}-${vp.name}-${theme}.png`;
        await page.screenshot({ path: path.join(outDir, filename), fullPage: true });
        report.screenshots.push({
          file: filename,
          route: route.path,
          viewport: vp.name,
          theme,
          ...metrics,
          consoleErrors: [...consoleErrors],
          pageErrors: [...pageErrors],
        });
        console.log(`Captured ${filename} (overflowX=${metrics.overflowX}, h=${metrics.scrollHeight}, errs=${consoleErrors.length + pageErrors.length})`);
      }
    }
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
  }
  await page.close();

  // 2b. Optional Motion Verification frame sequence (0 / 120 / 320 / 600ms + reduced-motion)
  if (verifyMotion) {
    const motionDir = path.join(outDir, 'motion');
    fs.mkdirSync(motionDir, { recursive: true });
    for (const mode of ['default', 'reduced'] as const) {
      const mCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
      });
      await loginAdmin(mCtx, baseUrl, adminPassword);
      const mPage = await mCtx.newPage();
      for (const route of authedRoutes) {
        await mPage.goto(`${baseUrl}${route.path}`, { waitUntil: 'domcontentloaded' });
        await applyTheme(mPage, 'dark');
        await mPage.locator('[aria-busy="true"]').first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
        const delays = [0, 120, 200, 280]; // cumulative: 0, 120, 320, 600ms
        let elapsed = 0;
        for (const d of delays) {
          if (d > 0) await mPage.waitForTimeout(d);
          elapsed += d;
          const fname = `${route.slug}-${mode}-${elapsed}ms.png`;
          await mPage.screenshot({ path: path.join(motionDir, fname), fullPage: false });
        }
        console.log(`Captured motion sequence for ${route.slug} (${mode}: 0/120/320/600ms)`);
      }
      await mCtx.close();
    }
  }

  // 3. Key interactive & edge states (1440x900 dark)
  if (!skipStates) {
    const statePage = await authCtx.newPage();
    await statePage.setViewportSize({ width: 1440, height: 900 });

    const captureState = async (name: string, fn: (p: Page) => Promise<void>) => {
      const consoleErrors: string[] = [];
      const onConsole = (msg: { type: () => string; text: () => string }) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      };
      statePage.on('console', onConsole);
      const filename = `state-${name}-1440x900-dark.png`;
      try {
        await fn(statePage);
        await statePage.screenshot({ path: path.join(outDir, filename), fullPage: name.includes('scrolled') ? false : true });
        report.states.push({ file: filename, ok: true, consoleErrors });
        console.log(`Captured state ${filename}`);
      } catch (err) {
        report.states.push({
          file: filename,
          ok: false,
          note: err instanceof Error ? err.message : String(err),
          consoleErrors,
        });
        console.warn(`State ${filename} failed:`, err instanceof Error ? err.message : err);
      } finally {
        statePage.off('console', onConsole);
      }
    };

    // 3a. Loading skeleton on /dashboard
    await captureState('dashboard-skeleton', async (p) => {
      let release: () => void = () => {};
      const hold = new Promise<void>((r) => {
        release = r;
      });
      await p.route('**/api/admin/**', async (route) => {
        await hold;
        await route.abort().catch(() => {});
      });
      await p.goto(`${baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
      await applyTheme(p, 'dark');
      await p.waitForTimeout(350);
      await p.screenshot({ path: path.join(outDir, 'state-dashboard-skeleton-1440x900-dark.png'), fullPage: true });
      await p.unroute('**/api/admin/**');
      release();
    });

    // 3b. Empty states (intercept /api/admin/** to return empty 200 payloads)
    for (const emptyTarget of [
      { name: 'empty-transactions', path: '/transactions', payload: { success: true, data: [] } },
      { name: 'empty-deposits', path: '/deposits', payload: { success: true, data: [] } },
      { name: 'empty-notifications', path: '/notifications', payload: { success: true, data: [] } },
      {
        name: 'empty-rates',
        path: '/rates',
        payload: {
          success: true,
          data: {
            currentRateNGN: 1585.5,
            blendedMarketRate: 1582.3,
            binanceP2PRate: 1583.5,
            bybitP2PRate: 1581.1,
            spreadMarginPct: 0.9,
            isOverridden: false,
            lastPolledAt: 'Never',
            history: [],
          },
        },
      },
    ]) {
      await captureState(emptyTarget.name, async (p) => {
        await p.route('**/api/admin/**', async (route) => {
          const url = route.request().url();
          if (url.includes('/sweeps/health')) {
            await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(emptyTarget.payload),
          });
        });
        await p.goto(`${baseUrl}${emptyTarget.path}`, { waitUntil: 'domcontentloaded' });
        await applyTheme(p, 'dark');
        await waitForPageReady(p);
        await p.unroute('**/api/admin/**');
      });
    }

    // 3c. Open modals
    await captureState('modal-tx-detail', async (p) => {
      await p.goto(`${baseUrl}/transactions`, { waitUntil: 'domcontentloaded' });
      await applyTheme(p, 'dark');
      await waitForPageReady(p);
      await p.getByRole('button', { name: /Details/i }).first().click();
      await p.waitForTimeout(300);
    });

    await captureState('modal-deposit-detail', async (p) => {
      await p.goto(`${baseUrl}/deposits`, { waitUntil: 'domcontentloaded' });
      await applyTheme(p, 'dark');
      await waitForPageReady(p);
      await p.locator('tbody tr').first().click();
      await p.waitForTimeout(300);
    });

    await captureState('modal-kyc-review', async (p) => {
      await p.goto(`${baseUrl}/kyc`, { waitUntil: 'domcontentloaded' });
      await applyTheme(p, 'dark');
      await waitForPageReady(p);
      await p.getByRole('button', { name: /Review/i }).first().click();
      await p.waitForTimeout(300);
    });

    await captureState('modal-add-chain', async (p) => {
      await p.goto(`${baseUrl}/chains`, { waitUntil: 'domcontentloaded' });
      await applyTheme(p, 'dark');
      await waitForPageReady(p);
      await p.getByRole('button', { name: /Add EVM Chain/i }).first().click();
      await p.waitForTimeout(300);
    });

    await captureState('modal-command-search', async (p) => {
      await p.goto(`${baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
      await applyTheme(p, 'dark');
      await waitForPageReady(p);
      await p.locator('#global-search-trigger').first().click();
      await p.waitForTimeout(300);
    });

    // 3d. Hover & focus state on dashboard
    await captureState('hover-focus-dashboard', async (p) => {
      await p.goto(`${baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
      await applyTheme(p, 'dark');
      await waitForPageReady(p);
      const firstBtn = p.getByRole('button', { name: /Apply/i }).first();
      await firstBtn.focus();
      const firstRow = p.locator('tbody tr').first();
      await firstRow.hover();
      await p.waitForTimeout(200);
    });

    // 3e. /settings sub-tabs (treasury, compliance, infra, audit) + scrolled
    for (const tab of ['treasury', 'compliance', 'infra', 'audit'] as const) {
      await captureState(`settings-tab-${tab}`, async (p) => {
        await p.goto(`${baseUrl}/settings?tab=${tab}`, { waitUntil: 'domcontentloaded' });
        await applyTheme(p, 'dark');
        await waitForPageReady(p);
      });
    }

    await captureState('settings-scrolled', async (p) => {
      await p.goto(`${baseUrl}/settings?tab=treasury`, { waitUntil: 'domcontentloaded' });
      await applyTheme(p, 'dark');
      await waitForPageReady(p);
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await p.waitForTimeout(250);
    });

    await statePage.close();
  }

  await authCtx.close();
  await browser.close();

  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\nDone! Saved ${report.screenshots.length} route shots + ${report.states.length} state shots to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

