import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/ahmadou/.cache/ms-playwright-go/1.57.0/package');

const CHROMIUM_PATH =
  '/home/ahmadou/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell';
const FFMPEG_PATH = '/home/ahmadou/.cache/ms-playwright/ffmpeg-1011/ffmpeg-linux';

const SCREENSHOTS_DIR = '/home/ahmadou/metropolis/brand-studio/app-screenshots';
const LOGOS_DIR = '/home/ahmadou/metropolis/apps/wallet/assets/logos';
const FONTS_DIR = '/home/ahmadou/metropolis/apps/wallet/assets/fonts';

// Parameterized concept, aspect, resolution, and frame rate
const CONCEPT = ['1', '2', '3'].includes(String(process.env.CONCEPT)) ? String(process.env.CONCEPT) : '3';
const OUT_DIR =
  process.env.OUT_DIR || `/home/ahmadou/metropolis/brand-studio/motion-video-v2/concept-${CONCEPT}`;

const ASPECT = (process.env.ASPECT || '16x9').toLowerCase() === '9x16' ? '9x16' : '16x9';
const IS_VERTICAL = ASPECT === '9x16';

const BASE_W = IS_VERTICAL ? 1080 : 1920;
const BASE_H = IS_VERTICAL ? 1920 : 1080;

const WIDTH = Number(process.env.WIDTH || BASE_W);
const HEIGHT = Number(process.env.HEIGHT || BASE_H);
const FPS = Number(process.env.FPS || 24);
const DURATION = 30.0;
const TOTAL_FRAMES = Math.round(DURATION * FPS);
const PREVIEW_ONLY = process.env.PREVIEW_ONLY === '1';

const SCALE_FACTOR = WIDTH / BASE_W;
const OUTPUT_WEBM = path.join(OUT_DIR, `kudi-launch-${ASPECT}.webm`);

const PREVIEW_TIMES = IS_VERTICAL
  ? [
      { file: 'preview-9x16-shot-3.png', t: 11.4 },
      { file: 'preview-9x16-shot-4.png', t: 15.32 },
      { file: 'preview-9x16-shot-6.png', t: 29.0 },
    ]
  : [
      { file: 'preview-16x9-shot-1.png', t: 1.8 },
      { file: 'preview-16x9-shot-2.png', t: 3.85 },
      { file: 'preview-16x9-shot-3.png', t: 11.4 },
      { file: 'preview-16x9-shot-4.png', t: 17.6 },
      { file: 'preview-16x9-shot-5.png', t: 22.0 },
      { file: 'preview-16x9-shot-6.png', t: 29.0 },
    ];

fs.mkdirSync(OUT_DIR, { recursive: true });

