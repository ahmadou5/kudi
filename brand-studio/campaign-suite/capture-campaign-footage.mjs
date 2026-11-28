import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const playwright = require('/home/ahmadou/.cache/ms-playwright-go/1.57.0/package');

const DIST_DIR = '/home/ahmadou/metropolis/apps/wallet/dist';
const OUT_DIR = '/home/ahmadou/metropolis/brand-studio/campaign-suite/footage';
const CHROME_EXEC = '/home/ahmadou/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell';

fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
};

function startSpaServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      let filePath = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      if (ext === '.js') {
        let code = fs.readFileSync(filePath, 'utf8');
        code = code.replace(
          'if("string"!=typeof e.applicationId)throw new r.PrivyClientError',
          'if("string"!=typeof e.applicationId)return "com.kudi.wallet";if(false)throw new r.PrivyClientError'
        );
        res.end(code);
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const CAMPAIGN_USER = {
  id: 'usr_kudi_campaign_01',
  email: 'ahmadou@kudi.io',
  fullName: 'Ahmadou Lasisi',
  firstName: 'Ahmadou',
  lastName: 'Lasisi',
  username: 'ahmadou',
  kycTier: 'TIER_2',
  kycStatus: 'VERIFIED',
  profileCompleted: true,
  hasPin: true,
};

const CAMPAIGN_WALLETS = [
  { chain: 'solana', address: '7xK2mN9pQrStUvWxYzAbCdEfGhJkLmNpQrStUv9fQ' },
  { chain: 'monad-testnet', address: '0x742d35Cc6634C0532925a3b844Bc454e4438f44e' },
];

const CAMPAIGN_TXS = [
  {
    id: 'tx_c1',
    reference: 'KUDI_FIAT_482101',
    type: 'SPEND_DEBIT',
    status: 'COMPLETED',
    amount: 45.0,
    amountUSDC: 45.0,
    amountNGN: 71347.5,
    exchangeRateNGN: 1585.5,
    createdAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    metadata: {
      title: 'Adaeze O.',
      subtitle: 'GTBank • ••••4821',
      bankName: 'GTBank',
      bankCode: '058',
      accountNumber: '0123454821',
      accountName: 'ADAEZE OKAFOR',
      amountNGN: 71347.5,
      exchangeRateNGN: 1585.5,
    },
  },
  {
    id: 'tx_c2',
    reference: 'SOL_DEP_7XK29FQ',
    type: 'DEPOSIT_CREDIT',
    status: 'COMPLETED',
    amount: 250.0,
    amountUSDC: 250.0,
    amountNGN: 396375.0,
    exchangeRateNGN: 1585.5,
    chain: 'solana',
    tokenSymbol: 'USDC',
    createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    metadata: {
      title: 'Solana USDC Deposit',
      subtitle: '7xK2...9fQ • Confirmed',
      chain: 'solana',
      tokenSymbol: 'USDC',
    },
  },
  {
    id: 'tx_c3',
    reference: 'KUDI_FIAT_991042',
    type: 'SPEND_DEBIT',
    status: 'COMPLETED',
    amount: 20.0,
    amountUSDC: 20.0,
    amountNGN: 31710.0,
    exchangeRateNGN: 1585.5,
    createdAt: new Date(Date.now() - 16 * 3600 * 1000).toISOString(),
    metadata: {
      title: 'Chinedu E.',
      subtitle: 'OPay • ••••8814',
      bankName: 'OPay',
      bankCode: '999992',
      accountNumber: '8031238814',
      accountName: 'CHINEDU EZE',
      amountNGN: 31710.0,
      exchangeRateNGN: 1585.5,
    },
  },
];

const FX_RATES_TO_NGN = {
  USD: 1585.5, EUR: 1718.4, GBP: 2012.8, JPY: 10.42,
  CAD: 1148.9, CHF: 1795.2, AUD: 1034.6, CNY: 219.15,
};

async function setupMocks(page, baseUrl) {
  await page.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith(baseUrl)) return route.continue();

    if (reqUrl.includes('/rates/current')) {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { currentRateNGN: 1585.5, rawP2PRateNGN: 1601.5, spreadPercentage: 1.0, lastUpdated: new Date().toISOString(), isStale: false, isManualOverride: false } }),
      });
    }
    if (reqUrl.includes('/rates/fx')) {
      const u = new URL(reqUrl);
      const from = (u.searchParams.get('from') || 'USD').toUpperCase();
      const to = (u.searchParams.get('to') || 'NGN').toUpperCase();
      const rate = to === 'NGN' && FX_RATES_TO_NGN[from] ? FX_RATES_TO_NGN[from] : from === 'NGN' ? 1 / 1585.5 : 1;
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { from, to, rate, updatedAt: new Date().toISOString(), isStale: false } }),
      });
    }
    if (reqUrl.includes('/balance') && !reqUrl.includes('/transactions') && !reqUrl.includes('/virtual-accounts')) {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { userId: CAMPAIGN_USER.id, balanceUSDC: '1240.50', currentRateNGN: 1585.5, spendableNGN: 1966812.75, kycTier: 'TIER_2', kycStatus: 'VERIFIED', dailyLimitNGN: 5000000, lastUpdated: new Date().toISOString() } }),
      });
    }
    if (reqUrl.includes('/resolve') || reqUrl.includes('/verify-account')) {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { accountName: 'Adaeze O.', accountNumber: '0123454821', bankCode: '058', bankName: 'GTBank' } }),
      });
    }
    if (reqUrl.includes('/transactions')) {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { transactions: CAMPAIGN_TXS, total: CAMPAIGN_TXS.length } }),
      });
    }
    if (reqUrl.includes('/api/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: {} }) });
    }
    return route.abort();
  });
}

