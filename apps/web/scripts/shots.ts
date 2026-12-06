import fs from 'fs';
import path from 'path';
import { chromium, Page } from 'playwright';

const ROUTES = [
  { slug: 'home', path: '/' },
  { slug: 'download', path: '/download' },
  { slug: 'careers', path: '/careers' },
  { slug: 'support', path: '/support' },
  { slug: 'privacy', path: '/privacy' },
  { slug: 'terms', path: '/terms' },
] as const;

const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '390x844', width: 390, height: 844 },
] as const;

const THEMES = ['dark', 'light'] as const;

function resolveChromiumPath(): string | undefined {
  const cacheDir = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  if (!fs.existsSync(cacheDir)) return undefined;
  const dirs = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const dir of dirs) {
    const candidate = path.join(cacheDir, dir, 'chrome-linux64', 'chrome');
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function applyTheme(page: Page, theme: 'dark' | 'light') {
  await page.evaluate((t) => {
    document.documentElement.setAttribute('data-theme', t);
    if (t === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
    }
    try {
      localStorage.setItem('kudi-web-theme', t);
    } catch {}
    window.dispatchEvent(new CustomEvent('kudi-theme-sync', { detail: t }));
  }, theme);
  // Also click theme toggle button if present and mismatched (for legacy page)
  const toggleBtn = page.locator('button[aria-label*="theme" i], button[title*="theme" i]').first();
  if (await toggleBtn.count()) {
    const current = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    if (current !== theme) {
      await toggleBtn.click().catch(() => {});
    }
  }
  await page.waitForTimeout(250);
}

async function checkMetrics(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const overflowX = doc.scrollWidth > doc.clientWidth + 1;
    const scrollHeight = doc.scrollHeight;
    const nonMonoSamples: Array<{ tag: string; text: string; font: string }> = [];
    const els = document.querySelectorAll('h1,h2,h3,h4,p,span,a,button,label,input,td,th');
    for (const el of Array.from(els)) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const text = (el.textContent || '').trim();
      if (!text) continue;
      const font = style.fontFamily || '';
      if (!/space mono|mono/i.test(font)) {
        nonMonoSamples.push({ tag: el.tagName, text: text.slice(0, 40), font });
      }
    }
    return {
      overflowX,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      scrollHeight,
      nonMonoCount: nonMonoSamples.length,
      nonMonoSamples: nonMonoSamples.slice(0, 8),
    };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outDir = path.resolve(process.cwd(), outIdx >= 0 ? args[outIdx + 1] : '../../design-audit/web-before');
  const baseUrlIdx = args.indexOf('--base-url');
  const baseUrl = baseUrlIdx >= 0 ? args[baseUrlIdx + 1] : 'http://localhost:3000';
  const verifyScroll = args.includes('--scroll');
  const captureStates = args.includes('--states');

  fs.mkdirSync(outDir, { recursive: true });

  const executablePath = resolveChromiumPath();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const report: {
    capturedAt: string;
    baseUrl: string;
    screenshots: Array<Record<string, unknown>>;
    states: Array<Record<string, unknown>>;
  } = {
    capturedAt: new Date().toISOString(),
    baseUrl,
    screenshots: [],
    states: [],
  };

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  ctx.setDefaultNavigationTimeout(90000);
  const page = await ctx.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  for (const route of ROUTES) {
    const targetUrl = `${baseUrl.replace(/\/$/, '')}${route.path}`;
    await page.goto(targetUrl, { waitUntil: 'networkidle' }).catch(async () => {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    });
    await page.waitForTimeout(600);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      for (const theme of THEMES) {
        await applyTheme(page, theme);
        // Scroll through page once so all whileInView animations settle and lazy bank logos trigger
        const maxH = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
        for (const pct of [0.25, 0.5, 0.75, 1, 0]) {
          await page.evaluate((y) => window.scrollTo(0, y), Math.round(maxH * pct));
          await page.waitForTimeout(220);
        }
        // Wait for all images (including live nigerianbanks.xyz bank logos) to finish loading
        await page.evaluate(async () => {
          const imgs = Array.from(document.querySelectorAll('img'));
          await Promise.race([
            Promise.all(
              imgs.map((img) =>
                img.complete
                  ? Promise.resolve()
                  : new Promise((res) => {
                      img.addEventListener('load', res, { once: true });
                      img.addEventListener('error', res, { once: true });
                    })
              )
            ),
            new Promise((res) => setTimeout(res, 8000)),
          ]);
        });
        await page.waitForLoadState('networkidle').catch(() => {});
        await page.waitForTimeout(800);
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
        console.log(
          `Captured ${filename} (overflowX=${metrics.overflowX}, h=${metrics.scrollHeight}, nonMono=${metrics.nonMonoCount}, errs=${consoleErrors.length + pageErrors.length})`
        );
      }
    }
  }

  // Optional scroll-choreography frames (0%, 25%, 50%, 75%, 100% + reduced-motion)
  if (verifyScroll) {
    const scrollDir = path.join(outDir, 'scroll');
    fs.mkdirSync(scrollDir, { recursive: true });
    for (const mode of ['default', 'reduced'] as const) {
      const sCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
      });
      const sPage = await sCtx.newPage();
      await sPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await applyTheme(sPage, 'dark');
      await sPage.waitForTimeout(600);
      const totalH = await sPage.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      for (const pct of [0, 25, 50, 75, 100]) {
        await sPage.evaluate((y) => window.scrollTo(0, y), Math.round((totalH * pct) / 100));
        await sPage.waitForTimeout(450);
        const fname = `home-${mode}-scroll-${pct}.png`;
        await sPage.screenshot({ path: path.join(scrollDir, fname), fullPage: false });
      }
      console.log(`Captured scroll sequence (${mode}: 0/25/50/75/100%)`);
      await sCtx.close();
    }
  }

  // Optional interactive state shots (APK modal, calculator interaction)
  if (captureStates) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await applyTheme(page, 'dark');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);

    const apkBtn = page.getByRole('button', { name: /Download Android APK/i }).first();
    if (await apkBtn.count()) {
      await apkBtn.click();
      await page.waitForTimeout(350);
      const fname = 'state-apk-modal-1440x900-dark.png';
      await page.screenshot({ path: path.join(outDir, fname), fullPage: false });
      report.states.push({ file: fname, ok: true });
      console.log(`Captured state ${fname}`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }
  }

  await ctx.close();
  await browser.close();

  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\nDone! Saved ${report.screenshots.length} route shots + ${report.states.length} state shots to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