function loadDataUri(dir, filename) {
  const fullPath = path.join(dir, filename);
  const buf = fs.readFileSync(fullPath);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

function loadFontFace(family, weight, filename) {
  const fullPath = path.join(FONTS_DIR, filename);
  if (!fs.existsSync(fullPath)) return '';
  const b64 = fs.readFileSync(fullPath).toString('base64');
  return `@font-face { font-family: '${family}'; font-weight: ${weight}; font-style: normal; src: url(data:font/ttf;base64,${b64}) format('truetype'); }`;
}

const FONT_CSS = [
  loadFontFace('SpaceMono_400Regular', 400, 'SpaceMono-Regular.ttf'),
  loadFontFace('Nunito_700Bold', 700, 'Nunito-Bold.ttf'),
  loadFontFace('Nunito_400Regular', 400, 'Nunito-Regular.ttf'),
].join('\n');

const IMAGES = {
  darkHome: loadDataUri(SCREENSHOTS_DIR, 'dark-home.png'),
  darkDepositSheet: loadDataUri(SCREENSHOTS_DIR, 'dark-deposit-sheet.png'),
  lightDepositSheet: loadDataUri(SCREENSHOTS_DIR, 'light-deposit-sheet.png'),
  lightBankPicker: loadDataUri(SCREENSHOTS_DIR, 'light-bank-picker.png'),
  lightHome: loadDataUri(SCREENSHOTS_DIR, 'light-home.png'),
  emeraldDark: loadDataUri(SCREENSHOTS_DIR, 'theme-emerald-dark-home.png'),
  indigoLight: loadDataUri(SCREENSHOTS_DIR, 'theme-indigo-light-home.png'),
  usdc: loadDataUri(LOGOS_DIR, 'usdc.png'),
  ngnc: loadDataUri(LOGOS_DIR, 'ngnc.png'),
  solana: loadDataUri(LOGOS_DIR, 'solana.png'),
  monad: loadDataUri(LOGOS_DIR, 'monad.png'),
  ausd: loadDataUri(LOGOS_DIR, 'ausd.png'),
};

// Exact SVG paths from brand-studio/logos/v2/concept-{1,2,3}-symbol.svg
const C1_ARC_EMERALD =
  'M 217.292 46.753 A 160 160 0 0 1 414.443 224.268 A 30 30 0 0 1 355.027 215.917 A 100 100 0 0 0 231.808 104.97 A 30 30 0 0 1 217.292 46.753 Z';
const C1_ARC_AMBER =
  'M 456.567 327.102 A 160 160 0 0 1 204.26 409.082 A 30 30 0 0 1 241.199 361.801 A 100 100 0 0 0 398.892 310.564 A 30 30 0 0 1 456.567 327.102 Z';
const C1_ARC_NAVY =
  'M 94.14 394.145 A 160 160 0 0 1 149.298 134.651 A 30 30 0 0 1 171.774 190.282 A 100 100 0 0 0 137.301 352.466 A 30 30 0 0 1 94.14 394.145 Z';

const C2_DISC_EMERALD =
  'M 350.106 445.968 A 212 212 0 1 1 350.106 66.032 A 16 16 0 0 1 354.318 91.682 L 237.899 208.101 A 14 14 0 0 1 214 198.201 L 214 156 A 28 28 0 0 0 158 156 L 158 356 A 28 28 0 0 0 214 356 L 214 313.799 A 14 14 0 0 1 237.899 303.899 L 354.318 420.318 A 16 16 0 0 1 350.106 445.968 Z';
const C2_ORB_CORAL =
  'M 446 256 A 78 78 0 1 0 290 256 A 78 78 0 1 0 446 256 Z';

const C3_BAR = 'M 88 112 L 88 400 A 44 44 0 0 0 176 400 L 176 112 A 44 44 0 0 0 88 112 Z';
const C3_ARC =
  'M 424 112 A 176 176 0 0 1 248 288 A 44 44 0 0 1 248 200 A 88 88 0 0 0 336 112 A 44 44 0 0 1 424 112 Z';
const C3_CAP =
  'M 295.948 378.173 L 348.887 431.113 A 44 44 0 0 0 411.113 368.887 L 358.173 315.948 A 44 44 0 0 0 295.948 378.173 Z';

function kudiSymbolSvg(idPrefix, darkBg = true, size = 320) {
  const neutralColor = darkBg ? '#FFFFFF' : '#0F172A';
  if (CONCEPT === '1') {
    return `
      <svg id="${idPrefix}-svg" width="${size}" height="${size}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;display:block;">
        <g id="${idPrefix}-p1" style="transform-origin:256px 256px;">
          <path d="${C1_ARC_EMERALD}" fill="#10B981"/>
        </g>
        <g id="${idPrefix}-p2" style="transform-origin:256px 256px;">
          <path d="${C1_ARC_AMBER}" fill="#F59E0B"/>
        </g>
        <g id="${idPrefix}-p3" style="transform-origin:256px 256px;">
          <path d="${C1_ARC_NAVY}" fill="${neutralColor}"/>
        </g>
      </svg>
    `;
  }
  if (CONCEPT === '2') {
    return `
      <svg id="${idPrefix}-svg" width="${size}" height="${size}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;display:block;">
        <g id="${idPrefix}-p1" style="transform-origin:230px 256px;">
          <path d="${C2_DISC_EMERALD}" fill="#10B981"/>
        </g>
        <g id="${idPrefix}-p2" style="transform-origin:368px 256px;">
          <path d="${C2_ORB_CORAL}" fill="#FF5A36"/>
        </g>
        <g id="${idPrefix}-p3" style="display:none;"></g>
      </svg>
    `;
  }
  return `
    <svg id="${idPrefix}-svg" width="${size}" height="${size}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;display:block;">
      <g id="${idPrefix}-p1" style="transform-origin:132px 256px;">
        <path d="${C3_BAR}" fill="${neutralColor}"/>
      </g>
      <g id="${idPrefix}-p2" style="transform-origin:336px 200px;">
        <path d="${C3_ARC}" fill="#10B981"/>
      </g>
      <g id="${idPrefix}-p3" style="transform-origin:353px 373px;">
        <path d="${C3_CAP}" fill="#F59E0B"/>
      </g>
    </svg>
  `;
}

// Flat currency, stablecoin & chain icon badges
function iconImg(src, alt, size = 40, bg = 'transparent') {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:${bg};"><img src="${src}" alt="${alt}" /></span>`;
}
const iconUsdc = (s = 40) => iconImg(IMAGES.usdc, 'USDC', s);
const iconNgnc = (s = 40) => iconImg(IMAGES.ngnc, 'NGN', s);
const iconSolana = (s = 40) => iconImg(IMAGES.solana, 'Solana', s, '#090A0F');
const iconMonad = (s = 40) => iconImg(IMAGES.monad, 'Monad', s, '#090A0F');
const iconAusd = (s = 40) => iconImg(IMAGES.ausd, 'AUSD', s);

function iconUsdt(size = 40) {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:#26A17B;color:#FFFFFF;font-size:${Math.round(size * 0.56)}px;font-family:'Nunito_700Bold',sans-serif;font-weight:700;">₮</span>`;
}
function iconUsd(size = 40, dark = false) {
  const bg = dark ? '#191C24' : '#090A0F';
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:${bg};color:#FFFFFF;font-size:${Math.round(size * 0.56)}px;font-family:'SpaceMono_400Regular',monospace;">$</span>`;
}
function iconNaira(size = 40) {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:#10B981;color:#FFFFFF;font-size:${Math.round(size * 0.54)}px;font-family:'SpaceMono_400Regular',monospace;">₦</span>`;
}

// Kinetic word-by-word mask wrapper helper
function kineticWords(prefix, words, colorOverrides = {}) {
  return words
    .map((w, idx) => {
      if (w === '<br/>') return '<br/>';
      const style = colorOverrides[idx] ? `style="color:${colorOverrides[idx]};"` : '';
      return `<span class="k-mask"><span id="${prefix}-w${idx}" class="k-word" ${style}>${w}</span></span>`;
    })
    .join(' ');
}

// UNCLIPPED 390:844 exact-aspect flat phone mockup — ZERO separate status/home bars!
function flatPhoneMarkup({ id, imgSrc, isLightScreen = false, darkBgFrame = false, extraInner = '' }) {
  const bezelBg = darkBgFrame ? '#13151E' : '#090A0F';
  const bezelStroke = darkBgFrame ? 'rgba(255,255,255,0.16)' : '#191C24';
  const screenBg = isLightScreen ? '#FFFFFF' : '#090A0F';

  return `
    <div id="${id}" class="phone-shell">
      <div class="phone-frame" style="background:${bezelBg};border-color:${bezelStroke};">
        <div class="phone-screen" style="background:${screenBg};">
          <img class="screen-img" src="${imgSrc}" alt="" />
          ${extraInner}
        </div>
      </div>
    </div>
  `;
}

// Exact 390:844 screen dimensions (zero pixel clipping!)
const SCREEN_W = IS_VERTICAL ? 426 : 390;
const SCREEN_H = IS_VERTICAL ? 922 : 844;
const BEZEL_PAD = IS_VERTICAL ? 12 : 12;

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  ${FONT_CSS}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${BASE_W}px;
    height: ${BASE_H}px;
    overflow: hidden;
    background: #090A0F;
    font-family: 'SpaceMono_400Regular', monospace;
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }

  .mono {
    font-family: 'SpaceMono_400Regular', monospace;
    font-variant-numeric: tabular-nums;
  }
  .micro {
    font-family: 'Nunito_700Bold', sans-serif;
    font-weight: 700;
  }

  .k-mask {
    display: inline-block;
    overflow: hidden;
    vertical-align: bottom;
    padding-bottom: 0.06em;
    margin-bottom: -0.06em;
  }
  .k-word {
    display: inline-block;
    will-change: transform, opacity;
  }

  .tok-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    overflow: hidden;
    flex-shrink: 0;
    line-height: 1;
  }
  .tok-icon img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  #stage {
    position: relative;
    width: ${BASE_W}px;
    height: ${BASE_H}px;
    overflow: hidden;
    background: #090A0F;
  }

  .shot {
    position: absolute;
    inset: 0;
    width: ${BASE_W}px;
    height: ${BASE_H}px;
    overflow: hidden;
    display: none;
  }

  /* =========================================================
     UNCLIPPED EXACT 390:844 FLAT PHONE MOCKUP
     ========================================================= */
  .phone-shell {
    position: relative;
    width: ${SCREEN_W + BEZEL_PAD * 2 + 6}px;
    height: ${SCREEN_H + BEZEL_PAD * 2 + 6}px;
    will-change: transform, opacity;
  }
  .phone-frame {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 48px;
    padding: ${BEZEL_PAD}px;
    border-width: 3px;
    border-style: solid;
  }
  .phone-screen {
    position: relative;
    width: ${SCREEN_W}px;
    height: ${SCREEN_H}px;
    border-radius: 38px;
    overflow: hidden;
  }
  .screen-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }

  /* =========================================================
     SHOT 1 · SYMBOL BUILD (0.00s - 3.00s) · MIDNIGHT #090A0F
     ========================================================= */
  #shot-1 {
    background: #090A0F;
  }
  .s1-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  #s1-symbol-wrap {
    will-change: transform;
  }

  /* =========================================================
     SHOT 2 · HOOK KINETIC TEXT (3.00s - 7.00s)
     ========================================================= */
  #shot-2 {
    background: #090A0F;
  }
  .s2-field {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 38 : 34}px;
    overflow: hidden;
    padding: 0 56px;
  }
  .s2-shape-fill {
    position: absolute;
    pointer-events: none;
  }
  .s2-icon-pill {
    position: relative;
    z-index: 5;
    display: inline-flex;
    align-items: center;
    gap: 14px;
    padding: 13px 24px;
    border-radius: 999px;
    will-change: transform, opacity;
  }
  .s2-icon-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 22 : 20}px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .s2-headline {
    position: relative;
    z-index: 5;
    font-family: 'SpaceMono_400Regular', monospace;
    letter-spacing: -0.04em;
    line-height: 1.06;
    text-align: center;
    font-size: ${IS_VERTICAL ? 90 : 108}px;
  }
  .s2-emblem-anchor {
    position: absolute;
    z-index: 6;
    bottom: ${IS_VERTICAL ? 190 : 108}px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 16px;
  }

  /* =========================================================
     SHOT 3 · DEPOSIT + DEPOSIT SHEET (7.00s - 13.00s) · #F8FAFC
     ========================================================= */
  #shot-3 {
    background: #F8FAFC;
  }
  .s3-stage {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '74px 56px 56px 56px' : '0 116px'};
    gap: ${IS_VERTICAL ? '32px' : '72px'};
    transform-origin: center center;
    will-change: transform;
  }
  .s3-left {
    width: ${IS_VERTICAL ? '100%' : '820px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: ${IS_VERTICAL ? '18px' : '20px'};
    z-index: 4;
  }
  .s3-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 999px;
    background: #090A0F;
    color: #FFFFFF;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 19 : 16}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .s3-eyebrow-dot {
    width: 11px;
    height: 11px;
    border-radius: 999px;
    background: #10B981;
  }
  .s3-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 54 : 58}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
    color: #0F172A;
  }
  .s3-token-strip {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: ${IS_VERTICAL ? 'center' : 'flex-start'};
    gap: 10px;
    will-change: transform, opacity;
  }
  .s3-tok-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 14px 7px 8px;
    border-radius: 999px;
    background: #FFFFFF;
    border: 2px solid #E2E8F0;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 17 : 16}px;
    color: #0F172A;
    letter-spacing: -0.02em;
  }
  .s3-tok-chip-chain {
    background: #090A0F;
    border-color: #090A0F;
    color: #FFFFFF;
  }
  .s3-hud-grid {
    width: 100%;
    display: grid;
    grid-template-columns: ${IS_VERTICAL ? '1fr 1fr' : '1fr'};
    gap: 14px;
  }
  .hud-card {
    background: #FFFFFF;
    border: 2px solid #E2E8F0;
    border-radius: 20px;
    padding: ${IS_VERTICAL ? '16px 20px' : '20px 26px'};
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    will-change: transform, opacity;
  }
  .hud-card-wide {
    grid-column: ${IS_VERTICAL ? '1 / -1' : 'auto'};
    background: #090A0F;
    border-color: #191C24;
  }
  .hud-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 14 : 14}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #475569;
  }
  .hud-card-wide .hud-label {
    color: #94A3B8;
  }
  .hud-val-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .hud-val {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 32 : 40}px;
    letter-spacing: -0.03em;
    line-height: 1.05;
    color: #0F172A;
  }
  .hud-card-wide .hud-val {
    color: #FFFFFF;
    font-size: ${IS_VERTICAL ? 42 : 46}px;
  }
  .hud-accent-emerald {
    color: #10B981;
  }
  .s3-phone-col {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 4;
    will-change: transform, opacity;
  }
  .s3-geo-accent {
    position: absolute;
    pointer-events: none;
    z-index: 0;
  }

  /* Deposit button tap + Deposit Sheet slide-in overlay inside Shot 3 phone */
  #s3-dep-ring {
    position: absolute;
    left: 28.6%;
    top: 29.9%;
    width: 84px;
    height: 84px;
    margin-left: -42px;
    margin-top: -42px;
    border-radius: 999px;
    border: 5px solid #10B981;
    pointer-events: none;
    z-index: 6;
    opacity: 0;
  }
  #s3-dep-dot {
    position: absolute;
    left: 28.6%;
    top: 29.9%;
    width: 28px;
    height: 28px;
    margin-left: -14px;
    margin-top: -14px;
    border-radius: 999px;
    background: #10B981;
    pointer-events: none;
    z-index: 7;
    opacity: 0;
  }
  #s3-deposit-sheet-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    z-index: 8;
    opacity: 0;
    will-change: transform, opacity;
  }

  /* =========================================================
     SHOT 4 · CONVERT & INSTANT SEND (13.00s - 19.00s) · #090A0F
     ========================================================= */
  #shot-4 {
    background: #090A0F;
  }
  #s4-flow-layer {
    position: absolute;
    inset: 0;
    background: #090A0F;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10;
  }
  .s4-flow-track {
    display: flex;
    align-items: center;
    gap: ${IS_VERTICAL ? 28 : 48}px;
  }
  .s4-currency-pill {
    width: ${IS_VERTICAL ? 172 : 200}px;
    height: ${IS_VERTICAL ? 172 : 200}px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
  }
  .s4-flow-pipe {
    position: relative;
    width: ${IS_VERTICAL ? 210 : 400}px;
    height: 24px;
    border-radius: 999px;
    background: #191C24;
    overflow: hidden;
  }
  .s4-flow-bar {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    background: #10B981;
    transform-origin: left center;
  }
  .s4-flow-dot {
    position: absolute;
    top: 4px;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    background: #FFFFFF;
  }

  /* Phase 4B: Bank Picker + GTBank Tap */
  #s4-picker-layer {
    position: absolute;
    inset: 0;
    background: #090A0F;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '96px 56px 56px 56px' : '0 120px'};
    gap: ${IS_VERTICAL ? '40px' : '78px'};
    z-index: 12;
  }
  .s4-copy {
    width: ${IS_VERTICAL ? '100%' : '800px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: 24px;
  }
  .s4-badge {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 11px 22px;
    border-radius: 999px;
    background: #13151E;
    border: 1.5px solid rgba(255,255,255,0.12);
    color: #F59E0B;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 20 : 17}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .s4-headline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 62 : 64}px;
    line-height: 1.06;
    letter-spacing: -0.04em;
    color: #FFFFFF;
  }
  .s4-transfer-strip {
    display: inline-flex;
    align-items: center;
    gap: ${IS_VERTICAL ? 16 : 20}px;
    padding: ${IS_VERTICAL ? '18px 26px' : '20px 30px'};
    border-radius: 20px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.12);
  }
  .s4-pair {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }
  .s4-stack-icons {
    display: inline-flex;
    align-items: center;
  }
  .s4-stack-icons .tok-icon + .tok-icon {
    margin-left: -10px;
    border: 2px solid #13151E;
  }
  .s4-amt {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 30 : 34}px;
    letter-spacing: -0.03em;
    color: #FFFFFF;
  }
  .s4-arrow {
    width: 38px;
    height: 38px;
    border-radius: 999px;
    background: #10B981;
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    flex-shrink: 0;
  }

  /* Animated Flat Tap Ring on GTBank (Unclipped light-bank-picker.png: left 18.5%, top 47.8%) */
  #s4-tap-highlight {
    position: absolute;
    left: 4.0%;
    top: 42.5%;
    width: 29.0%;
    height: 10.6%;
    border-radius: 16px;
    border: 4px solid #10B981;
    pointer-events: none;
    z-index: 6;
    opacity: 0;
  }
  #s4-tap-ring {
    position: absolute;
    left: 18.5%;
    top: 47.8%;
    width: 92px;
    height: 92px;
    margin-left: -46px;
    margin-top: -46px;
    border-radius: 999px;
    border: 6px solid #10B981;
    pointer-events: none;
    z-index: 7;
    opacity: 0;
  }
  #s4-tap-dot {
    position: absolute;
    left: 18.5%;
    top: 47.8%;
    width: 32px;
    height: 32px;
    margin-left: -16px;
    margin-top: -16px;
    border-radius: 999px;
    background: #10B981;
    pointer-events: none;
    z-index: 8;
    opacity: 0;
  }

  /* Phase 4C: Flat Emerald Match-Cut Confirmation */
  #s4-confirm-circle {
    position: absolute;
    border-radius: 999px;
    background: #10B981;
    pointer-events: none;
    z-index: 20;
  }
  #s4-confirm-layer {
    position: absolute;
    inset: 0;
    background: #10B981;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 40 : 32}px;
    z-index: 25;
    padding: 0 64px;
  }
  .s4-check-circle {
    width: ${IS_VERTICAL ? 184 : 164}px;
    height: ${IS_VERTICAL ? 184 : 164}px;
    border-radius: 999px;
    background: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .s4-confirm-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 86 : 98}px;
    letter-spacing: -0.04em;
    line-height: 1.02;
    color: #FFFFFF;
    text-align: center;
  }
  .s4-confirm-pill {
    display: inline-flex;
    align-items: center;
    gap: 18px;
    padding: ${IS_VERTICAL ? '20px 36px 20px 24px' : '18px 40px 18px 24px'};
    border-radius: 999px;
    background: #090A0F;
    color: #FFFFFF;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 34 : 38}px;
    letter-spacing: -0.03em;
    text-align: center;
  }
  .s4-confirm-meta {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 24 : 22}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #090A0F;
  }

  /* =========================================================
     SHOT 5 · FLEXIBILITY 3 THEMES & 3 CHAINS (19.00s - 25.00s)
     ========================================================= */
  #shot-5 {
    background: #F8FAFC;
  }
  .s5-beat {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '104px 64px 64px 64px' : '0 130px'};
    gap: ${IS_VERTICAL ? '44px' : '84px'};
  }
  .s5-info {
    width: ${IS_VERTICAL ? '100%' : '800px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: ${IS_VERTICAL ? '22px' : '24px'};
    z-index: 4;
  }
  .s5-step-row {
    display: inline-flex;
    align-items: center;
    gap: 14px;
  }
  .s5-step-num {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 21 : 19}px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  .s5-dots {
    display: flex;
    gap: 8px;
  }
  .s5-dot {
    width: 28px;
    height: 8px;
    border-radius: 999px;
  }
  .s5-theme-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 82 : 92}px;
    line-height: 1.02;
    letter-spacing: -0.04em;
  }
  .s5-chain-pill {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    padding: ${IS_VERTICAL ? '16px 32px 16px 20px' : '15px 30px 15px 18px'};
    border-radius: 999px;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 26 : 26}px;
    letter-spacing: -0.02em;
  }
  .s5-phone-anchor {
    position: relative;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    will-change: transform;
  }
  #s5-trans-circle {
    position: absolute;
    border-radius: 999px;
    pointer-events: none;
    z-index: 30;
    display: none;
  }
  #s5-trans-bar {
    position: absolute;
    pointer-events: none;
    z-index: 30;
    display: none;
  }

  /* =========================================================
     SHOT 6 · OUTRO & 1.5s STILL HOLD (25.00s - 30.00s) · #090A0F
     ========================================================= */
  #shot-6 {
    background: #090A0F;
  }
  #s6-recede-phone {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '104px 64px 64px 64px' : '0 130px'};
    gap: ${IS_VERTICAL ? '44px' : '84px'};
    pointer-events: none;
    z-index: 5;
  }
  .s6-lockup {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 0 56px;
    gap: ${IS_VERTICAL ? 32 : 26}px;
    z-index: 10;
  }
  .s6-brand-row {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: ${IS_VERTICAL ? 26 : 18}px;
  }
  .s6-wordmark {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 66 : 56}px;
    letter-spacing: 0.22em;
    color: #FFFFFF;
    text-indent: 0.22em;
  }
  .s6-tagline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 58 : 62}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
    color: #FFFFFF;
    text-align: center;
  }
  .s6-cta-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 24 : 22}px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #F59E0B;
    margin-top: 6px;
  }
  .s6-badges {
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 18 : 24}px;
    margin-top: 4px;
  }
  .soon-pill {
    min-width: ${IS_VERTICAL ? 430 : 356}px;
    height: ${IS_VERTICAL ? 80 : 72}px;
    border-radius: 999px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.14);
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 0 30px;
  }
  .soon-platform {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 23 : 21}px;
    letter-spacing: -0.02em;
    color: #FFFFFF;
  }
  .soon-sep {
    color: #475569;
    font-size: 20px;
  }
  .soon-tag {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 17 : 15}px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #94A3B8;
  }