async function run() {
  const { server, port } = await startSpaServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await playwright.chromium.launch({
    executablePath: CHROME_EXEC,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    // Dark Midnight Slate captures
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await ctx.addInitScript(({ user, wallets }) => {
      window.localStorage.setItem('kudi_access_token', 'demo-jwt-token-kudi');
      window.localStorage.setItem('kudi_user', JSON.stringify(user));
      window.localStorage.setItem('kudi_wallets', JSON.stringify(wallets));
      window.localStorage.setItem('kudi_recent_bank_codes_v1', JSON.stringify(['058', '999992', '50515']));
      window.localStorage.setItem('kudi_pref_theme_mode', 'dark');
      window.localStorage.setItem('kudi_pref_accent', 'slate');
    }, { user: CAMPAIGN_USER, wallets: CAMPAIGN_WALLETS });

    const page = await ctx.newPage();
    await setupMocks(page, baseUrl);

    const shots = [
      { route: '/', file: 'home-dark.png' },
      { route: '/settings/rates', file: 'rates-dark.png' },
      { route: '/send/onchain', file: 'send-crypto-dark.png' },
      { route: '/send/ngn', file: 'send-fiat-dark.png' },
      { route: '/settings/security', file: 'security-dark.png' },
      { route: '/history', file: 'history-dark.png' },
    ];

    for (const s of shots) {
      await page.goto(`${baseUrl}${s.route}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1400);
      await page.screenshot({ path: path.join(OUT_DIR, s.file) });
      console.log('Saved', s.file);
    }

    // Deposit sheet
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1300);
    await page.getByText(/^Deposit$/).first().click();
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT_DIR, 'deposit-sheet-dark.png') });
    console.log('Saved deposit-sheet-dark.png');

    // Bank picker (dark, with new vector logos)
    await page.goto(`${baseUrl}/send/ngn`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1300);
    await page.getByText(/First Bank|Choose bank|Select bank/i).first().click();
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT_DIR, 'bank-picker-dark.png') });
    console.log('Saved bank-picker-dark.png');

    await ctx.close();

    // Appearance themes (Light, Emerald Dark, Indigo Light)
    const themes = [
      { name: 'theme-light', mode: 'light', accent: 'slate' },
      { name: 'theme-emerald-dark', mode: 'dark', accent: 'emerald' },
      { name: 'theme-indigo-light', mode: 'light', accent: 'indigo' },
    ];
    for (const th of themes) {
      const tctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
      await tctx.addInitScript(({ user, wallets, theme }) => {
        window.localStorage.setItem('kudi_access_token', 'demo-jwt-token-kudi');
        window.localStorage.setItem('kudi_user', JSON.stringify(user));
        window.localStorage.setItem('kudi_wallets', JSON.stringify(wallets));
        window.localStorage.setItem('kudi_pref_theme_mode', theme.mode);
        window.localStorage.setItem('kudi_pref_accent', theme.accent);
      }, { user: CAMPAIGN_USER, wallets: CAMPAIGN_WALLETS, theme: th });
      const tp = await tctx.newPage();
      await setupMocks(tp, baseUrl);
      await tp.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      await tp.waitForTimeout(1300);
      await tp.screenshot({ path: path.join(OUT_DIR, `${th.name}-home.png`) });
      await tp.goto(`${baseUrl}/settings/appearance`, { waitUntil: 'domcontentloaded' });
      await tp.waitForTimeout(1100);
      await tp.screenshot({ path: path.join(OUT_DIR, `${th.name}-appearance.png`) });
      console.log('Saved', th.name);
      await tctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });

