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
const OUT_DIR =
  process.env.OUT_DIR || '/home/ahmadou/metropolis/brand-studio/motion-video-concept-1-40s';

const ASPECT = (process.env.ASPECT || '16x9').toLowerCase() === '9x16' ? '9x16' : '16x9';
const IS_VERTICAL = ASPECT === '9x16';

const BASE_W = IS_VERTICAL ? 1080 : 1920;
const BASE_H = IS_VERTICAL ? 1920 : 1080;

const WIDTH = Number(process.env.WIDTH || BASE_W);
const HEIGHT = Number(process.env.HEIGHT || BASE_H);
const FPS = Number(process.env.FPS || 24);
const DURATION = 40.0;
const TOTAL_FRAMES = Math.round(DURATION * FPS);
const PREVIEW_ONLY = process.env.PREVIEW_ONLY === '1';

const SCALE_FACTOR = WIDTH / BASE_W;
const OUTPUT_WEBM = path.join(OUT_DIR, `kudi-concept1-40s-${ASPECT}.webm`);

const PREVIEW_TIMES = IS_VERTICAL
  ? [
      { file: 'preview-9x16-shot-3.png', t: 13.2 },
      { file: 'preview-9x16-shot-4.png', t: 18.0 },
      { file: 'preview-9x16-shot-5.png', t: 23.72 },
      { file: 'preview-9x16-shot-7.png', t: 39.0 },
    ]
  : [
      { file: 'preview-16x9-shot-1.png', t: 2.4 },
      { file: 'preview-16x9-shot-2.png', t: 4.85 },
      { file: 'preview-16x9-shot-3.png', t: 13.2 },
      { file: 'preview-16x9-shot-4.png', t: 18.0 },
      { file: 'preview-16x9-shot-5.png', t: 26.2 },
      { file: 'preview-16x9-shot-6.png', t: 31.0 },
      { file: 'preview-16x9-shot-7.png', t: 39.0 },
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
  darkRates: loadDataUri(SCREENSHOTS_DIR, 'dark-rates.png'),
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

// Exact Concept 01 — Flowing Arcs SVG paths from brand-studio/logos/v2/concept-1-symbol.svg
const C1_ARC_EMERALD =
  'M 217.292 46.753 A 160 160 0 0 1 414.443 224.268 A 30 30 0 0 1 355.027 215.917 A 100 100 0 0 0 231.808 104.97 A 30 30 0 0 1 217.292 46.753 Z';
const C1_ARC_AMBER =
  'M 456.567 327.102 A 160 160 0 0 1 204.26 409.082 A 30 30 0 0 1 241.199 361.801 A 100 100 0 0 0 398.892 310.564 A 30 30 0 0 1 456.567 327.102 Z';
const C1_ARC_NAVY =
  'M 94.14 394.145 A 160 160 0 0 1 149.298 134.651 A 30 30 0 0 1 171.774 190.282 A 100 100 0 0 0 137.301 352.466 A 30 30 0 0 1 94.14 394.145 Z';

function flowingArcsSvg(idPrefix, darkBg = true, size = 320) {
  const neutralColor = darkBg ? '#FFFFFF' : '#0F172A';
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

function kineticWords(prefix, words, colorOverrides = {}) {
  return words
    .map((w, idx) => {
      if (w === '<br/>') return '<br/>';
      const style = colorOverrides[idx] ? `style="color:${colorOverrides[idx]};"` : '';
      return `<span class="k-mask"><span id="${prefix}-w${idx}" class="k-word" ${style}>${w}</span></span>`;
    })
    .join(' ');
}

// UNCLIPPED EXACT 390:844 FLAT PHONE MOCKUP (0% hidden pixels!)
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

const SCREEN_W = IS_VERTICAL ? 426 : 390;
const SCREEN_H = IS_VERTICAL ? 922 : 844;
const BEZEL_PAD = 12;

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

  /* UNCLIPPED EXACT 390:844 FLAT PHONE MOCKUP */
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
     SHOT 1 · FLOWING ARCS BUILD (0.00s - 4.00s) · #090A0F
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
    gap: ${IS_VERTICAL ? 42 : 34}px;
  }
  #s1-symbol-wrap {
    will-change: transform;
  }
  .s1-wordmark {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 78 : 68}px;
    letter-spacing: 0.24em;
    color: #FFFFFF;
    text-indent: 0.24em;
    will-change: transform, opacity;
  }

  /* =========================================================
     SHOT 2 · KINETIC HOOK (4.00s - 9.00s)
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
     SHOT 3 · DEPOSIT & QR SHEET (9.00s - 15.00s) · #F8FAFC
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
    font-size: 14px;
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
     SHOT 4 · NEW LIVE FX ENGINE (15.00s - 21.00s) · #111318
     ========================================================= */
  #shot-4 {
    background: #111318;
  }
  .s4-fx-stage {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '76px 56px 56px 56px' : '0 116px'};
    gap: ${IS_VERTICAL ? '32px' : '74px'};
  }
  .s4-fx-left {
    width: ${IS_VERTICAL ? '100%' : '820px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: ${IS_VERTICAL ? '18px' : '22px'};
  }
  .s4-live-pill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 999px;
    background: #13151E;
    border: 2px solid #10B981;
    color: #34D399;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 19 : 16}px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  #s4-live-dot {
    width: 12px;
    height: 12px;
    border-radius: 999px;
    background: #10B981;
  }
  .s4-fx-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 54 : 58}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
    color: #FFFFFF;
  }
  .s4-fx-grid {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .fx-card {
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.12);
    border-radius: 20px;
    padding: ${IS_VERTICAL ? '18px 22px' : '22px 26px'};
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    will-change: transform, opacity;
  }
  .fx-card-hero {
    grid-column: 1 / -1;
    background: #090A0F;
    border-color: rgba(16,185,129,0.55);
  }
  .fx-top-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .fx-pair {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 15px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #94A3B8;
  }
  .fx-sub {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 17 : 18}px;
    color: #34D399;
  }
  .fx-val {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 34 : 38}px;
    letter-spacing: -0.03em;
    color: #FFFFFF;
  }
  .fx-card-hero .fx-val {
    font-size: ${IS_VERTICAL ? 46 : 52}px;
    color: #FFFFFF;
  }
  .s4-fx-phone {
    position: relative;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    will-change: transform, opacity;
  }
  #s4-entry-bar {
    position: absolute;
    inset: 0;
    background: #111318;
    pointer-events: none;
    z-index: 30;
    display: none;
  }

  /* =========================================================
     SHOT 5 · CONVERT & INSTANT PAYOUT (21.00s - 28.00s)
     ========================================================= */
  #shot-5 {
    background: #090A0F;
  }
  #s5-flow-layer {
    position: absolute;
    inset: 0;
    background: #090A0F;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10;
  }
  .s5-flow-track {
    display: flex;
    align-items: center;
    gap: ${IS_VERTICAL ? 28 : 48}px;
  }
  .s5-currency-pill {
    width: ${IS_VERTICAL ? 172 : 200}px;
    height: ${IS_VERTICAL ? 172 : 200}px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
  }
  .s5-flow-pipe {
    position: relative;
    width: ${IS_VERTICAL ? 210 : 400}px;
    height: 24px;
    border-radius: 999px;
    background: #191C24;
    overflow: hidden;
  }
  .s5-flow-bar {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    background: #10B981;
    transform-origin: left center;
  }
  .s5-flow-dot {
    position: absolute;
    top: 4px;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    background: #FFFFFF;
  }

  #s5-picker-layer {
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
  .s5-copy {
    width: ${IS_VERTICAL ? '100%' : '800px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: 24px;
  }
  .s5-badge {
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
  .s5-headline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 62 : 64}px;
    line-height: 1.06;
    letter-spacing: -0.04em;
    color: #FFFFFF;
  }
  .s5-transfer-strip {
    display: inline-flex;
    align-items: center;
    gap: ${IS_VERTICAL ? 16 : 20}px;
    padding: ${IS_VERTICAL ? '18px 26px' : '20px 30px'};
    border-radius: 20px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.12);
  }
  .s5-pair {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }
  .stack-icons {
    display: inline-flex;
    align-items: center;
  }
  .stack-icons .tok-icon + .tok-icon {
    margin-left: -10px;
    border: 2px solid #13151E;
  }
  .s5-amt {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 30 : 34}px;
    letter-spacing: -0.03em;
    color: #FFFFFF;
  }
  .s5-arrow {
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

  #s5-tap-highlight {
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
  #s5-tap-ring {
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
  #s5-tap-dot {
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

  #s5-confirm-circle {
    position: absolute;
    border-radius: 999px;
    background: #10B981;
    pointer-events: none;
    z-index: 20;
  }
  #s5-confirm-layer {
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
  .s5-check-circle {
    width: ${IS_VERTICAL ? 184 : 164}px;
    height: ${IS_VERTICAL ? 184 : 164}px;
    border-radius: 999px;
    background: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .s5-confirm-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 86 : 98}px;
    letter-spacing: -0.04em;
    line-height: 1.02;
    color: #FFFFFF;
    text-align: center;
  }
  .s5-confirm-pill {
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
  .s5-confirm-meta {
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
     SHOT 6 · 3 THEMES & 3 CHAINS (28.00s - 34.00s)
     ========================================================= */
  #shot-6 {
    background: #F8FAFC;
  }
  .s6-beat {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '104px 64px 64px 64px' : '0 130px'};
    gap: ${IS_VERTICAL ? '44px' : '84px'};
  }
  .s6-info {
    width: ${IS_VERTICAL ? '100%' : '800px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: ${IS_VERTICAL ? '22px' : '24px'};
    z-index: 4;
  }
  .s6-step-row {
    display: inline-flex;
    align-items: center;
    gap: 14px;
  }
  .s6-step-num {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 21 : 19}px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  .s6-dots {
    display: flex;
    gap: 8px;
  }
  .s6-dot {
    width: 28px;
    height: 8px;
    border-radius: 999px;
  }
  .s6-theme-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 82 : 92}px;
    line-height: 1.02;
    letter-spacing: -0.04em;
  }
  .s6-chain-pill {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    padding: ${IS_VERTICAL ? '16px 32px 16px 20px' : '15px 30px 15px 18px'};
    border-radius: 999px;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 26 : 26}px;
    letter-spacing: -0.02em;
  }
  .s6-phone-anchor {
    position: relative;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    will-change: transform;
  }
  #s6-trans-circle {
    position: absolute;
    border-radius: 999px;
    pointer-events: none;
    z-index: 30;
    display: none;
  }
  #s6-trans-bar {
    position: absolute;
    pointer-events: none;
    z-index: 30;
    display: none;
  }

  /* =========================================================
     SHOT 7 · OUTRO & 2.0s STILL HOLD (34.00s - 40.00s) · #090A0F
     ========================================================= */
  #shot-7 {
    background: #090A0F;
  }
  #s7-recede-phone {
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
  .s7-lockup {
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
  .s7-brand-row {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: ${IS_VERTICAL ? 26 : 18}px;
  }
  .s7-wordmark {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 66 : 56}px;
    letter-spacing: 0.22em;
    color: #FFFFFF;
    text-indent: 0.22em;
  }
  .s7-tagline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 58 : 62}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
    color: #FFFFFF;
    text-align: center;
  }
  .s7-cta-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 24 : 22}px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #F59E0B;
    margin-top: 6px;
  }
  .s7-badges {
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
       SHOT 1 · FLOWING ARCS BUILD (0.00s - 4.00s) · #090A0F
       ======================================================= -->
  <section id="shot-1" class="shot">
    <div class="s1-center">
      <div id="s1-symbol-wrap">
        ${flowingArcsSvg('s1', true, IS_VERTICAL ? 430 : 350)}
      </div>
      <div id="s1-wordmark" class="s1-wordmark">KUDI</div>
    </div>
  </section>

  <!-- =======================================================
       SHOT 2 · KINETIC HOOK (4.00s - 9.00s)
       ======================================================= -->
  <section id="shot-2" class="shot">
    <div id="s2-bg-emerald" class="s2-shape-fill" style="background:#10B981;border-radius:999px;"></div>
    <div id="s2-bg-amber" class="s2-shape-fill" style="background:#F59E0B;border-radius:999px;"></div>
    <div id="s2-bg-navy" class="s2-shape-fill" style="background:#090A0F;"></div>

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

    <div id="s2-beat-3" class="s2-field">
      <div id="s2-text-3" class="s2-headline" style="color:#FFFFFF;">
        ${kineticWords('s2b3', IS_VERTICAL ? ['Zero', '<br/>', 'waiting.'] : ['Zero', 'waiting.'])}
      </div>
    </div>

    <div id="s2-emblem" class="s2-emblem-anchor">
      ${flowingArcsSvg('s2', true, IS_VERTICAL ? 128 : 104)}
    </div>
  </section>

  <!-- =======================================================
       SHOT 3 · DEPOSIT & QR SHEET (9.00s - 15.00s) · #F8FAFC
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
       SHOT 4 · NEW LIVE FX ENGINE (15.00s - 21.00s) · #111318
       ======================================================= -->
  <section id="shot-4" class="shot">
    <div id="s4-entry-bar"></div>
    <div class="s4-fx-stage">
      <div class="s4-fx-left">
        <div id="s4-live-pill" class="s4-live-pill">
          <span id="s4-live-dot"></span>
          <span>LIVE FX ENGINE</span>
        </div>
        <h2 id="s4-fx-title" class="s4-fx-title">
          ${kineticWords('s4fx', ['Live', 'market', 'rates.', '<br/>', 'Zero', 'hidden', 'spread.'], { 4: '#34D399', 5: '#34D399', 6: '#34D399' })}
        </h2>

        <div class="s4-fx-grid">
          <div id="s4-fx-card-1" class="fx-card fx-card-hero">
            <div class="fx-top-row">
              <span class="fx-pair">USD / NGN</span>
              <span class="fx-sub mono">₦1 = 0.000631 USD</span>
            </div>
            <span class="fx-val mono">₦1,585.50</span>
          </div>
          <div id="s4-fx-card-2" class="fx-card">
            <span class="fx-pair">EUR / NGN</span>
            <span class="fx-val mono">₦1,718.40</span>
          </div>
          <div id="s4-fx-card-3" class="fx-card">
            <span class="fx-pair">GBP / NGN</span>
            <span class="fx-val mono">₦2,012.80</span>
          </div>
        </div>
      </div>

      <div id="s4-fx-phone" class="s4-fx-phone">
        ${flatPhoneMarkup({
          id: 's4-rates-phone',
          imgSrc: IMAGES.darkRates,
          isLightScreen: false,
          darkBgFrame: true,
        })}
      </div>
    </div>
  </section>

  <!-- =======================================================
       SHOT 5 · CONVERT & INSTANT PAYOUT (21.00s - 28.00s)
       ======================================================= -->
  <section id="shot-5" class="shot">
    <div id="s5-flow-layer">
      <div class="s5-flow-track">
        <div id="s5-pill-usd" class="s5-currency-pill" style="background:#13151E;border:4px solid #10B981;">
          ${iconUsdc(IS_VERTICAL ? 74 : 84)}
          ${iconUsdt(IS_VERTICAL ? 74 : 84)}
        </div>
        <div class="s5-flow-pipe">
          <div id="s5-flow-bar" class="s5-flow-bar"></div>
          <div id="s5-flow-d1" class="s5-flow-dot"></div>
          <div id="s5-flow-d2" class="s5-flow-dot"></div>
          <div id="s5-flow-d3" class="s5-flow-dot"></div>
        </div>
        <div id="s5-pill-ngn" class="s5-currency-pill" style="background:#F59E0B;">
          ${iconNgnc(IS_VERTICAL ? 116 : 132)}
        </div>
      </div>
    </div>

    <div id="s5-picker-layer">
      <div class="s5-copy">
        <div id="s5-badge" class="s5-badge">
          <span>Convert &amp; Send</span>
        </div>
        <h2 id="s5-headline" class="s5-headline">
          ${kineticWords('s5h', ['Pick', 'any', 'bank.', '<br/>', 'Send', 'in', 'seconds.'])}
        </h2>
        <div id="s5-strip" class="s5-transfer-strip mono">
          <span class="s5-pair">
            <span class="stack-icons">${iconUsdc(36)}${iconUsdt(36)}</span>
            <span class="s5-amt">$45.00</span>
          </span>
          <span class="s5-arrow">→</span>
          <span class="s5-pair">
            ${iconNgnc(36)}
            <span class="s5-amt" style="color:#10B981;">₦71,347.50</span>
          </span>
        </div>
      </div>

      <div id="s5-phone-wrap" style="position:relative;">
        ${flatPhoneMarkup({
          id: 's5-phone',
          imgSrc: IMAGES.lightBankPicker,
          isLightScreen: true,
          darkBgFrame: true,
          extraInner: `
            <div id="s5-tap-highlight"></div>
            <div id="s5-tap-ring"></div>
            <div id="s5-tap-dot"></div>
          `,
        })}
      </div>
    </div>

    <div id="s5-confirm-circle"></div>

    <div id="s5-confirm-layer">
      <div id="s5-check-circle" class="s5-check-circle">
        <svg width="${IS_VERTICAL ? 94 : 84}" height="${IS_VERTICAL ? 94 : 84}" viewBox="0 0 96 96" fill="none">
          <path id="s5-check-path" d="M 20 50 L 40 70 L 76 28" stroke="#10B981" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="104" stroke-dashoffset="104"/>
        </svg>
      </div>
      <div id="s5-confirm-title" class="s5-confirm-title">
        ${kineticWords('s5c', ['Sent', 'instantly'])}
      </div>
      <div id="s5-confirm-pill" class="s5-confirm-pill mono">
        ${iconNgnc(IS_VERTICAL ? 46 : 50)}
        <span>₦71,347.50 to GTBank</span>
      </div>
      <div id="s5-confirm-meta" class="s5-confirm-meta">
        <span>NIP Instant Rail</span>
        <span>·</span>
        <span>Zero Waiting</span>
      </div>
    </div>
  </section>

  <!-- =======================================================
       SHOT 6 · 3 THEMES & 3 CHAINS (28.00s - 34.00s)
       ======================================================= -->
  <section id="shot-6" class="shot">
    <div id="s6-beat-a" class="s6-beat" style="background:#F8FAFC;">
      <div class="s6-info">
        <div id="s6a-step" class="s6-step-row">
          <span class="s6-step-num" style="color:#475569;">01 / 03</span>
          <div class="s6-dots">
            <span class="s6-dot" style="background:#10B981;"></span>
            <span class="s6-dot" style="background:#CBD5E1;"></span>
            <span class="s6-dot" style="background:#CBD5E1;"></span>
          </div>
        </div>
        <div id="s6a-title" class="s6-theme-title" style="color:#0F172A;">
          ${kineticWords('s6at', ['Light', '<br/>', 'Mode'])}
        </div>
        <div id="s6a-pill" class="s6-chain-pill" style="background:#090A0F;color:#FFFFFF;">
          <span class="stack-icons">${iconSolana(38)}${iconUsdc(38)}</span>
          <span>Solana USDC</span>
        </div>
      </div>
      <div id="s6a-phone" class="s6-phone-anchor">
        ${flatPhoneMarkup({ id: 's6-phone-a', imgSrc: IMAGES.lightHome, isLightScreen: true, darkBgFrame: false })}
      </div>
    </div>

    <div id="s6-beat-b" class="s6-beat" style="background:#10B981;">
      <div class="s6-info">
        <div id="s6b-step" class="s6-step-row">
          <span class="s6-step-num" style="color:#090A0F;">02 / 03</span>
          <div class="s6-dots">
            <span class="s6-dot" style="background:#090A0F;opacity:0.3;"></span>
            <span class="s6-dot" style="background:#FFFFFF;"></span>
            <span class="s6-dot" style="background:#090A0F;opacity:0.3;"></span>
          </div>
        </div>
        <div id="s6b-title" class="s6-theme-title" style="color:#FFFFFF;">
          ${kineticWords('s6bt', ['Emerald', '<br/>', 'Dark'])}
        </div>
        <div id="s6b-pill" class="s6-chain-pill" style="background:#090A0F;color:#FFFFFF;">
          <span class="stack-icons">${iconMonad(38)}${iconAusd(38)}</span>
          <span>Monad AUSD</span>
        </div>
      </div>
      <div id="s6b-phone" class="s6-phone-anchor">
        ${flatPhoneMarkup({ id: 's6-phone-b', imgSrc: IMAGES.emeraldDark, isLightScreen: false, darkBgFrame: false })}
      </div>
    </div>

    <div id="s6-beat-c" class="s6-beat" style="background:#090A0F;">
      <div class="s6-info">
        <div id="s6c-step" class="s6-step-row">
          <span class="s6-step-num" style="color:#94A3B8;">03 / 03</span>
          <div class="s6-dots">
            <span class="s6-dot" style="background:#191C24;"></span>
            <span class="s6-dot" style="background:#191C24;"></span>
            <span class="s6-dot" style="background:#818CF8;"></span>
          </div>
        </div>
        <div id="s6c-title" class="s6-theme-title" style="color:#FFFFFF;">
          ${kineticWords('s6ct', ['Indigo', '<br/>', 'Light'])}
        </div>
        <div id="s6c-pill" class="s6-chain-pill" style="background:#13151E;border:2px solid #818CF8;color:#FFFFFF;">
          ${iconNgnc(38)}
          <span>Instant NGN Rails</span>
        </div>
      </div>
      <div id="s6c-phone" class="s6-phone-anchor">
        ${flatPhoneMarkup({ id: 's6-phone-c', imgSrc: IMAGES.indigoLight, isLightScreen: true, darkBgFrame: true })}
      </div>
    </div>

    <div id="s6-trans-circle"></div>
    <div id="s6-trans-bar"></div>
  </section>

  <!-- =======================================================
       SHOT 7 · OUTRO & 2.0s STILL HOLD (34.00s - 40.00s) · #090A0F
       ======================================================= -->
  <section id="shot-7" class="shot">
    <div id="s7-recede-phone">
      <div class="s6-info" style="opacity:0;"></div>
      <div id="s7-phone-exit" class="s6-phone-anchor">
        ${flatPhoneMarkup({ id: 's7-phone', imgSrc: IMAGES.indigoLight, isLightScreen: true, darkBgFrame: true })}
      </div>
    </div>

    <div class="s7-lockup">
      <div class="s7-brand-row">
        <div id="s7-symbol-wrap">
          ${flowingArcsSvg('s7', true, IS_VERTICAL ? 290 : 230)}
        </div>
        <div id="s7-wordmark" class="s7-wordmark">KUDI</div>
      </div>

      <div id="s7-tagline" class="s7-tagline">
        ${
          IS_VERTICAL
            ? kineticWords('s7t', ['Hold', 'stablecoins.', '<br/>', 'Spend', 'naira.'], { 3: '#10B981', 4: '#10B981' })
            : kineticWords('s7t', ['Hold', 'stablecoins.', 'Spend', 'naira.'], { 2: '#10B981', 3: '#10B981' })
        }
      </div>

      <div id="s7-cta" class="s7-cta-label">COMING TO YOU SOON</div>

      <div id="s7-badges" class="s7-badges">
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
    for (let i = 1; i <= 7; i++) {
      $('shot-' + i).style.display = i === num ? 'block' : 'none';
    }
  }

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

  function animateFlowingArcs(prefix, p1, p2, p3, o1, o2, o3, distScale = 1.0) {
    const g1 = $(prefix + '-p1');
    const g2 = $(prefix + '-p2');
    const g3 = $(prefix + '-p3');

    g1.style.transform = \`translate(\${lerp(140 * distScale, 0, p1).toFixed(2)}px, \${lerp(-180 * distScale, 0, p1).toFixed(2)}px) rotate(\${lerp(-42, 0, p1).toFixed(2)}deg)\`;
    g1.style.opacity = o1.toFixed(4);

    g2.style.transform = \`translate(\${lerp(160 * distScale, 0, p2).toFixed(2)}px, \${lerp(180 * distScale, 0, p2).toFixed(2)}px) rotate(\${lerp(-42, 0, p2).toFixed(2)}deg)\`;
    g2.style.opacity = o2.toFixed(4);

    g3.style.transform = \`translate(\${lerp(-220 * distScale, 0, p3).toFixed(2)}px, \${lerp(40 * distScale, 0, p3).toFixed(2)}px) rotate(\${lerp(-42, 0, p3).toFixed(2)}deg)\`;
    g3.style.opacity = o3.toFixed(4);
  }

  window.renderFrame = function renderFrame(t) {
    // =========================================================
    // SHOT 1 · FLOWING ARCS BUILD (0.00s - 4.00s) · #090A0F
    // =========================================================
    if (t < 4.0) {
      showOnlyShot(1);

      const p1 = easeOut(norm(t, 0.15, 0.95));
      const p2 = easeOut(norm(t, 0.215, 1.015));
      const p3 = easeOut(norm(t, 0.28, 1.08));

      animateFlowingArcs(
        's1',
        p1,
        p2,
        p3,
        clamp01(norm(t, 0.15, 0.35)),
        clamp01(norm(t, 0.215, 0.415)),
        clamp01(norm(t, 0.28, 0.48)),
        1.0
      );

      const snapP = norm(t, 0.90, 1.65);
      const snapScale = 1 + Math.sin(snapP * Math.PI) * 0.06 * (1 - snapP * 0.25);
      $('s1-symbol-wrap').style.transform = \`scale(\${snapScale.toFixed(4)})\`;

      const wmP = easeOut(norm(t, 1.25, 1.95));
      $('s1-wordmark').style.transform = \`translateY(\${lerp(36, 0, wmP).toFixed(1)}px)\`;
      $('s1-wordmark').style.opacity = clamp01(norm(t, 1.25, 1.55)).toFixed(4);
      return;
    }

    // =========================================================
    // SHOT 2 · KINETIC HOOK (4.00s - 9.00s)
    // =========================================================
    if (t < 9.0) {
      showOnlyShot(2);
      const diag = Math.hypot(W, H) * 1.18;

      const pEm = easeOut(norm(t, 4.0, 4.38));
      const emSize = lerp(110, diag, pEm);
      const bgEm = $('s2-bg-emerald');
      bgEm.style.width = emSize.toFixed(1) + 'px';
      bgEm.style.height = emSize.toFixed(1) + 'px';
      bgEm.style.left = (W * 0.5 - emSize * 0.5).toFixed(1) + 'px';
      bgEm.style.top = (H * 0.5 - emSize * 0.5).toFixed(1) + 'px';

      const bgAm = $('s2-bg-amber');
      if (t >= 5.7) {
        const pAm = easeOut(norm(t, 5.7, 6.08));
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
      if (t >= 7.3) {
        const pNv = easeOut(norm(t, 7.3, 7.68));
        const nvW = lerp(88, W + 40, pNv);
        bgNv.style.display = 'block';
        bgNv.style.width = nvW.toFixed(1) + 'px';
        bgNv.style.height = H + 'px';
        bgNv.style.left = (W * 0.5 - nvW * 0.5).toFixed(1) + 'px';
        bgNv.style.top = '0px';
      } else {
        bgNv.style.display = 'none';
      }

      const b1 = $('s2-beat-1');
      if (t < 5.7) {
        b1.style.display = 'flex';
        const icP = easeOut(norm(t, 4.04, 4.44));
        const floatY = Math.sin(t * 2.4) * 3.5;
        $('s2-icons-1').style.transform = \`translateY(\${(lerp(44, 0, icP) + floatY).toFixed(2)}px)\`;
        $('s2-icons-1').style.opacity = clamp01(norm(t, 4.04, 4.20)).toFixed(4);
        revealWords('s2b1', IS_V ? [0, 2] : [0, 1], t, 4.10, 0.42, 0.065);
      } else {
        b1.style.display = 'none';
      }

      const b2 = $('s2-beat-2');
      if (t >= 5.7 && t < 7.3) {
        b2.style.display = 'flex';
        const icP = easeOut(norm(t, 5.74, 6.14));
        const floatY = Math.sin(t * 2.4) * 3.5;
        $('s2-icons-2').style.transform = \`translateY(\${(lerp(44, 0, icP) + floatY).toFixed(2)}px)\`;
        $('s2-icons-2').style.opacity = clamp01(norm(t, 5.74, 5.90)).toFixed(4);
        revealWords('s2b2', IS_V ? [0, 2] : [0, 1], t, 5.80, 0.42, 0.065);
      } else {
        b2.style.display = 'none';
      }

      const b3 = $('s2-beat-3');
      const emb = $('s2-emblem');
      if (t >= 7.3) {
        b3.style.display = 'flex';
        revealWords('s2b3', IS_V ? [0, 2] : [0, 1], t, 7.38, 0.42, 0.065);

        emb.style.display = 'flex';
        const e1 = easeOvershoot(norm(t, 7.56, 8.10));
        const e2 = easeOvershoot(norm(t, 7.625, 8.165));
        const e3 = easeOvershoot(norm(t, 7.69, 8.23));
        animateFlowingArcs(
          's2',
          e1,
          e2,
          e3,
          clamp01(norm(t, 7.56, 7.74)),
          clamp01(norm(t, 7.625, 7.805)),
          clamp01(norm(t, 7.69, 7.87)),
          0.35
        );
        emb.style.opacity = clamp01(norm(t, 7.56, 7.76)).toFixed(4);
      } else {
        b3.style.display = 'none';
        emb.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 3 · DEPOSIT & QR SHEET (9.00s - 15.00s) · #F8FAFC
    // 9.0s - 11.6s: dark-home.png + tabular counter
    // 11.30s: tap Deposit -> 11.6s - 15.0s: dark-deposit-sheet.png
    // =========================================================
    if (t < 15.0) {
      showOnlyShot(3);

      const dollyP = norm(t, 9.0, 15.0);
      const dollyScale = lerp(1.0, 1.038, dollyP);
      $('s3-dolly').style.transform = \`scale(\${dollyScale.toFixed(5)})\`;

      const phoneP = easeOut(norm(t, 9.0, 9.82));
      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : lerp(-7, -2.5, dollyP);
      let depTapScale = 1.0;
      if (t >= 11.24 && t < 11.58) {
        depTapScale = 1.0 - Math.sin(norm(t, 11.24, 11.58) * Math.PI) * 0.032;
      }
      $('s3-phone-col').style.transform = \`perspective(1400px) rotateY(\${rotY.toFixed(2)}deg) translateY(\${(lerp(170, 0, phoneP) + floatY).toFixed(2)}px) scale(\${depTapScale.toFixed(4)})\`;
      $('s3-phone-col').style.opacity = clamp01(norm(t, 9.0, 9.26)).toFixed(4);

      const dRing = $('s3-dep-ring');
      const dDot = $('s3-dep-dot');
      if (t >= 11.22 && t < 11.80) {
        const rp = easeOut(norm(t, 11.22, 11.78));
        dRing.style.opacity = (1 - rp).toFixed(4);
        dRing.style.transform = \`scale(\${lerp(0.35, 1.55, rp).toFixed(3)})\`;
        dDot.style.opacity = (1 - norm(t, 11.22, 11.62)).toFixed(4);
        dDot.style.transform = \`scale(\${lerp(0.5, 1.05, rp).toFixed(3)})\`;
      } else {
        dRing.style.opacity = '0';
        dDot.style.opacity = '0';
      }

      const depSheet = $('s3-deposit-sheet-overlay');
      if (t >= 11.60) {
        const sp = easeOut(norm(t, 11.60, 12.20));
        depSheet.style.opacity = clamp01(norm(t, 11.60, 11.80)).toFixed(4);
        depSheet.style.transform = \`translateY(\${lerp(28, 0, sp).toFixed(2)}%)\`;
      } else {
        depSheet.style.opacity = '0';
        depSheet.style.transform = 'translateY(28%)';
      }

      const eyeP = easeOut(norm(t, 9.10, 9.66));
      $('s3-eyebrow').style.transform = \`translateY(\${lerp(32, 0, eyeP).toFixed(2)}px)\`;
      $('s3-eyebrow').style.opacity = clamp01(norm(t, 9.10, 9.30)).toFixed(4);

      revealWords('s3t', [0, 1, 3, 4, 5], t, 9.16, 0.40, 0.05);

      const tokP = easeOut(norm(t, 9.36, 9.96));
      const tokFloat = Math.sin(t * 2.2 + 0.8) * 2.5;
      $('s3-tokens').style.transform = \`translateY(\${(lerp(32, 0, tokP) + tokFloat).toFixed(2)}px)\`;
      $('s3-tokens').style.opacity = clamp01(norm(t, 9.36, 9.58)).toFixed(4);

      const c1P = easeOut(norm(t, 9.42, 10.04));
      $('s3-card-1').style.transform = \`translateY(\${lerp(52, 0, c1P).toFixed(2)}px)\`;
      $('s3-card-1').style.opacity = clamp01(norm(t, 9.42, 9.66)).toFixed(4);

      const c2P = easeOut(norm(t, 9.48, 10.10));
      $('s3-card-2').style.transform = \`translateY(\${lerp(52, 0, c2P).toFixed(2)}px)\`;
      $('s3-card-2').style.opacity = clamp01(norm(t, 9.48, 9.72)).toFixed(4);

      const c3P = easeOut(norm(t, 9.54, 10.16));
      $('s3-card-3').style.transform = \`translateY(\${lerp(52, 0, c3P).toFixed(2)}px)\`;
      $('s3-card-3').style.opacity = clamp01(norm(t, 9.54, 9.78)).toFixed(4);

      const countP = easeOut(norm(t, 9.55, 11.40));
      const usdc = 1240.5 * countP;
      const rateSteps = [1584.2, 1584.65, 1585.1, 1585.35, 1585.5];
      const rateIdx = Math.min(rateSteps.length - 1, Math.floor(norm(t, 9.7, 11.3) * rateSteps.length));
      const rate = rateSteps[rateIdx];
      const ngn = usdc * 1585.5;

      $('s3-usdc-val').innerHTML = \`$\${formatMoney(usdc)} <span class="hud-accent-emerald">USDC</span>\`;
      $('s3-rate-val').textContent = \`₦\${formatMoney(rate)}\`;
      $('s3-ngn-val').textContent = \`₦\${formatMoney(ngn)}\`;
      return;
    }

    // =========================================================
    // SHOT 4 · NEW LIVE FX ENGINE (15.00s - 21.00s) · #111318
    // =========================================================
    if (t < 21.0) {
      showOnlyShot(4);

      // Geometric dark-bar match-cut reveal (15.00s -> 15.26s)
      const entryBar = $('s4-entry-bar');
      if (t < 15.26) {
        const ep = easeOut(norm(t, 15.0, 15.26));
        entryBar.style.display = 'block';
        entryBar.style.transform = \`translateX(\${lerp(0, W, ep).toFixed(1)}px)\`;
      } else {
        entryBar.style.display = 'none';
      }

      const lpP = easeOut(norm(t, 15.10, 15.65));
      $('s4-live-pill').style.transform = \`translateY(\${lerp(28, 0, lpP).toFixed(1)}px)\`;
      $('s4-live-pill').style.opacity = clamp01(norm(t, 15.10, 15.30)).toFixed(4);

      // Pulsing LIVE emerald dot
      const pulse = 0.55 + 0.45 * Math.sin(t * 5.2);
      $('s4-live-dot').style.opacity = pulse.toFixed(3);
      $('s4-live-dot').style.transform = \`scale(\${lerp(0.85, 1.15, pulse).toFixed(3)})\`;

      revealWords('s4fx', [0, 1, 2, 4, 5, 6], t, 15.16, 0.40, 0.05);

      // Subtle rate-refresh micro-pop at 17.2s and 19.4s
      const tick1 = Math.sin(norm(t, 17.15, 17.45) * Math.PI) * 0.02;
      const tick2 = Math.sin(norm(t, 19.35, 19.65) * Math.PI) * 0.02;
      const fxPop = 1 + tick1 + tick2;

      const fc1 = easeOut(norm(t, 15.36, 15.96));
      $('s4-fx-card-1').style.transform = \`translateY(\${lerp(48, 0, fc1).toFixed(1)}px) scale(\${fxPop.toFixed(4)})\`;
      $('s4-fx-card-1').style.opacity = clamp01(norm(t, 15.36, 15.60)).toFixed(4);

      const fc2 = easeOut(norm(t, 15.44, 16.04));
      $('s4-fx-card-2').style.transform = \`translateY(\${lerp(48, 0, fc2).toFixed(1)}px)\`;
      $('s4-fx-card-2').style.opacity = clamp01(norm(t, 15.44, 15.68)).toFixed(4);

      const fc3 = easeOut(norm(t, 15.52, 16.12));
      $('s4-fx-card-3').style.transform = \`translateY(\${lerp(48, 0, fc3).toFixed(1)}px)\`;
      $('s4-fx-card-3').style.opacity = clamp01(norm(t, 15.52, 15.76)).toFixed(4);

      const phP = easeOut(norm(t, 15.05, 15.80));
      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : lerp(-6, -2.5, norm(t, 15.0, 21.0));
      $('s4-fx-phone').style.transform = \`perspective(1400px) rotateY(\${rotY.toFixed(2)}deg) translateY(\${(lerp(130, 0, phP) + floatY).toFixed(1)}px)\`;
      $('s4-fx-phone').style.opacity = clamp01(norm(t, 15.05, 15.30)).toFixed(4);
      return;
    }

    // =========================================================
    // SHOT 5 · CONVERT & INSTANT PAYOUT (21.00s - 28.00s)
    // =========================================================
    if (t < 28.0) {
      showOnlyShot(5);

      const flowLayer = $('s5-flow-layer');
      const pickerLayer = $('s5-picker-layer');
      const confirmCircle = $('s5-confirm-circle');
      const confirmLayer = $('s5-confirm-layer');

      // Phase 5A: 21.00s -> 21.85s
      if (t < 21.85) {
        flowLayer.style.display = 'flex';
        pickerLayer.style.display = 'none';
        confirmCircle.style.display = 'none';
        confirmLayer.style.display = 'none';

        const p1 = easeOut(norm(t, 21.0, 21.36));
        const p2 = easeOut(norm(t, 21.08, 21.54));
        const p3 = easeOut(norm(t, 21.18, 21.58));
        const exitP = easeIn(norm(t, 21.62, 21.85));

        $('s5-pill-usd').style.transform = \`translateX(\${lerp(-200, 0, p1).toFixed(1)}px) scale(\${lerp(0.55, 1, p1).toFixed(3)})\`;
        $('s5-flow-bar').style.transform = \`scaleX(\${lerp(0.05, 1, p2).toFixed(3)})\`;
        $('s5-pill-ngn').style.transform = \`translateX(\${lerp(200, 0, p3).toFixed(1)}px) scale(\${lerp(0.55, 1, p3).toFixed(3)})\`;

        const pipeW = IS_V ? 210 : 400;
        const dBase = norm(t, 21.05, 21.80);
        $('s5-flow-d1').style.left = (((dBase * 1.4) % 1) * pipeW).toFixed(1) + 'px';
        $('s5-flow-d2').style.left = (((dBase * 1.4 + 0.33) % 1) * pipeW).toFixed(1) + 'px';
        $('s5-flow-d3').style.left = (((dBase * 1.4 + 0.66) % 1) * pipeW).toFixed(1) + 'px';

        flowLayer.style.transform = \`scale(\${lerp(1, 1.16, exitP).toFixed(3)})\`;
        return;
      }

      flowLayer.style.display = 'none';

      // Phase 5B: 21.85s -> 25.16s (GTBank tap at 23.60s)
      if (t < 25.16) {
        pickerLayer.style.display = 'flex';
        const pIn = easeOut(norm(t, 21.85, 22.40));
        const sIn = easeOut(norm(t, 22.04, 22.60));

        $('s5-badge').style.transform = \`translateY(\${lerp(32, 0, pIn).toFixed(1)}px)\`;
        $('s5-badge').style.opacity = clamp01(norm(t, 21.85, 22.05)).toFixed(4);
        revealWords('s5h', [0, 1, 2, 4, 5, 6], t, 21.90, 0.38, 0.045);

        $('s5-strip').style.transform = \`translateY(\${lerp(42, 0, sIn).toFixed(1)}px)\`;
        $('s5-strip').style.opacity = clamp01(norm(t, 22.04, 22.28)).toFixed(4);

        const phoneY = lerp(110, 0, pIn) + Math.sin(t * 2.2) * 4.5;
        let tapScale = 1.0;
        if (t >= 23.56 && t < 23.96) {
          tapScale = 1.0 - Math.sin(norm(t, 23.56, 23.96) * Math.PI) * 0.045;
        }
        const rotY = IS_V ? 0 : -3.5;
        $('s5-phone-wrap').style.transform = \`perspective(1400px) rotateY(\${rotY}deg) translateY(\${phoneY.toFixed(1)}px) scale(\${tapScale.toFixed(4)})\`;

        const hl = $('s5-tap-highlight');
        const ring = $('s5-tap-ring');
        const dot = $('s5-tap-dot');
        if (t >= 23.50) {
          const hlP = easeOut(norm(t, 23.50, 23.72));
          hl.style.opacity = hlP.toFixed(4);
          hl.style.transform = \`scale(\${lerp(1.06, 1.0, hlP).toFixed(4)})\`;

          const rP = easeOut(norm(t, 23.58, 24.32));
          ring.style.opacity = (t < 24.35 ? (1 - rP * 0.85) : 0).toFixed(4);
          ring.style.transform = \`scale(\${lerp(0.35, 1.65, rP).toFixed(4)})\`;

          const dP = norm(t, 23.58, 24.05);
          dot.style.opacity = (t < 24.10 ? (1 - dP * 0.7) : 0).toFixed(4);
          dot.style.transform = \`scale(\${lerp(0.4, 1.05, easeOut(dP)).toFixed(4)})\`;
        } else {
          hl.style.opacity = '0';
          ring.style.opacity = '0';
          dot.style.opacity = '0';
        }
      } else {
        pickerLayer.style.display = 'none';
      }

      if (t >= 24.80 && t < 25.16) {
        const expP = easeOut(norm(t, 24.80, 25.16));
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

      // Phase 5C: Flat Emerald Confirmation (25.10s -> 28.00s)
      if (t >= 25.10) {
        confirmLayer.style.display = 'flex';
        const cPop = easeOvershoot(norm(t, 25.12, 25.60));
        $('s5-check-circle').style.transform = \`scale(\${lerp(0.35, 1.0, cPop).toFixed(4)})\`;
        $('s5-check-circle').style.opacity = clamp01(norm(t, 25.12, 25.26)).toFixed(4);

        const strokeP = easeOut(norm(t, 25.28, 25.82));
        $('s5-check-path').style.strokeDashoffset = (104 * (1 - strokeP)).toFixed(2);

        revealWords('s5c', [0, 1], t, 25.26, 0.42, 0.065);

        const t2 = easeOut(norm(t, 25.36, 25.84));
        $('s5-confirm-pill').style.transform = \`translateY(\${lerp(40, 0, t2).toFixed(1)}px)\`;
        $('s5-confirm-pill').style.opacity = clamp01(norm(t, 25.36, 25.56)).toFixed(4);

        const t3 = easeOut(norm(t, 25.44, 25.90));
        $('s5-confirm-meta').style.transform = \`translateY(\${lerp(28, 0, t3).toFixed(1)}px)\`;
        $('s5-confirm-meta').style.opacity = clamp01(norm(t, 25.44, 25.64)).toFixed(4);
      } else {
        confirmLayer.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 6 · 3 THEMES & 3 CHAINS (28.00s - 34.00s)
    // =========================================================
    if (t < 34.0) {
      showOnlyShot(6);

      const beatA = $('s6-beat-a');
      const beatB = $('s6-beat-b');
      const beatC = $('s6-beat-c');
      const tCirc = $('s6-trans-circle');
      const tBar = $('s6-trans-bar');

      tCirc.style.display = 'none';
      tBar.style.display = 'none';

      const isA = t < 30.0;
      const isB = t >= 30.0 && t < 32.0;
      const isC = t >= 32.0;

      beatA.style.display = isA ? 'flex' : 'none';
      beatB.style.display = isB ? 'flex' : 'none';
      beatC.style.display = isC ? 'flex' : 'none';

      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : -3.0;

      if (isA) {
        const pStep = easeOut(norm(t, 28.04, 28.44));
        const pPill = easeOut(norm(t, 28.16, 28.60));
        const pPhone = easeOut(norm(t, 28.0, 28.56));
        $('s6a-step').style.transform = \`translateY(\${lerp(26, 0, pStep).toFixed(1)}px)\`;
        $('s6a-step').style.opacity = clamp01(norm(t, 28.04, 28.18)).toFixed(4);
        revealWords('s6at', [0, 2], t, 28.08, 0.40, 0.06);
        $('s6a-pill').style.transform = \`translateY(\${lerp(34, 0, pPill).toFixed(1)}px)\`;
        $('s6a-pill').style.opacity = clamp01(norm(t, 28.16, 28.32)).toFixed(4);
        $('s6a-phone').style.transform = \`perspective(1400px) rotateY(\${rotY}deg) translateY(\${(lerp(80, 0, pPhone) + floatY).toFixed(1)}px)\`;

        if (t >= 29.76) {
          const tr = easeIn(norm(t, 29.76, 30.0));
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
        const pStep = easeOut(norm(t, 30.04, 30.44));
        const pPill = easeOut(norm(t, 30.16, 30.60));
        const pPhone = easeOut(norm(t, 30.0, 30.48));
        $('s6b-step').style.transform = \`translateY(\${lerp(26, 0, pStep).toFixed(1)}px)\`;
        $('s6b-step').style.opacity = clamp01(norm(t, 30.04, 30.18)).toFixed(4);
        revealWords('s6bt', [0, 2], t, 30.08, 0.40, 0.06);
        $('s6b-pill').style.transform = \`translateY(\${lerp(34, 0, pPill).toFixed(1)}px)\`;
        $('s6b-pill').style.opacity = clamp01(norm(t, 30.16, 30.32)).toFixed(4);
        $('s6b-phone').style.transform = \`perspective(1400px) rotateY(\${rotY}deg) translateY(\${floatY.toFixed(1)}px) scale(\${lerp(0.95, 1.0, pPhone).toFixed(4)})\`;

        if (t >= 31.76) {
          const tr = easeIn(norm(t, 31.76, 32.0));
          const bw = lerp(90, W + 40, tr);
          tBar.style.display = 'block';
          tBar.style.background = '#090A0F';
          tBar.style.width = bw.toFixed(1) + 'px';
          tBar.style.height = H + 'px';
          tBar.style.left = (W * 0.5 - bw * 0.5).toFixed(1) + 'px';
          tBar.style.top = '0px';
        }
      } else if (isC) {
        const pStep = easeOut(norm(t, 32.04, 32.44));
        const pPill = easeOut(norm(t, 32.16, 32.60));
        const pPhone = easeOut(norm(t, 32.0, 32.48));
        $('s6c-step').style.transform = \`translateY(\${lerp(26, 0, pStep).toFixed(1)}px)\`;
        $('s6c-step').style.opacity = clamp01(norm(t, 32.04, 32.18)).toFixed(4);
        revealWords('s6ct', [0, 2], t, 32.08, 0.40, 0.06);
        $('s6c-pill').style.transform = \`translateY(\${lerp(34, 0, pPill).toFixed(1)}px)\`;
        $('s6c-pill').style.opacity = clamp01(norm(t, 32.16, 32.32)).toFixed(4);
        $('s6c-phone').style.transform = \`perspective(1400px) rotateY(\${rotY}deg) translateY(\${floatY.toFixed(1)}px) scale(\${lerp(0.95, 1.0, pPhone).toFixed(4)})\`;
      }
      return;
    }

    // =========================================================
    // SHOT 7 · OUTRO & 2.0s STILL HOLD (34.00s - 40.00s) · #090A0F
    // =========================================================
    showOnlyShot(7);
    const t7 = Math.min(t, 38.0); // Final 2.0s (38.00s - 40.00s) held 100% still

    const rec = $('s7-recede-phone');
    if (t7 < 34.84) {
      rec.style.display = 'flex';
      const exP = easeIn(norm(t7, 34.0, 34.80));
      $('s7-phone-exit').style.transform = \`translateY(\${lerp(0, H * 0.72, exP).toFixed(1)}px) scale(\${lerp(1.0, 0.86, exP).toFixed(4)})\`;
      $('s7-phone-exit').style.opacity = (1 - exP).toFixed(4);
    } else {
      rec.style.display = 'none';
    }

    const s1 = easeOvershoot(norm(t7, 34.80, 35.56));
    const s2 = easeOvershoot(norm(t7, 34.865, 35.625));
    const s3 = easeOvershoot(norm(t7, 34.93, 35.69));

    animateFlowingArcs(
      's7',
      s1,
      s2,
      s3,
      clamp01(norm(t7, 34.80, 35.00)),
      clamp01(norm(t7, 34.865, 35.065)),
      clamp01(norm(t7, 34.93, 35.13)),
      0.6
    );

    const wmP = easeOut(norm(t7, 35.75, 36.35));
    $('s7-wordmark').style.transform = \`translateY(\${lerp(30, 0, wmP).toFixed(1)}px)\`;
    $('s7-wordmark').style.opacity = clamp01(norm(t7, 35.75, 36.00)).toFixed(4);

    revealWords('s7t', IS_V ? [0, 1, 3, 4] : [0, 1, 2, 3], t7, 35.95, 0.44, 0.065);

    const ctP = easeOut(norm(t7, 36.30, 36.90));
    $('s7-cta').style.transform = \`translateY(\${lerp(28, 0, ctP).toFixed(1)}px)\`;
    $('s7-cta').style.opacity = clamp01(norm(t7, 36.30, 36.55)).toFixed(4);

    const bgP = easeOut(norm(t7, 36.45, 37.12));
    $('s7-badges').style.transform = \`translateY(\${lerp(34, 0, bgP).toFixed(1)}px)\`;
    $('s7-badges').style.opacity = clamp01(norm(t7, 36.45, 36.75)).toFixed(4);
  };
</script>
</body>
</html>`;

async function main() {
  console.log(
    `[KUDI Concept 01 40s] ASPECT=${ASPECT} (${WIDTH}x${HEIGHT} @ ${FPS}fps, ${TOTAL_FRAMES} frames, scale=${SCALE_FACTOR}) -> ${OUT_DIR}`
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
    console.log(`[KUDI Concept 01 40s] Saved preview ${file} (t=${t.toFixed(2)}s)`);
  }

  if (PREVIEW_ONLY) {
    await browser.close();
    console.log(`[KUDI Concept 01 40s] ASPECT=${ASPECT} PREVIEW_ONLY=1 complete.`);
    return;
  }

  console.log(`[KUDI Concept 01 40s] Encoding ${TOTAL_FRAMES} frames -> ${OUTPUT_WEBM}...`);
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

    if ((i + 1) % 96 === 0 || i === TOTAL_FRAMES - 1) {
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[KUDI Concept 01 40s] ${ASPECT} Frame ${i + 1}/${TOTAL_FRAMES} (t=${t.toFixed(2)}s) — ${elapsed}s elapsed`
      );
    }
  }

  ffmpeg.stdin.end();
  await ffmpegExit;
  await browser.close();

  const stat = fs.statSync(OUTPUT_WEBM);
  console.log(
    `[KUDI Concept 01 40s] DONE! ${OUTPUT_WEBM} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`
  );
}

main().catch((err) => {
  console.error('[KUDI Concept 01 40s] ERROR:', err);
  process.exit(1);
});