</style>
</head>
<body>
<div id="stage">

  <!-- =======================================================
       SHOT 1 · SYMBOL BUILD (0.00s - 3.00s) · #090A0F
       ======================================================= -->
  <section id="shot-1" class="shot">
    <div class="s1-center">
      <div id="s1-symbol-wrap">
        ${kudiSymbolSvg('s1', true, IS_VERTICAL ? 460 : 380)}
      </div>
    </div>
  </section>

  <!-- =======================================================
       SHOT 2 · HOOK KINETIC TEXT (3.00s - 7.00s)
       ======================================================= -->
  <section id="shot-2" class="shot">
    <div id="s2-bg-emerald" class="s2-shape-fill" style="background:#10B981;border-radius:999px;"></div>
    <div id="s2-bg-amber" class="s2-shape-fill" style="background:#F59E0B;border-radius:999px;"></div>
    <div id="s2-bg-navy" class="s2-shape-fill" style="background:#090A0F;"></div>

    <!-- Beat 1: Your stablecoins. -->
    <div id="s2-beat-1" class="s2-field">
      <div id="s2-icons-1" class="s2-icon-pill" style="background:#090A0F;">
        ${iconUsdc(IS_VERTICAL ? 46 : 44)}
        ${iconUsdt(IS_VERTICAL ? 46 : 44)}
        ${iconUsd(IS_VERTICAL ? 46 : 44, true)}
        <span class="s2-icon-label" style="color:#FFFFFF;">USDC · USDT · USD</span>
      </div>
      <div id="s2-text-1" class="s2-headline" style="color:#FFFFFF;">
        ${kineticWords('s2b1', IS_VERTICAL ? ['Your', '<br/>', 'stablecoins.'] : ['Your', 'stablecoins.'])}
      </div>
    </div>

    <!-- Beat 2: Your naira. -->
    <div id="s2-beat-2" class="s2-field">
      <div id="s2-icons-2" class="s2-icon-pill" style="background:#090A0F;">
        ${iconNgnc(IS_VERTICAL ? 46 : 44)}
        ${iconNaira(IS_VERTICAL ? 46 : 44)}
        <span class="s2-icon-label" style="color:#FFFFFF;">NGN · INSTANT NIP</span>
      </div>
      <div id="s2-text-2" class="s2-headline" style="color:#090A0F;">
        ${kineticWords('s2b2', IS_VERTICAL ? ['Your', '<br/>', 'naira.'] : ['Your', 'naira.'])}
      </div>
    </div>

    <!-- Beat 3: Zero waiting. -->
    <div id="s2-beat-3" class="s2-field">
      <div id="s2-text-3" class="s2-headline" style="color:#FFFFFF;">
        ${kineticWords('s2b3', IS_VERTICAL ? ['Zero', '<br/>', 'waiting.'] : ['Zero', 'waiting.'])}
      </div>
    </div>

    <!-- KUDI emblem anchor that snaps back in Beat 3 -->
    <div id="s2-emblem" class="s2-emblem-anchor">
      ${kudiSymbolSvg('s2', true, IS_VERTICAL ? 128 : 104)}
    </div>
  </section>

  <!-- =======================================================
       SHOT 3 · DEPOSIT + DEPOSIT SHEET (7.00s - 13.00s) · #F8FAFC
       ======================================================= -->
  <section id="shot-3" class="shot">
    <div class="s3-geo-accent" style="width:${IS_VERTICAL ? 520 : 620}px;height:${IS_VERTICAL ? 520 : 620}px;border-radius:999px;background:#E2E8F0;right:${IS_VERTICAL ? -180 : -140}px;bottom:${IS_VERTICAL ? 120 : -160}px;"></div>
    <div class="s3-geo-accent" style="width:${IS_VERTICAL ? 220 : 260}px;height:${IS_VERTICAL ? 220 : 260}px;border-radius:999px;background:#10B981;left:${IS_VERTICAL ? -110 : -130}px;top:${IS_VERTICAL ? -70 : -90}px;"></div>

    <div id="s3-dolly" class="s3-stage">
      <div class="s3-left">
        <div id="s3-eyebrow" class="s3-eyebrow">
          <span class="s3-eyebrow-dot"></span>
          <span>Stablecoin Float</span>
        </div>
        <h1 id="s3-title" class="s3-title">
          ${kineticWords('s3t', ['Deposit', 'stablecoins.', '<br/>', 'See', 'live', 'naira.'])}
        </h1>

        <div id="s3-tokens" class="s3-token-strip">
          <span class="s3-tok-chip s3-tok-chip-chain">${iconSolana(30)}<span>Solana</span></span>
          <span class="s3-tok-chip s3-tok-chip-chain">${iconMonad(30)}<span>Monad</span></span>
          <span class="s3-tok-chip">${iconUsdc(30)}<span>USDC</span></span>
          <span class="s3-tok-chip">${iconUsdt(30)}<span>USDT</span></span>
          <span class="s3-tok-chip">${iconAusd(30)}<span>AUSD</span></span>
          <span class="s3-tok-chip">${iconNgnc(30)}<span>NGN</span></span>
        </div>

        <div class="s3-hud-grid">
          <div id="s3-card-1" class="hud-card hud-card-wide">
            <span class="hud-label">USDC Balance</span>
            <div class="hud-val-row">
              ${iconUsdc(IS_VERTICAL ? 40 : 44)}
              <span id="s3-usdc-val" class="hud-val mono">$0.00 <span class="hud-accent-emerald">USDC</span></span>
            </div>
          </div>
          <div id="s3-card-2" class="hud-card">
            <span class="hud-label">Live Rate</span>
            <span id="s3-rate-val" class="hud-val mono">₦1,584.20</span>
          </div>
          <div id="s3-card-3" class="hud-card">
            <span class="hud-label">Naira Equivalent</span>
            <div class="hud-val-row">
              ${iconNaira(IS_VERTICAL ? 32 : 36)}
              <span id="s3-ngn-val" class="hud-val mono hud-accent-emerald">₦0.00</span>
            </div>
          </div>
        </div>
      </div>

      <div id="s3-phone-col" class="s3-phone-col">
        ${flatPhoneMarkup({
          id: 's3-phone',
          imgSrc: IMAGES.darkHome,
          isLightScreen: false,
          darkBgFrame: false,
          extraInner: `
            <div id="s3-dep-ring"></div>
            <div id="s3-dep-dot"></div>
            <img id="s3-deposit-sheet-overlay" src="${IMAGES.darkDepositSheet}" alt="Solana Deposit Sheet" />
          `,
        })}
      </div>
    </div>
  </section>

  <!-- =======================================================
       SHOT 4 · CONVERT & INSTANT SEND (13.00s - 19.00s) · #090A0F
       ======================================================= -->
  <section id="shot-4" class="shot">
    <!-- Phase 4A: Animated Conversion Flow Line with Moving Dots (USDC/USDT -> NGN) -->
    <div id="s4-flow-layer">
      <div class="s4-flow-track">
        <div id="s4-pill-usd" class="s4-currency-pill" style="background:#13151E;border:4px solid #10B981;">
          ${iconUsdc(IS_VERTICAL ? 74 : 84)}
          ${iconUsdt(IS_VERTICAL ? 74 : 84)}
        </div>
        <div class="s4-flow-pipe">
          <div id="s4-flow-bar" class="s4-flow-bar"></div>
          <div id="s4-flow-d1" class="s4-flow-dot"></div>
          <div id="s4-flow-d2" class="s4-flow-dot"></div>
          <div id="s4-flow-d3" class="s4-flow-dot"></div>
        </div>
        <div id="s4-pill-ngn" class="s4-currency-pill" style="background:#F59E0B;">
          ${iconNgnc(IS_VERTICAL ? 116 : 132)}
        </div>
      </div>
    </div>

    <!-- Phase 4B: Bank Picker + GTBank Tap -->
    <div id="s4-picker-layer">
      <div class="s4-copy">
        <div id="s4-badge" class="s4-badge">
          <span>Convert &amp; Send</span>
        </div>
        <h2 id="s4-headline" class="s4-headline">
          ${kineticWords('s4h', ['Pick', 'any', 'bank.', '<br/>', 'Send', 'in', 'seconds.'])}
        </h2>
        <div id="s4-strip" class="s4-transfer-strip mono">
          <span class="s4-pair">
            <span class="s4-stack-icons">${iconUsdc(36)}${iconUsdt(36)}</span>
            <span class="s4-amt">$45.00</span>
          </span>
          <span class="s4-arrow">→</span>
          <span class="s4-pair">
            ${iconNgnc(36)}
            <span class="s4-amt" style="color:#10B981;">₦71,347.50</span>
          </span>
        </div>
      </div>

      <div id="s4-phone-wrap" style="position:relative;">
        ${flatPhoneMarkup({
          id: 's4-phone',
          imgSrc: IMAGES.lightBankPicker,
          isLightScreen: true,
          darkBgFrame: true,
          extraInner: `
            <div id="s4-tap-highlight"></div>
            <div id="s4-tap-ring"></div>
            <div id="s4-tap-dot"></div>
          `,
        })}
      </div>
    </div>

    <!-- Expanding Flat Emerald Match-Cut Circle -->
    <div id="s4-confirm-circle"></div>

    <!-- Phase 4C: Flat Emerald Confirmation Screen -->
    <div id="s4-confirm-layer">
      <div id="s4-check-circle" class="s4-check-circle">
        <svg width="${IS_VERTICAL ? 94 : 84}" height="${IS_VERTICAL ? 94 : 84}" viewBox="0 0 96 96" fill="none">
          <path id="s4-check-path" d="M 20 50 L 40 70 L 76 28" stroke="#10B981" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="104" stroke-dashoffset="104"/>
        </svg>
      </div>
      <div id="s4-confirm-title" class="s4-confirm-title">
        ${kineticWords('s4c', ['Sent', 'instantly'])}
      </div>
      <div id="s4-confirm-pill" class="s4-confirm-pill mono">
        ${iconNgnc(IS_VERTICAL ? 46 : 50)}
        <span>₦71,347.50 to GTBank</span>
      </div>
      <div id="s4-confirm-meta" class="s4-confirm-meta">
        <span>NIP Instant Rail</span>
        <span>·</span>
        <span>Zero Waiting</span>
      </div>
    </div>
  </section>

  <!-- =======================================================
       SHOT 5 · FLEXIBILITY: 3 THEMES & 3 CHAINS (19.00s - 25.00s)
       ======================================================= -->
  <section id="shot-5" class="shot">
    <!-- Beat A (19-21s): Mist Light #F8FAFC · Light Mode · Solana USDC -->
    <div id="s5-beat-a" class="s5-beat" style="background:#F8FAFC;">
      <div class="s5-info">
        <div id="s5a-step" class="s5-step-row">
          <span class="s5-step-num" style="color:#475569;">01 / 03</span>
          <div class="s5-dots">
            <span class="s5-dot" style="background:#10B981;"></span>
            <span class="s5-dot" style="background:#CBD5E1;"></span>
            <span class="s5-dot" style="background:#CBD5E1;"></span>
          </div>
        </div>
        <div id="s5a-title" class="s5-theme-title" style="color:#0F172A;">
          ${kineticWords('s5at', ['Light', '<br/>', 'Mode'])}
        </div>
        <div id="s5a-pill" class="s5-chain-pill" style="background:#090A0F;color:#FFFFFF;">
          <span class="s4-stack-icons">${iconSolana(38)}${iconUsdc(38)}</span>
          <span>Solana USDC</span>
        </div>
      </div>
      <div id="s5a-phone" class="s5-phone-anchor">
        ${flatPhoneMarkup({ id: 's5-phone-a', imgSrc: IMAGES.lightHome, isLightScreen: true, darkBgFrame: false })}
      </div>
    </div>

    <!-- Beat B (21-23s): Charcoal Dark #111318 with Emerald Accent · Monad AUSD -->
    <div id="s5-beat-b" class="s5-beat" style="background:#10B981;">
      <div class="s5-info">
        <div id="s5b-step" class="s5-step-row">
          <span class="s5-step-num" style="color:#090A0F;">02 / 03</span>
          <div class="s5-dots">
            <span class="s5-dot" style="background:#090A0F;opacity:0.3;"></span>
            <span class="s5-dot" style="background:#FFFFFF;"></span>
            <span class="s5-dot" style="background:#090A0F;opacity:0.3;"></span>
          </div>
        </div>
        <div id="s5b-title" class="s5-theme-title" style="color:#FFFFFF;">
          ${kineticWords('s5bt', ['Emerald', '<br/>', 'Dark'])}
        </div>
        <div id="s5b-pill" class="s5-chain-pill" style="background:#090A0F;color:#FFFFFF;">
          <span class="s4-stack-icons">${iconMonad(38)}${iconAusd(38)}</span>
          <span>Monad AUSD</span>
        </div>
      </div>
      <div id="s5b-phone" class="s5-phone-anchor">
        ${flatPhoneMarkup({ id: 's5-phone-b', imgSrc: IMAGES.emeraldDark, isLightScreen: false, darkBgFrame: false })}
      </div>
    </div>

    <!-- Beat C (23-25s): Midnight Dark #090A0F · Indigo Light · Instant NGN Rails -->
    <div id="s5-beat-c" class="s5-beat" style="background:#090A0F;">
      <div class="s5-info">
        <div id="s5c-step" class="s5-step-row">
          <span class="s5-step-num" style="color:#94A3B8;">03 / 03</span>
          <div class="s5-dots">
            <span class="s5-dot" style="background:#191C24;"></span>
            <span class="s5-dot" style="background:#191C24;"></span>
            <span class="s5-dot" style="background:#818CF8;"></span>
          </div>
        </div>
        <div id="s5c-title" class="s5-theme-title" style="color:#FFFFFF;">
          ${kineticWords('s5ct', ['Indigo', '<br/>', 'Light'])}
        </div>
        <div id="s5c-pill" class="s5-chain-pill" style="background:#13151E;border:2px solid #818CF8;color:#FFFFFF;">
          ${iconNgnc(38)}
          <span>Instant NGN Rails</span>
        </div>
      </div>
      <div id="s5c-phone" class="s5-phone-anchor">
        ${flatPhoneMarkup({ id: 's5-phone-c', imgSrc: IMAGES.indigoLight, isLightScreen: true, darkBgFrame: true })}
      </div>
    </div>

    <div id="s5-trans-circle"></div>
    <div id="s5-trans-bar"></div>
  </section>

  <!-- =======================================================
       SHOT 6 · OUTRO & 1.5s STILL HOLD (25.00s - 30.00s) · #090A0F
       ======================================================= -->
  <section id="shot-6" class="shot">
    <div id="s6-recede-phone">
      <div class="s5-info" style="opacity:0;"></div>
      <div id="s6-phone-exit" class="s5-phone-anchor">
        ${flatPhoneMarkup({ id: 's6-phone', imgSrc: IMAGES.indigoLight, isLightScreen: true, darkBgFrame: true })}
      </div>
    </div>

    <div class="s6-lockup">
      <div class="s6-brand-row">
        <div id="s6-symbol-wrap">
          ${kudiSymbolSvg('s6', true, IS_VERTICAL ? 290 : 230)}
        </div>
        <div id="s6-wordmark" class="s6-wordmark">KUDI</div>
      </div>

      <div id="s6-tagline" class="s6-tagline">
        ${
          IS_VERTICAL
            ? kineticWords('s6t', ['Hold', 'stablecoins.', '<br/>', 'Spend', 'naira.'], { 3: '#10B981', 4: '#10B981' })
            : kineticWords('s6t', ['Hold', 'stablecoins.', 'Spend', 'naira.'], { 2: '#10B981', 3: '#10B981' })
        }
      </div>

      <div id="s6-cta" class="s6-cta-label">COMING TO YOU SOON</div>

      <div id="s6-badges" class="s6-badges">
        <div class="soon-pill">
          <svg width="26" height="31" viewBox="0 0 38 44" fill="#FFFFFF">
            <path d="M31.2 23.3c0-4.9 4-7.3 4.2-7.4-2.3-3.4-5.9-3.8-7.1-3.9-3-.3-5.9 1.8-7.4 1.8-1.5 0-3.9-1.7-6.4-1.7-3.3 0-6.3 1.9-8 4.9-3.4 5.9-.9 14.7 2.4 19.5 1.6 2.3 3.6 5 6.1 4.9 2.4-.1 3.4-1.6 6.3-1.6 2.9 0 3.8 1.6 6.3 1.5 2.6 0 4.3-2.4 5.9-4.7 1.9-2.7 2.6-5.4 2.7-5.5-.1-.1-5-1.9-5-7.8zM26.3 8.8c1.4-1.7 2.3-4 2-6.3-2 .1-4.4 1.3-5.8 3-1.2 1.4-2.3 3.8-2 6 2.2.2 4.5-1.1 5.8-2.7z"/>
          </svg>
          <span class="soon-platform">App Store</span>
          <span class="soon-sep">·</span>
          <span class="soon-tag">Coming Soon</span>
        </div>
        <div class="soon-pill">
          <svg width="25" height="28" viewBox="0 0 32 36" fill="none">
            <path d="M2.4 1.6C1.9 2.1 1.6 2.9 1.6 4v28c0 1.1.3 1.9.8 2.4l15.8-16.4L2.4 1.6z" fill="#10B981"/>
            <path d="M23.6 12.6L6.1 2.5 18.2 18l5.4-5.4z" fill="#F59E0B"/>
            <path d="M23.6 23.4L18.2 18 6.1 33.5l17.5-10.1z" fill="#FFFFFF"/>
            <path d="M29.4 16l-5.8-3.4L18.2 18l5.4 5.4 5.8-3.4c1.3-.8 1.3-3.2 0-4z" fill="#10B981"/>
          </svg>
          <span class="soon-platform">Google Play</span>
          <span class="soon-sep">·</span>
          <span class="soon-tag">Coming Soon</span>
        </div>
      </div>
    </div>
  </section>

</div>

<script>
  const CONCEPT = '${CONCEPT}';
  const IS_V = ${IS_VERTICAL ? 'true' : 'false'};
  const W = ${BASE_W};
  const H = ${BASE_H};

  const $ = (id) => document.getElementById(id);

  const clamp01 = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const norm = (t, t0, t1) => clamp01((t - t0) / (t1 - t0));

  function cubicBezier(p1x, p1y, p2x, p2y) {
    const cx = 3 * p1x;
    const bx = 3 * (p2x - p1x) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * p1y;
    const by = 3 * (p2y - p1y) - cy;
    const ay = 1 - cy - by;
    const sampleX = (u) => ((ax * u + bx) * u + cx) * u;
    const sampleY = (u) => ((ay * u + by) * u + cy) * u;
    const sampleDX = (u) => (3 * ax * u + 2 * bx) * u + cx;

    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let u = x;
      for (let i = 0; i < 6; i++) {
        const err = sampleX(u) - x;
        if (Math.abs(err) < 1e-6) break;
        const dx = sampleDX(u);
        if (Math.abs(dx) < 1e-6) break;
        u -= err / dx;
      }
      return sampleY(clamp01(u));
    };
  }

  const easeOut = cubicBezier(0.22, 1, 0.36, 1);
  const easeIn = cubicBezier(0.4, 0, 1, 1);
  // Crisp spring overshoot (1.06 -> 1.00)
  const easeOvershoot = (t) => {
    const u = clamp01(t);
    if (u === 0) return 0;
    if (u === 1) return 1;
    const base = easeOut(u);
    const bump = Math.sin(u * Math.PI) * 0.075 * (1 - u * 0.25);
    return base + bump;
  };

  function formatMoney(val, decimals = 2) {
    return val.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function showOnlyShot(num) {
    for (let i = 1; i <= 6; i++) {
      $('shot-' + i).style.display = i === num ? 'block' : 'none';
    }
  }

  // Word-by-word staggered kinetic mask reveal (translateY(115%) -> 0%)
  function revealWords(prefix, indices, t, startT, dur = 0.42, stagger = 0.055) {
    indices.forEach((idx, order) => {
      const el = $(prefix + '-w' + idx);
      if (!el) return;
      const t0 = startT + order * stagger;
      const p = easeOut(norm(t, t0, t0 + dur));
      el.style.transform = \`translateY(\${lerp(115, 0, p).toFixed(2)}%)\`;
      el.style.opacity = clamp01(norm(t, t0, t0 + 0.14)).toFixed(4);
    });
  }

  function animateSymbolParts(prefix, p1, p2, p3, o1, o2, o3, distScale = 1.0) {
    const g1 = $(prefix + '-p1');
    const g2 = $(prefix + '-p2');
    const g3 = $(prefix + '-p3');

    if (CONCEPT === '1') {
      g1.style.transform = \`translate(\${lerp(140 * distScale, 0, p1).toFixed(2)}px, \${lerp(-180 * distScale, 0, p1).toFixed(2)}px) rotate(\${lerp(-45, 0, p1).toFixed(2)}deg)\`;
      g1.style.opacity = o1.toFixed(4);

      g2.style.transform = \`translate(\${lerp(160 * distScale, 0, p2).toFixed(2)}px, \${lerp(180 * distScale, 0, p2).toFixed(2)}px) rotate(\${lerp(-45, 0, p2).toFixed(2)}deg)\`;
      g2.style.opacity = o2.toFixed(4);

      g3.style.transform = \`translate(\${lerp(-220 * distScale, 0, p3).toFixed(2)}px, \${lerp(40 * distScale, 0, p3).toFixed(2)}px) rotate(\${lerp(-45, 0, p3).toFixed(2)}deg)\`;
      g3.style.opacity = o3.toFixed(4);
    } else if (CONCEPT === '2') {
      g1.style.transform = \`translateX(\${lerp(-220 * distScale, 0, p1).toFixed(2)}px) scale(\${lerp(0.84, 1, p1).toFixed(4)})\`;
      g1.style.opacity = o1.toFixed(4);

      g2.style.transform = \`translateX(\${lerp(260 * distScale, 0, p2).toFixed(2)}px) scale(\${lerp(0.72, 1, p2).toFixed(4)})\`;
      g2.style.opacity = o2.toFixed(4);
    } else {
      g1.style.transform = \`translate(0px, \${lerp(-300 * distScale, 0, p1).toFixed(2)}px)\`;
      g1.style.opacity = o1.toFixed(4);

      g2.style.transform = \`translate(\${lerp(300 * distScale, 0, p2).toFixed(2)}px, \${lerp(-220 * distScale, 0, p2).toFixed(2)}px)\`;
      g2.style.opacity = o2.toFixed(4);

      g3.style.transform = \`translate(\${lerp(240 * distScale, 0, p3).toFixed(2)}px, \${lerp(240 * distScale, 0, p3).toFixed(2)}px)\`;
      g3.style.opacity = o3.toFixed(4);
    }
  }

  window.renderFrame = function renderFrame(t) {
    // =========================================================
    // SHOT 1 · SYMBOL BUILD (0.00s - 3.00s) · #090A0F
    // =========================================================
    if (t < 3.0) {
      showOnlyShot(1);

      const p1 = easeOut(norm(t, 0.12, 0.90));
      const p2 = easeOut(norm(t, 0.18, 0.96));
      const p3 = easeOut(norm(t, 0.24, 1.02));

      animateSymbolParts(
        's1',
        p1,
        p2,
        p3,
        clamp01(norm(t, 0.12, 0.30)),
        clamp01(norm(t, 0.18, 0.36)),
        clamp01(norm(t, 0.24, 0.42)),
        1.0
      );

      // Stronger 1.06 -> 1.00 spring overshoot on symbol assembly lock
      const snapP = norm(t, 0.84, 1.56);
      const snapScale = 1 + Math.sin(snapP * Math.PI) * 0.06 * (1 - snapP * 0.25);
      $('s1-symbol-wrap').style.transform = \`scale(\${snapScale.toFixed(4)})\`;
      return;
    }

    // =========================================================
    // SHOT 2 · HOOK KINETIC TEXT (3.00s - 7.00s)
    // =========================================================
    if (t < 7.0) {
      showOnlyShot(2);
      const diag = Math.hypot(W, H) * 1.18;

      const pEm = easeOut(norm(t, 3.0, 3.36));
      const emSize = lerp(110, diag, pEm);
      const bgEm = $('s2-bg-emerald');
      bgEm.style.width = emSize.toFixed(1) + 'px';
      bgEm.style.height = emSize.toFixed(1) + 'px';
      bgEm.style.left = (W * 0.5 - emSize * 0.5).toFixed(1) + 'px';
      bgEm.style.top = (H * 0.5 - emSize * 0.5).toFixed(1) + 'px';

      const bgAm = $('s2-bg-amber');
      if (t >= 4.33) {
        const pAm = easeOut(norm(t, 4.33, 4.68));
        const amW = lerp(160, diag * 1.1, pAm);
        const amH = lerp(80, diag * 1.1, pAm);
        bgAm.style.display = 'block';
        bgAm.style.width = amW.toFixed(1) + 'px';
        bgAm.style.height = amH.toFixed(1) + 'px';
        bgAm.style.left = (W * 0.5 - amW * 0.5).toFixed(1) + 'px';
        bgAm.style.top = (H * 0.5 - amH * 0.5).toFixed(1) + 'px';
        bgAm.style.transform = \`rotate(\${lerp(45, 0, pAm).toFixed(2)}deg)\`;
      } else {
        bgAm.style.display = 'none';
      }

      const bgNv = $('s2-bg-navy');
      if (t >= 5.66) {
        const pNv = easeOut(norm(t, 5.66, 6.0));
        const nvW = lerp(88, W + 40, pNv);
        bgNv.style.display = 'block';
        bgNv.style.width = nvW.toFixed(1) + 'px';
        bgNv.style.height = H + 'px';
        bgNv.style.left = (W * 0.5 - nvW * 0.5).toFixed(1) + 'px';
        bgNv.style.top = '0px';
      } else {
        bgNv.style.display = 'none';
      }

      // Beat 1: Your stablecoins.
      const b1 = $('s2-beat-1');
      if (t < 4.33) {
        b1.style.display = 'flex';
        const icP = easeOut(norm(t, 3.04, 3.44));
        const floatY = Math.sin(t * 2.4) * 3.5;
        $('s2-icons-1').style.transform = \`translateY(\${(lerp(44, 0, icP) + floatY).toFixed(2)}px)\`;
        $('s2-icons-1').style.opacity = clamp01(norm(t, 3.04, 3.20)).toFixed(4);
        revealWords('s2b1', IS_V ? [0, 2] : [0, 1], t, 3.08, 0.42, 0.065);
      } else {
        b1.style.display = 'none';
      }

      // Beat 2: Your naira.
      const b2 = $('s2-beat-2');
      if (t >= 4.33 && t < 5.66) {
        b2.style.display = 'flex';
        const icP = easeOut(norm(t, 4.37, 4.77));
        const floatY = Math.sin(t * 2.4) * 3.5;
        $('s2-icons-2').style.transform = \`translateY(\${(lerp(44, 0, icP) + floatY).toFixed(2)}px)\`;
        $('s2-icons-2').style.opacity = clamp01(norm(t, 4.37, 4.53)).toFixed(4);
        revealWords('s2b2', IS_V ? [0, 2] : [0, 1], t, 4.41, 0.42, 0.065);
      } else {
        b2.style.display = 'none';
      }

      // Beat 3: Zero waiting. + Emblem snaps back
      const b3 = $('s2-beat-3');
      const emb = $('s2-emblem');
      if (t >= 5.66) {
        b3.style.display = 'flex';
        revealWords('s2b3', IS_V ? [0, 2] : [0, 1], t, 5.72, 0.42, 0.065);

        emb.style.display = 'flex';
        const e1 = easeOvershoot(norm(t, 5.86, 6.38));
        const e2 = easeOvershoot(norm(t, 5.92, 6.44));
        const e3 = easeOvershoot(norm(t, 5.98, 6.50));
        animateSymbolParts(
          's2',
          e1,
          e2,
          e3,
          clamp01(norm(t, 5.86, 6.04)),
          clamp01(norm(t, 5.92, 6.10)),
          clamp01(norm(t, 5.98, 6.16)),
          0.35
        );
        emb.style.opacity = clamp01(norm(t, 5.86, 6.06)).toFixed(4);
      } else {
        b3.style.display = 'none';
        emb.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 3 · DEPOSIT & DEPOSIT SHEET (7.00s - 13.00s) · #F8FAFC
    // 7.0s - 9.6s: dark-home.png + tabular counter
    // 9.25s: animated tap ring on Deposit button
    // 9.6s - 13.0s: dark-deposit-sheet.png slides/reveals inside phone
    // =========================================================
    if (t < 13.0) {
      showOnlyShot(3);

      const dollyP = norm(t, 7.0, 13.0);
      const dollyScale = lerp(1.0, 1.035, dollyP);
      $('s3-dolly').style.transform = \`scale(\${dollyScale.toFixed(5)})\`;

      // Phone rise + subtle 3D perspective & gentle floating levitation
      const phoneP = easeOut(norm(t, 7.0, 7.82));
      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : lerp(-7, -2.5, dollyP);
      let depTapScale = 1.0;
      if (t >= 9.22 && t < 9.56) {
        depTapScale = 1.0 - Math.sin(norm(t, 9.22, 9.56) * Math.PI) * 0.032;
      }
      $('s3-phone-col').style.transform = \`perspective(1400px) rotateY(\${rotY.toFixed(2)}deg) translateY(\${(lerp(170, 0, phoneP) + floatY).toFixed(2)}px) scale(\${depTapScale.toFixed(4)})\`;
      $('s3-phone-col').style.opacity = clamp01(norm(t, 7.0, 7.26)).toFixed(4);

      // Deposit button tap ring (9.20s -> 9.75s)
      const dRing = $('s3-dep-ring');
      const dDot = $('s3-dep-dot');
      if (t >= 9.20 && t < 9.78) {
        const rp = easeOut(norm(t, 9.20, 9.76));
        dRing.style.opacity = (1 - rp).toFixed(4);
        dRing.style.transform = \`scale(\${lerp(0.35, 1.55, rp).toFixed(3)})\`;
        dDot.style.opacity = (1 - norm(t, 9.20, 9.60)).toFixed(4);
        dDot.style.transform = \`scale(\${lerp(0.5, 1.05, rp).toFixed(3)})\`;
      } else {
        dRing.style.opacity = '0';
        dDot.style.opacity = '0';
      }

      // Deposit Bottom Sheet slide-up reveal (9.58s -> 10.18s)
      const depSheet = $('s3-deposit-sheet-overlay');
      if (t >= 9.58) {
        const sp = easeOut(norm(t, 9.58, 10.18));
        depSheet.style.opacity = clamp01(norm(t, 9.58, 9.78)).toFixed(4);
        depSheet.style.transform = \`translateY(\${lerp(28, 0, sp).toFixed(2)}%)\`;
      } else {
        depSheet.style.opacity = '0';
        depSheet.style.transform = 'translateY(28%)';
      }

      // Eyebrow & word-by-word kinetic headline
      const eyeP = easeOut(norm(t, 7.10, 7.66));
      $('s3-eyebrow').style.transform = \`translateY(\${lerp(32, 0, eyeP).toFixed(2)}px)\`;
      $('s3-eyebrow').style.opacity = clamp01(norm(t, 7.10, 7.30)).toFixed(4);

      revealWords('s3t', [0, 1, 3, 4, 5], t, 7.16, 0.40, 0.05);

      const tokP = easeOut(norm(t, 7.36, 7.96));
      const tokFloat = Math.sin(t * 2.2 + 0.8) * 2.5;
      $('s3-tokens').style.transform = \`translateY(\${(lerp(32, 0, tokP) + tokFloat).toFixed(2)}px)\`;
      $('s3-tokens').style.opacity = clamp01(norm(t, 7.36, 7.58)).toFixed(4);

      const c1P = easeOut(norm(t, 7.42, 8.04));
      $('s3-card-1').style.transform = \`translateY(\${lerp(52, 0, c1P).toFixed(2)}px)\`;
      $('s3-card-1').style.opacity = clamp01(norm(t, 7.42, 7.66)).toFixed(4);

      const c2P = easeOut(norm(t, 7.48, 8.10));
      $('s3-card-2').style.transform = \`translateY(\${lerp(52, 0, c2P).toFixed(2)}px)\`;
      $('s3-card-2').style.opacity = clamp01(norm(t, 7.48, 7.72)).toFixed(4);

      const c3P = easeOut(norm(t, 7.54, 8.16));
      $('s3-card-3').style.transform = \`translateY(\${lerp(52, 0, c3P).toFixed(2)}px)\`;
      $('s3-card-3').style.opacity = clamp01(norm(t, 7.54, 7.78)).toFixed(4);

      // Tabular counter: $0.00 -> $1,240.50 USDC (7.60s -> 9.45s)
      const countP = easeOut(norm(t, 7.6, 9.45));
      const usdc = 1240.5 * countP;
      const rateSteps = [1584.2, 1584.65, 1585.1, 1585.35, 1585.5];
      const rateIdx = Math.min(rateSteps.length - 1, Math.floor(norm(t, 7.8, 9.4) * rateSteps.length));
      const rate = rateSteps[rateIdx];
      const ngn = usdc * 1585.5;

      $('s3-usdc-val').innerHTML = \`$\${formatMoney(usdc)} <span class="hud-accent-emerald">USDC</span>\`;
      $('s3-rate-val').textContent = \`₦\${formatMoney(rate)}\`;
      $('s3-ngn-val').textContent = \`₦\${formatMoney(ngn)}\`;
      return;
    }

    // =========================================================
    // SHOT 4 · CONVERT & INSTANT SEND (13.00s - 19.00s) · #090A0F
    // =========================================================
    if (t < 19.0) {
      showOnlyShot(4);

      const flowLayer = $('s4-flow-layer');
      const pickerLayer = $('s4-picker-layer');
      const confirmCircle = $('s4-confirm-circle');
      const confirmLayer = $('s4-confirm-layer');

      // Phase 4A: Animated conversion flow bar with moving dots
      if (t < 13.80) {
        flowLayer.style.display = 'flex';
        pickerLayer.style.display = 'none';
        confirmCircle.style.display = 'none';
        confirmLayer.style.display = 'none';

        const p1 = easeOut(norm(t, 13.0, 13.34));
        const p2 = easeOut(norm(t, 13.08, 13.52));
        const p3 = easeOut(norm(t, 13.18, 13.56));
        const exitP = easeIn(norm(t, 13.58, 13.80));

        $('s4-pill-usd').style.transform = \`translateX(\${lerp(-200, 0, p1).toFixed(1)}px) scale(\${lerp(0.55, 1, p1).toFixed(3)})\`;
        $('s4-flow-bar').style.transform = \`scaleX(\${lerp(0.05, 1, p2).toFixed(3)})\`;
        $('s4-pill-ngn').style.transform = \`translateX(\${lerp(200, 0, p3).toFixed(1)}px) scale(\${lerp(0.55, 1, p3).toFixed(3)})\`;

        const pipeW = IS_V ? 210 : 400;
        const dBase = norm(t, 13.05, 13.75);
        $('s4-flow-d1').style.left = (((dBase * 1.4) % 1) * pipeW).toFixed(1) + 'px';
        $('s4-flow-d2').style.left = (((dBase * 1.4 + 0.33) % 1) * pipeW).toFixed(1) + 'px';
        $('s4-flow-d3').style.left = (((dBase * 1.4 + 0.66) % 1) * pipeW).toFixed(1) + 'px';

        flowLayer.style.transform = \`scale(\${lerp(1, 1.16, exitP).toFixed(3)})\`;
        return;
      }

      flowLayer.style.display = 'none';

      // Phase 4B: Bank Picker + GTBank Tap
      if (t < 16.76) {
        pickerLayer.style.display = 'flex';
        const pIn = easeOut(norm(t, 13.80, 14.34));
        const sIn = easeOut(norm(t, 13.98, 14.54));

        $('s4-badge').style.transform = \`translateY(\${lerp(32, 0, pIn).toFixed(1)}px)\`;
        $('s4-badge').style.opacity = clamp01(norm(t, 13.80, 14.0)).toFixed(4);
        revealWords('s4h', [0, 1, 2, 4, 5, 6], t, 13.84, 0.38, 0.045);

        $('s4-strip').style.transform = \`translateY(\${lerp(42, 0, sIn).toFixed(1)}px)\`;
        $('s4-strip').style.opacity = clamp01(norm(t, 13.98, 14.22)).toFixed(4);

        const phoneY = lerp(110, 0, pIn) + Math.sin(t * 2.2) * 4.5;
        let tapScale = 1.0;
        if (t >= 15.16 && t < 15.56) {
          tapScale = 1.0 - Math.sin(norm(t, 15.16, 15.56) * Math.PI) * 0.045;
        }
        const rotY = IS_V ? 0 : -3.5;
        $('s4-phone-wrap').style.transform = \`perspective(1400px) rotateY(\${rotY}deg) translateY(\${phoneY.toFixed(1)}px) scale(\${tapScale.toFixed(4)})\`;

        const hl = $('s4-tap-highlight');
        const ring = $('s4-tap-ring');
        const dot = $('s4-tap-dot');
        if (t >= 15.10) {
          const hlP = easeOut(norm(t, 15.10, 15.32));
          hl.style.opacity = hlP.toFixed(4);
          hl.style.transform = \`scale(\${lerp(1.06, 1.0, hlP).toFixed(4)})\`;

          const rP = easeOut(norm(t, 15.18, 15.92));
          ring.style.opacity = (t < 15.95 ? (1 - rP * 0.85) : 0).toFixed(4);
          ring.style.transform = \`scale(\${lerp(0.35, 1.65, rP).toFixed(4)})\`;

          const dP = norm(t, 15.18, 15.65);
          dot.style.opacity = (t < 15.70 ? (1 - dP * 0.7) : 0).toFixed(4);
          dot.style.transform = \`scale(\${lerp(0.4, 1.05, easeOut(dP)).toFixed(4)})\`;
        } else {
          hl.style.opacity = '0';
          ring.style.opacity = '0';
          dot.style.opacity = '0';
        }
      } else {
        pickerLayer.style.display = 'none';
      }

      if (t >= 16.40 && t < 16.76) {
        const expP = easeOut(norm(t, 16.40, 16.76));
        const maxD = Math.hypot(W, H) * 2.2;
        const d = lerp(40, maxD, expP);
        const cx = IS_V ? W * 0.36 : W * 0.74;
        const cy = IS_V ? H * 0.62 : H * 0.49;
        confirmCircle.style.display = 'block';
        confirmCircle.style.width = d.toFixed(1) + 'px';
        confirmCircle.style.height = d.toFixed(1) + 'px';
        confirmCircle.style.left = (cx - d * 0.5).toFixed(1) + 'px';
        confirmCircle.style.top = (cy - d * 0.5).toFixed(1) + 'px';
      } else {
        confirmCircle.style.display = 'none';
      }

      if (t >= 16.70) {
        confirmLayer.style.display = 'flex';
        // Stronger spring overshoot (1.06 -> 1.00) on checkmark circle
        const cPop = easeOvershoot(norm(t, 16.72, 17.20));
        $('s4-check-circle').style.transform = \`scale(\${lerp(0.35, 1.0, cPop).toFixed(4)})\`;
        $('s4-check-circle').style.opacity = clamp01(norm(t, 16.72, 16.86)).toFixed(4);

        const strokeP = easeOut(norm(t, 16.88, 17.42));
        $('s4-check-path').style.strokeDashoffset = (104 * (1 - strokeP)).toFixed(2);

        revealWords('s4c', [0, 1], t, 16.86, 0.42, 0.065);

        const t2 = easeOut(norm(t, 16.96, 17.44));
        $('s4-confirm-pill').style.transform = \`translateY(\${lerp(40, 0, t2).toFixed(1)}px)\`;
        $('s4-confirm-pill').style.opacity = clamp01(norm(t, 16.96, 17.16)).toFixed(4);

        const t3 = easeOut(norm(t, 17.04, 17.50));
        $('s4-confirm-meta').style.transform = \`translateY(\${lerp(28, 0, t3).toFixed(1)}px)\`;
        $('s4-confirm-meta').style.opacity = clamp01(norm(t, 17.04, 17.24)).toFixed(4);
      } else {
        confirmLayer.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 5 · FLEXIBILITY: 3 THEMES & 3 CHAINS (19.00s - 25.00s)
    // =========================================================
    if (t < 25.0) {
      showOnlyShot(5);

      const beatA = $('s5-beat-a');
      const beatB = $('s5-beat-b');
      const beatC = $('s5-beat-c');
      const tCirc = $('s5-trans-circle');
      const tBar = $('s5-trans-bar');

      tCirc.style.display = 'none';
      tBar.style.display = 'none';

      const isA = t < 21.0;
      const isB = t >= 21.0 && t < 23.0;
      const isC = t >= 23.0;

      beatA.style.display = isA ? 'flex' : 'none';
      beatB.style.display = isB ? 'flex' : 'none';
      beatC.style.display = isC ? 'flex' : 'none';

      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : -3.0;

      if (isA) {
        const pStep = easeOut(norm(t, 19.04, 19.44));
        const pPill = easeOut(norm(t, 19.16, 19.60));
        const pPhone = easeOut(norm(t, 19.0, 19.56));
        $('s5a-step').style.transform = \`translateY(\${lerp(26, 0, pStep).toFixed(1)}px)\`;
        $('s5a-step').style.opacity = clamp01(norm(t, 19.04, 19.18)).toFixed(4);
        revealWords('s5at', [0, 2], t, 19.08, 0.40, 0.06);
        $('s5a-pill').style.transform = \`translateY(\${lerp(34, 0, pPill).toFixed(1)}px)\`;
        $('s5a-pill').style.opacity = clamp01(norm(t, 19.16, 19.32)).toFixed(4);
        $('s5a-phone').style.transform = \`perspective(1400px) rotateY(\${rotY}deg) translateY(\${(lerp(80, 0, pPhone) + floatY).toFixed(1)}px)\`;

        if (t >= 20.76) {
          const tr = easeIn(norm(t, 20.76, 21.0));
          const maxD = Math.hypot(W, H) * 2.1;
          const d = lerp(60, maxD, tr);
          tCirc.style.display = 'block';
          tCirc.style.background = '#10B981';
          tCirc.style.width = d.toFixed(1) + 'px';
          tCirc.style.height = d.toFixed(1) + 'px';
          tCirc.style.left = (W * 0.5 - d * 0.5).toFixed(1) + 'px';
          tCirc.style.top = (H * 0.5 - d * 0.5).toFixed(1) + 'px';
        }
      } else if (isB) {
        const pStep = easeOut(norm(t, 21.04, 21.44));
        const pPill = easeOut(norm(t, 21.16, 21.60));
        const pPhone = easeOut(norm(t, 21.0, 21.48));
        $('s5b-step').style.transform = \`translateY(\${lerp(26, 0, pStep).toFixed(1)}px)\`;
        $('s5b-step').style.opacity = clamp01(norm(t, 21.04, 21.18)).toFixed(4);
        revealWords('s5bt', [0, 2], t, 21.08, 0.40, 0.06);
        $('s5b-pill').style.transform = \`translateY(\${lerp(34, 0, pPill).toFixed(1)}px)\`;
        $('s5b-pill').style.opacity = clamp01(norm(t, 21.16, 21.32)).toFixed(4);
        $('s5b-phone').style.transform = \`perspective(1400px) rotateY(\${rotY}deg) translateY(\${floatY.toFixed(1)}px) scale(\${lerp(0.95, 1.0, pPhone).toFixed(4)})\`;

        if (t >= 22.76) {
          const tr = easeIn(norm(t, 22.76, 23.0));
          const bw = lerp(90, W + 40, tr);
          tBar.style.display = 'block';
          tBar.style.background = '#090A0F';
          tBar.style.width = bw.toFixed(1) + 'px';
          tBar.style.height = H + 'px';
          tBar.style.left = (W * 0.5 - bw * 0.5).toFixed(1) + 'px';
          tBar.style.top = '0px';
        }
      } else if (isC) {
        const pStep = easeOut(norm(t, 23.04, 23.44));
        const pPill = easeOut(norm(t, 23.16, 23.60));
        const pPhone = easeOut(norm(t, 23.0, 23.48));
        $('s5c-step').style.transform = \`translateY(\${lerp(26, 0, pStep).toFixed(1)}px)\`;
        $('s5c-step').style.opacity = clamp01(norm(t, 23.04, 23.18)).toFixed(4);
        revealWords('s5ct', [0, 2], t, 23.08, 0.40, 0.06);
        $('s5c-pill').style.transform = \`translateY(\${lerp(34, 0, pPill).toFixed(1)}px)\`;
        $('s5c-pill').style.opacity = clamp01(norm(t, 23.16, 23.32)).toFixed(4);
        $('s5c-phone').style.transform = \`perspective(1400px) rotateY(\${rotY}deg) translateY(\${floatY.toFixed(1)}px) scale(\${lerp(0.95, 1.0, pPhone).toFixed(4)})\`;
      }
      return;
    }

    // =========================================================
    // SHOT 6 · OUTRO & 1.5s STILL HOLD (25.00s - 30.00s) · #090A0F
    // =========================================================
    showOnlyShot(6);
    const t6 = Math.min(t, 28.5);

    const rec = $('s6-recede-phone');
    if (t6 < 25.74) {
      rec.style.display = 'flex';
      const exP = easeIn(norm(t6, 25.0, 25.70));
      $('s6-phone-exit').style.transform = \`translateY(\${lerp(0, H * 0.72, exP).toFixed(1)}px) scale(\${lerp(1.0, 0.86, exP).toFixed(4)})\`;
      $('s6-phone-exit').style.opacity = (1 - exP).toFixed(4);
    } else {
      rec.style.display = 'none';
    }

    const s1 = easeOvershoot(norm(t6, 25.68, 26.36));
    const s2 = easeOvershoot(norm(t6, 25.74, 26.42));
    const s3 = easeOvershoot(norm(t6, 25.80, 26.48));

    animateSymbolParts(
      's6',
      s1,
      s2,
      s3,
      clamp01(norm(t6, 25.68, 25.86)),
      clamp01(norm(t6, 25.74, 25.92)),
      clamp01(norm(t6, 25.80, 25.98)),
      0.6
    );

    const wmP = easeOut(norm(t6, 26.48, 27.08));
    $('s6-wordmark').style.transform = \`translateY(\${lerp(30, 0, wmP).toFixed(1)}px)\`;
    $('s6-wordmark').style.opacity = clamp01(norm(t6, 26.48, 26.72)).toFixed(4);

    revealWords('s6t', IS_V ? [0, 1, 3, 4] : [0, 1, 2, 3], t6, 26.66, 0.44, 0.06);

    const ctP = easeOut(norm(t6, 26.94, 27.54));
    $('s6-cta').style.transform = \`translateY(\${lerp(28, 0, ctP).toFixed(1)}px)\`;
    $('s6-cta').style.opacity = clamp01(norm(t6, 26.94, 27.18)).toFixed(4);

    const bgP = easeOut(norm(t6, 27.08, 27.72));
    $('s6-badges').style.transform = \`translateY(\${lerp(34, 0, bgP).toFixed(1)}px)\`;
    $('s6-badges').style.opacity = clamp01(norm(t6, 27.08, 27.36)).toFixed(4);
  };
</script>
</body>
</html>`;

async function main() {
  console.log(
    `[KUDI Launch Film] CONCEPT=${CONCEPT} ASPECT=${ASPECT} (${WIDTH}x${HEIGHT} @ ${FPS}fps, ${TOTAL_FRAMES} frames, scale=${SCALE_FACTOR}) -> ${OUT_DIR}`
  );

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu-sandbox'],
  });

  const page = await browser.newPage({
    viewport: { width: BASE_W, height: BASE_H },
    deviceScaleFactor: SCALE_FACTOR,
  });

  await page.setContent(HTML, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);

  for (const { file, t } of PREVIEW_TIMES) {
    await page.evaluate((ts) => window.renderFrame(ts), t);
    const outPath = path.join(OUT_DIR, file);
    await page.screenshot({ path: outPath, type: 'png' });
    console.log(`[KUDI Launch Film] Saved preview concept-${CONCEPT}/${file} (t=${t.toFixed(2)}s)`);
  }

  if (PREVIEW_ONLY) {
    await browser.close();
    console.log(`[KUDI Launch Film] CONCEPT=${CONCEPT} ASPECT=${ASPECT} PREVIEW_ONLY=1 complete.`);
    return;
  }

  console.log(`[KUDI Launch Film] Encoding ${TOTAL_FRAMES} frames -> ${OUTPUT_WEBM}...`);
  const ffmpeg = spawn(
    FFMPEG_PATH,
    [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-r', String(FPS),
      '-i', 'pipe:0',
      '-c:v', 'libvpx',
      '-b:v', '6M',
      '-crf', '10',
      '-quality', 'good',
      '-cpu-used', '3',
      '-pix_fmt', 'yuv420p',
      '-f', 'webm',
      OUTPUT_WEBM,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'] }
  );

  let ffmpegStderr = '';
  ffmpeg.stderr.on('data', (chunk) => {
    ffmpegStderr += chunk.toString();
  });

  const ffmpegExit = new Promise((resolve, reject) => {
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}:\n${ffmpegStderr.slice(-1500)}`));
    });
  });

  const t0 = Date.now();
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    const t = i / FPS;
    await page.evaluate((ts) => window.renderFrame(ts), t);
    const jpgBuf = await page.screenshot({ type: 'jpeg', quality: 92 });

    if (!ffmpeg.stdin.write(jpgBuf)) {
      await new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));
    }

    if ((i + 1) % 72 === 0 || i === TOTAL_FRAMES - 1) {
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[KUDI Launch Film] C${CONCEPT} ${ASPECT} Frame ${i + 1}/${TOTAL_FRAMES} (t=${t.toFixed(2)}s) — ${elapsed}s elapsed`
      );
    }
  }

  ffmpeg.stdin.end();
  await ffmpegExit;
  await browser.close();

  const stat = fs.statSync(OUTPUT_WEBM);
  console.log(
    `[KUDI Launch Film] DONE! ${OUTPUT_WEBM} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`
  );
}

main().catch((err) => {
  console.error('[KUDI Launch Film] ERROR:', err);
  process.exit(1);
});
