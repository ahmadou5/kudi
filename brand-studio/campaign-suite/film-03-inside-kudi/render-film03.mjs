import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/ahmadou/.cache/ms-playwright-go/1.57.0/package');

const CHROMIUM_PATH =
  '/home/ahmadou/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell';
const FFMPEG_PATH = '/home/ahmadou/.cache/ms-playwright/ffmpeg-1011/ffmpeg-linux';

const FOOTAGE_DIR = '/home/ahmadou/metropolis/brand-studio/campaign-suite/footage';
const LOGOS_DIR = '/home/ahmadou/metropolis/apps/wallet/assets/logos';
const FONTS_DIR = '/home/ahmadou/metropolis/apps/wallet/assets/fonts';
const OUT_DIR =
  process.env.OUT_DIR || '/home/ahmadou/metropolis/brand-studio/campaign-suite/film-03-inside-kudi';

const ASPECT = (process.env.ASPECT || '16x9').toLowerCase() === '9x16' ? '9x16' : '16x9';
const IS_VERTICAL = ASPECT === '9x16';

const BASE_W = IS_VERTICAL ? 1080 : 1920;
const BASE_H = IS_VERTICAL ? 1920 : 1080;

const SCALE = Number(process.env.SCALE || 1);
const WIDTH = Number(process.env.WIDTH || Math.round(BASE_W * SCALE));
const HEIGHT = Number(process.env.HEIGHT || Math.round(BASE_H * SCALE));
const FPS = Number(process.env.FPS || 24);
const DURATION = 35.0;
const TOTAL_FRAMES = Math.round(DURATION * FPS);
const PREVIEW_ONLY = process.env.PREVIEW_ONLY === '1';

const SCALE_FACTOR = WIDTH / BASE_W;
const OUTPUT_WEBM = path.join(OUT_DIR, `kudi-film03-inside-kudi-${ASPECT}.webm`);

const PREVIEW_TIMES = [
  { file: `preview-${ASPECT}-01-title.png`, t: 2.0 },
  { file: `preview-${ASPECT}-02-rates.png`, t: 6.5 },
  { file: `preview-${ASPECT}-03-assets.png`, t: 13.5 },
  { file: `preview-${ASPECT}-04a-light.png`, t: 18.4 },
  { file: `preview-${ASPECT}-04b-emerald.png`, t: 21.2 },
  { file: `preview-${ASPECT}-04c-indigo.png`, t: 24.4 },
  { file: `preview-${ASPECT}-05a-security.png`, t: 27.3 },
  { file: `preview-${ASPECT}-05b-history.png`, t: 29.8 },
  { file: `preview-${ASPECT}-06-outro.png`, t: 34.0 },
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
].join('\n');

const IMAGES = {
  ratesDark: loadDataUri(FOOTAGE_DIR, 'rates-dark.png'),
  homeDark: loadDataUri(FOOTAGE_DIR, 'home-dark.png'),
  themeLight: loadDataUri(FOOTAGE_DIR, 'theme-light-appearance.png'),
  themeEmeraldDark: loadDataUri(FOOTAGE_DIR, 'theme-emerald-dark-appearance.png'),
  themeIndigoLight: loadDataUri(FOOTAGE_DIR, 'theme-indigo-light-appearance.png'),
  securityDark: loadDataUri(FOOTAGE_DIR, 'security-dark.png'),
  historyDark: loadDataUri(FOOTAGE_DIR, 'history-dark.png'),
  solana: loadDataUri(LOGOS_DIR, 'solana.png'),
  monad: loadDataUri(LOGOS_DIR, 'monad.png'),
  usdc: loadDataUri(LOGOS_DIR, 'usdc.png'),
  ausd: loadDataUri(LOGOS_DIR, 'ausd.png'),
};

// Exact Concept 01 — Flowing Arcs SVG paths from brand-studio/logos/v2/concept-1-symbol.svg
const C1_ARC_EMERALD =
  'M 217.292 46.753 A 160 160 0 0 1 414.443 224.268 A 30 30 0 0 1 355.027 215.917 A 100 100 0 0 0 231.808 104.97 A 30 30 0 0 1 217.292 46.753 Z';
const C1_ARC_AMBER =
  'M 456.567 327.102 A 160 160 0 0 1 204.26 409.082 A 30 30 0 0 1 241.199 361.801 A 100 100 0 0 0 398.892 310.564 A 30 30 0 0 1 456.567 327.102 Z';
const C1_ARC_NAVY =
  'M 94.14 394.145 A 160 160 0 0 1 149.298 134.651 A 30 30 0 0 1 171.774 190.282 A 100 100 0 0 0 137.301 352.466 A 30 30 0 0 1 94.14 394.145 Z';

function flowingArcsSvg(idPrefix, darkBg = true, size = 300) {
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

function iconImg(src, alt, size = 34, bg = 'transparent') {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:${bg};"><img src="${src}" alt="${alt}" /></span>`;
}
const iconSolana = (s = 34) => iconImg(IMAGES.solana, 'Solana', s, '#090A0F');
const iconMonad = (s = 34) => iconImg(IMAGES.monad, 'Monad', s, '#090A0F');
const iconUsdc = (s = 34) => iconImg(IMAGES.usdc, 'USDC', s);
const iconAusd = (s = 34) => iconImg(IMAGES.ausd, 'AUSD', s);

function iconUsdt(size = 34) {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:#10B981;color:#FFFFFF;font-size:${Math.round(size * 0.56)}px;font-family:'Nunito_700Bold',sans-serif;font-weight:700;">₮</span>`;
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

// UNCLIPPED EXACT 390:844 FLAT PHONE MOCKUP (0% hidden pixels)
const SCREEN_W = IS_VERTICAL ? 426 : 390;
const SCREEN_H = IS_VERTICAL ? 922 : 844;
const BEZEL_PAD = 12;

function flatPhoneMarkup({ id, imgSrc, isLightScreen = false, darkBgFrame = false, extraInner = '' }) {
  const bezelBg = darkBgFrame ? '#13151E' : '#090A0F';
  const bezelStroke = darkBgFrame ? 'rgba(255,255,255,0.16)' : '#191C24';
  const screenBg = isLightScreen ? '#FFFFFF' : '#090A0F';

  return `
    <div id="${id}" class="phone-shell">
      <div id="${id}-frame" class="phone-frame" style="background:${bezelBg};border-color:${bezelStroke};">
        <div id="${id}-screen" class="phone-screen" style="background:${screenBg};">
          <img id="${id}-img" class="screen-img" src="${imgSrc}" alt="" />
          ${extraInner}
        </div>
      </div>
    </div>
  `;
}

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
    padding-bottom: 0.08em;
    margin-bottom: -0.08em;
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

  /* Shared split layout for product shots */
  .split-stage {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '74px 56px 52px 56px' : '0 116px'};
    gap: ${IS_VERTICAL ? '32px' : '72px'};
  }
  .info-col {
    width: ${IS_VERTICAL ? '100%' : '820px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: ${IS_VERTICAL ? '18px' : '22px'};
    z-index: 4;
  }
  .phone-col {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 4;
    will-change: transform, opacity;
  }

  .flat-trans-shape {
    position: absolute;
    pointer-events: none;
    z-index: 40;
    display: none;
  }

  /* =========================================================
     SHOT 1 · TITLE (00.0s - 03.0s) · #090A0F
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
    gap: ${IS_VERTICAL ? 38 : 30}px;
    padding: 0 64px;
  }
  .s1-kicker {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 9px 22px;
    border-radius: 999px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.14);
    color: #94A3B8;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 20 : 17}px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  .s1-kicker-dot {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    background: #10B981;
  }
  .s1-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 68 : 76}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
    color: #FFFFFF;
    text-align: center;
  }

  /* =========================================================
     SHOT 2 · LIVE RATES SCREEN (03.0s - 10.0s) · #111318
     ========================================================= */
  #shot-2 {
    background: #111318;
  }
  .s2-live-pill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 999px;
    background: #090A0F;
    border: 2px solid #10B981;
    color: #34D399;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 19 : 16}px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  #s2-live-dot {
    width: 12px;
    height: 12px;
    border-radius: 999px;
    background: #10B981;
  }
  .s2-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 54 : 62}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
    color: #FFFFFF;
  }
  .s2-fx-grid {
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
    border-color: #10B981;
  }
  .fx-top {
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
  .fx-tag {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 16 : 17}px;
    color: #10B981;
  }
  .fx-val {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 34 : 40}px;
    letter-spacing: -0.03em;
    color: #FFFFFF;
  }
  .fx-card-hero .fx-val {
    font-size: ${IS_VERTICAL ? 48 : 54}px;
  }
  .fx-sub {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 15px;
    color: #94A3B8;
  }

  /* =========================================================
     SHOT 3 · CHAINS & ASSETS (10.0s - 17.0s) · #F8FAFC
     ========================================================= */
  #shot-3 {
    background: #F8FAFC;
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
    font-size: ${IS_VERTICAL ? 52 : 58}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
    color: #0F172A;
  }
  .s3-pills-wrap {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    justify-content: ${IS_VERTICAL ? 'center' : 'flex-start'};
    gap: 10px;
  }
  .asset-pill {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 8px 16px 8px 9px;
    border-radius: 999px;
    background: #FFFFFF;
    border: 2px solid #E2E8F0;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 18 : 17}px;
    color: #0F172A;
    will-change: transform, opacity;
  }
  .asset-pill-chain {
    background: #090A0F;
    border-color: #090A0F;
    color: #FFFFFF;
  }
  .s3-hud-grid {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .s3-card {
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
  .s3-card-hero {
    grid-column: 1 / -1;
    background: #090A0F;
    border-color: #090A0F;
  }
  .s3-card-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 14px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #475569;
  }
  .s3-card-hero .s3-card-label {
    color: #94A3B8;
  }
  .s3-card-top {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .s3-addr-tag {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 14px;
    color: #10B981;
    padding: 4px 10px;
    border-radius: 999px;
    background: #13151E;
    border: 1.5px solid rgba(16,185,129,0.4);
  }
  .s3-card-val {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 28 : 34}px;
    letter-spacing: -0.03em;
    color: #0F172A;
  }
  .s3-card-hero .s3-card-val {
    font-size: ${IS_VERTICAL ? 42 : 48}px;
    color: #FFFFFF;
  }
  .accent-em { color: #10B981; }
  .accent-am { color: #F59E0B; }
  .accent-in { color: #818CF8; }

  /* =========================================================
     SHOT 4 · APPEARANCE ONE-TAKE (17.0s - 26.0s)
     ========================================================= */
  #shot-4 {
    background: #F8FAFC;
  }
  #s4-recolor-bg {
    position: absolute;
    inset: 0;
    z-index: 1;
    background: #F8FAFC;
  }
  #s4-recolor-circle {
    position: absolute;
    border-radius: 999px;
    pointer-events: none;
    z-index: 2;
    display: none;
  }
  .s4-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 999px;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 19 : 16}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    border-width: 2px;
    border-style: solid;
  }
  #s4-eyebrow-dot {
    width: 11px;
    height: 11px;
    border-radius: 999px;
  }
  .s4-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 62 : 70}px;
    line-height: 1.06;
    letter-spacing: -0.04em;
  }
  .s4-sub {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 24 : 24}px;
    line-height: 1.35;
  }
  .s4-swatch-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: ${IS_VERTICAL ? 'center' : 'flex-start'};
    gap: 12px;
    margin-top: 6px;
  }
  .s4-swatch-pill {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 12px 20px;
    border-radius: 999px;
    border-width: 2px;
    border-style: solid;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 18 : 17}px;
    letter-spacing: 0.04em;
  }
  .s4-swatch-dot {
    width: 14px;
    height: 14px;
    border-radius: 999px;
    border: 2px solid rgba(128,128,128,0.35);
  }
  .s4-screen-layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .tap-ring {
    position: absolute;
    width: 82px;
    height: 82px;
    margin-left: -41px;
    margin-top: -41px;
    border-radius: 999px;
    border-width: 5px;
    border-style: solid;
    pointer-events: none;
    z-index: 15;
    opacity: 0;
  }
  .tap-dot {
    position: absolute;
    width: 26px;
    height: 26px;
    margin-left: -13px;
    margin-top: -13px;
    border-radius: 999px;
    pointer-events: none;
    z-index: 16;
    opacity: 0;
  }

  /* =========================================================
     SHOT 5 · SETTINGS & SECURITY (26.0s - 31.0s) · #111318
     ========================================================= */
  #shot-5 {
    background: #111318;
  }
  .s5-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 999px;
    background: #090A0F;
    border: 2px solid rgba(255,255,255,0.14);
    color: #FFFFFF;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 19 : 16}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .s5-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 52 : 58}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
    color: #FFFFFF;
  }
  .s5-cards {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .s5-card {
    width: 100%;
    background: #090A0F;
    border: 2px solid rgba(255,255,255,0.12);
    border-radius: 20px;
    padding: ${IS_VERTICAL ? '18px 22px' : '22px 26px'};
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    will-change: transform, opacity;
  }
  .s5-card-left {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
    text-align: left;
  }
  .s5-card-k {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 14px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #94A3B8;
  }
  .s5-card-v {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 26 : 30}px;
    letter-spacing: -0.03em;
    color: #FFFFFF;
  }
  .s5-card-sub {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 16px;
    color: #94A3B8;
  }
  .s5-status-pill {
    padding: 8px 16px;
    border-radius: 999px;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 14px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    flex-shrink: 0;
  }
  .s5-pill-em {
    background: #13151E;
    border: 2px solid #10B981;
    color: #10B981;
  }
  .s5-pill-am {
    background: #13151E;
    border: 2px solid #F59E0B;
    color: #F59E0B;
  }
  .s5-screen-swap {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    z-index: 6;
    will-change: transform, opacity;
  }

  /* =========================================================
     SHOT 6 · OUTRO & 2.0s STILL HOLD (31.0s - 35.0s) · #090A0F
     ========================================================= */
  #shot-6 {
    background: #090A0F;
  }
  .s6-lockup {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 38 : 30}px;
    padding: 0 64px;
  }
  .s6-brand-row {
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 24 : 36}px;
  }
  .s6-wordmark {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 86 : 96}px;
    letter-spacing: 0.22em;
    color: #FFFFFF;
    text-indent: 0.22em;
    will-change: transform, opacity;
  }
  .s6-tagline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 54 : 60}px;
    line-height: 1.1;
    letter-spacing: -0.04em;
    color: #FFFFFF;
    text-align: center;
  }
  .s6-footnote {
    position: absolute;
    bottom: ${IS_VERTICAL ? 84 : 56}px;
    left: 0;
    right: 0;
    text-align: center;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 20 : 18}px;
    letter-spacing: 0.04em;
    color: #94A3B8;
    will-change: transform, opacity;
  }
</style>
</head>
<body>
<div id="stage">

  <!-- =========================================================
       SHOT 1 · TITLE (00.0s - 03.0s) · #090A0F
       ========================================================= -->
  <section id="shot-1" class="shot">
    <div class="s1-center">
      <div id="s1-symbol-wrap">
        ${flowingArcsSvg('s1', true, IS_VERTICAL ? 300 : 250)}
      </div>
      <div id="s1-kicker" class="s1-kicker">
        <span class="s1-kicker-dot"></span>
        <span>INSIDE KUDI</span>
      </div>
      <div class="s1-title">
        ${kineticWords('s1t', ['See', "what's", 'inside.'], { 2: '#10B981' })}
      </div>
    </div>
    <div id="s1-trans" class="flat-trans-shape" style="background:#111318;border-radius:999px;"></div>
  </section>

  <!-- =========================================================
       SHOT 2 · LIVE RATES SCREEN (03.0s - 10.0s) · #111318
       ========================================================= -->
  <section id="shot-2" class="shot">
    <div class="split-stage">
      <div class="info-col">
        <div id="s2-live-pill" class="s2-live-pill">
          <span id="s2-live-dot"></span>
          <span>LIVE RATES</span>
        </div>
        <div class="s2-title">
          ${kineticWords('s2t', ['Live', 'market', 'rates.'], { 0: '#10B981' })}
        </div>
        <div class="s2-fx-grid">
          <div id="s2-card-usd" class="fx-card fx-card-hero">
            <div class="fx-top">
              <span class="fx-pair">USD · US DOLLAR</span>
              <span class="fx-tag">₦1,585.50/USDC</span>
            </div>
            <div class="fx-val mono">₦1,585.50</div>
            <div class="fx-sub">Real-time fiat conversion benchmark</div>
          </div>
          <div id="s2-card-eur" class="fx-card">
            <div class="fx-top">
              <span class="fx-pair">EUR · EURO</span>
              <span class="fx-tag" style="color:#F59E0B;">LIVE</span>
            </div>
            <div class="fx-val mono">₦1,718.40</div>
          </div>
          <div id="s2-card-gbp" class="fx-card">
            <div class="fx-top">
              <span class="fx-pair">GBP · POUND</span>
              <span class="fx-tag" style="color:#818CF8;">LIVE</span>
            </div>
            <div class="fx-val mono">₦2,012.80</div>
          </div>
        </div>
      </div>

      <div id="s2-phone-col" class="phone-col">
        ${flatPhoneMarkup({ id: 's2-phone', imgSrc: IMAGES.ratesDark, isLightScreen: false, darkBgFrame: true })}
      </div>
    </div>
    <div id="s2-trans" class="flat-trans-shape" style="background:#F8FAFC;border-radius:999px;"></div>
  </section>

  <!-- =========================================================
       SHOT 3 · CHAINS & ASSETS (10.0s - 17.0s) · #F8FAFC
       ========================================================= -->
  <section id="shot-3" class="shot">
    <div class="split-stage">
      <div class="info-col">
        <div id="s3-eyebrow" class="s3-eyebrow">
          <span class="s3-eyebrow-dot"></span>
          <span>CHAINS &amp; ASSETS</span>
        </div>
        <div class="s3-title">
          ${kineticWords('s3t', ['Multi-chain.', '<br/>', 'One', 'balance.'], { 2: '#10B981', 3: '#10B981' })}
        </div>
        <div class="s3-pills-wrap">
          <span id="s3-pill-0" class="asset-pill asset-pill-chain">${iconSolana(30)}<span>Solana</span></span>
          <span id="s3-pill-1" class="asset-pill asset-pill-chain">${iconMonad(30)}<span>Monad</span></span>
          <span id="s3-pill-2" class="asset-pill">${iconUsdc(30)}<span>USDC</span></span>
          <span id="s3-pill-3" class="asset-pill">${iconUsdt(30)}<span>USDT</span></span>
          <span id="s3-pill-4" class="asset-pill">${iconAusd(30)}<span>AUSD</span></span>
        </div>
        <div class="s3-hud-grid">
          <div id="s3-card-bal" class="s3-card s3-card-hero">
            <div class="s3-card-top">
              <span class="s3-card-label">UNIFIED BALANCE</span>
              <span class="s3-addr-tag">7xK2...9fQ</span>
            </div>
            <div id="s3-bal-val" class="s3-card-val mono">$1,240.50 <span class="accent-em">USDC</span></div>
          </div>
          <div id="s3-card-rate" class="s3-card">
            <span class="s3-card-label">LIVE ENGINE RATE</span>
            <div class="s3-card-val mono">₦1,585.50</div>
          </div>
          <div id="s3-card-fiat" class="s3-card">
            <span class="s3-card-label">FIAT EQUIVALENT</span>
            <div id="s3-fiat-val" class="s3-card-val mono accent-em">₦1,966,812.75</div>
          </div>
        </div>
      </div>

      <div id="s3-phone-col" class="phone-col">
        ${flatPhoneMarkup({ id: 's3-phone', imgSrc: IMAGES.homeDark, isLightScreen: false, darkBgFrame: false })}
      </div>
    </div>
  </section>

  <!-- =========================================================
       SHOT 4 · APPEARANCE ONE CONTINUOUS TAKE (17.0s - 26.0s)
       ========================================================= -->
  <section id="shot-4" class="shot">
    <div id="s4-recolor-bg"></div>
    <div id="s4-recolor-circle"></div>

    <div class="split-stage">
      <div class="info-col">
        <div id="s4-eyebrow" class="s4-eyebrow">
          <span id="s4-eyebrow-dot"></span>
          <span id="s4-eyebrow-text">APPEARANCE · LIGHT</span>
        </div>
        <div id="s4-title" class="s4-title">
          ${kineticWords('s4t', ['Make', 'it', 'yours.'], {})}
        </div>
        <div id="s4-sub" class="s4-sub">Live themes &amp; accents — one tap away.</div>
        <div id="s4-swatches" class="s4-swatch-row">
          <span id="s4-sw-light" class="s4-swatch-pill">
            <span class="s4-swatch-dot" style="background:#F8FAFC;"></span>
            <span>Light</span>
          </span>
          <span id="s4-sw-emerald" class="s4-swatch-pill">
            <span class="s4-swatch-dot" style="background:#10B981;"></span>
            <span>Emerald Dark</span>
          </span>
          <span id="s4-sw-indigo" class="s4-swatch-pill">
            <span class="s4-swatch-dot" style="background:#818CF8;"></span>
            <span>Indigo Light</span>
          </span>
        </div>
      </div>

      <div id="s4-phone-col" class="phone-col">
        ${flatPhoneMarkup({
          id: 's4-phone',
          imgSrc: IMAGES.themeLight,
          isLightScreen: true,
          darkBgFrame: false,
          extraInner: `
            <img id="s4-img-emerald" class="s4-screen-layer" src="${IMAGES.themeEmeraldDark}" alt="" style="opacity:0;" />
            <img id="s4-img-indigo" class="s4-screen-layer" src="${IMAGES.themeIndigoLight}" alt="" style="opacity:0;" />
            <div id="s4-tap-ring" class="tap-ring"></div>
            <div id="s4-tap-dot" class="tap-dot"></div>
          `,
        })}
      </div>
    </div>
    <div id="s4-trans" class="flat-trans-shape" style="background:#111318;"></div>
  </section>

  <!-- =========================================================
       SHOT 5 · SETTINGS & SECURITY (26.0s - 31.0s) · #111318
       ========================================================= -->
  <section id="shot-5" class="shot">
    <div class="split-stage">
      <div class="info-col">
        <!-- Phase 5A: Security -->
        <div id="s5-info-sec" style="width:100%;display:flex;flex-direction:column;align-items:${IS_VERTICAL ? 'center' : 'flex-start'};gap:${IS_VERTICAL ? 18 : 22}px;">
          <div id="s5a-eyebrow" class="s5-eyebrow">
            <span class="s3-eyebrow-dot"></span>
            <span>SECURITY</span>
          </div>
          <div class="s5-title">
            ${kineticWords('s5at', ['Protected', 'by', 'default.'], { 2: '#10B981' })}
          </div>
          <div class="s5-cards">
            <div id="s5a-card-1" class="s5-card">
              <div class="s5-card-left">
                <span class="s5-card-k">TRANSACTION PIN</span>
                <span class="s5-card-v">4-Digit PIN</span>
                <span class="s5-card-sub">Confirm every fiat &amp; crypto send</span>
              </div>
              <span class="s5-status-pill s5-pill-em">ACTIVE</span>
            </div>
            <div id="s5a-card-2" class="s5-card">
              <div class="s5-card-left">
                <span class="s5-card-k">DEVICE LOCK</span>
                <span class="s5-card-v">Biometrics</span>
                <span class="s5-card-sub">Passcode &amp; biometric launch lock</span>
              </div>
              <span class="s5-status-pill s5-pill-em">ON</span>
            </div>
          </div>
        </div>

        <!-- Phase 5B: History -->
        <div id="s5-info-hist" style="width:100%;display:none;flex-direction:column;align-items:${IS_VERTICAL ? 'center' : 'flex-start'};gap:${IS_VERTICAL ? 18 : 22}px;">
          <div id="s5b-eyebrow" class="s5-eyebrow">
            <span class="s3-eyebrow-dot" style="background:#F59E0B;"></span>
            <span>ACTIVITY LOG</span>
          </div>
          <div class="s5-title">
            ${kineticWords('s5bt', ['Every', 'move,', 'tracked.'], { 2: '#F59E0B' })}
          </div>
          <div class="s5-cards">
            <div id="s5b-card-1" class="s5-card" style="border-color:rgba(16,185,129,0.5);">
              <div class="s5-card-left">
                <span class="s5-card-k">FIAT PAYOUT · GTBANK</span>
                <span class="s5-card-v">Adaeze O. ••••4821</span>
                <span class="s5-card-sub">-₦71,347.50 · $45.00 USDC</span>
              </div>
              <span class="s5-status-pill s5-pill-em">SENT</span>
            </div>
            <div id="s5b-card-2" class="s5-card">
              <div class="s5-card-left">
                <span class="s5-card-k">SOLANA DEPOSIT</span>
                <span class="s5-card-v">7xK2...9fQ</span>
                <span class="s5-card-sub">USDC · Confirmed on-chain</span>
              </div>
              <span class="s5-status-pill s5-pill-am">VERIFIED</span>
            </div>
          </div>
        </div>
      </div>

      <div id="s5-phone-col" class="phone-col">
        ${flatPhoneMarkup({
          id: 's5-phone',
          imgSrc: IMAGES.securityDark,
          isLightScreen: false,
          darkBgFrame: true,
          extraInner: `
            <img id="s5-history-overlay" class="s5-screen-swap" src="${IMAGES.historyDark}" alt="" style="opacity:0;transform:translateX(100%);" />
          `,
        })}
      </div>
    </div>
    <div id="s5-trans" class="flat-trans-shape" style="background:#090A0F;border-radius:999px;"></div>
  </section>

  <!-- =========================================================
       SHOT 6 · OUTRO & 2.0s STILL HOLD (31.0s - 35.0s) · #090A0F
       ========================================================= -->
  <section id="shot-6" class="shot">
    <div class="s6-lockup">
      <div class="s6-brand-row">
        <div id="s6-symbol-wrap">
          ${flowingArcsSvg('s6', true, IS_VERTICAL ? 280 : 220)}
        </div>
        <div id="s6-wordmark" class="s6-wordmark">KUDI</div>
      </div>
      <div class="s6-tagline">
        ${
          IS_VERTICAL
            ? kineticWords('s6t', ['Crypto', 'in.', '<br/>', 'Fiat', 'out.'], { 3: '#10B981', 4: '#10B981' })
            : kineticWords('s6t', ['Crypto', 'in.', 'Fiat', 'out.'], { 2: '#10B981', 3: '#10B981' })
        }
      </div>
    </div>
    <div id="s6-footnote" class="s6-footnote">Rates illustrative. Availability may vary.</div>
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
    const bump = Math.sin(u * Math.PI) * 0.065 * (1 - u * 0.25);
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

  function revealWords(prefix, indices, t, startT, dur = 0.42, stagger = 0.06) {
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

    g1.style.transform = \`translate(\${lerp(140 * distScale, 0, p1).toFixed(2)}px, \${lerp(-180 * distScale, 0, p1).toFixed(2)}px) rotate(\${lerp(-40, 0, p1).toFixed(2)}deg)\`;
    g1.style.opacity = o1.toFixed(4);

    g2.style.transform = \`translate(\${lerp(160 * distScale, 0, p2).toFixed(2)}px, \${lerp(180 * distScale, 0, p2).toFixed(2)}px) rotate(\${lerp(-40, 0, p2).toFixed(2)}deg)\`;
    g2.style.opacity = o2.toFixed(4);

    g3.style.transform = \`translate(\${lerp(-210 * distScale, 0, p3).toFixed(2)}px, \${lerp(40 * distScale, 0, p3).toFixed(2)}px) rotate(\${lerp(-40, 0, p3).toFixed(2)}deg)\`;
    g3.style.opacity = o3.toFixed(4);
  }

  function styleAppearanceTheme(mode) {
    const bg = $('s4-recolor-bg');
    const eye = $('s4-eyebrow');
    const eyeDot = $('s4-eyebrow-dot');
    const eyeTxt = $('s4-eyebrow-text');
    const title = $('s4-title');
    const sub = $('s4-sub');
    const swL = $('s4-sw-light');
    const swE = $('s4-sw-emerald');
    const swI = $('s4-sw-indigo');
    const pFrame = $('s4-phone-frame');
    const pScreen = $('s4-phone-screen');
    const imgE = $('s4-img-emerald');
    const imgI = $('s4-img-indigo');
    const w2 = $('s4t-w2');

    if (mode === 'light') {
      bg.style.background = '#F8FAFC';
      eye.style.background = '#FFFFFF';
      eye.style.borderColor = '#E2E8F0';
      eye.style.color = '#0F172A';
      eyeDot.style.background = '#0F172A';
      eyeTxt.textContent = 'APPEARANCE · LIGHT';
      title.style.color = '#0F172A';
      if (w2) w2.style.color = '#10B981';
      sub.style.color = '#475569';

      swL.style.background = '#090A0F';
      swL.style.borderColor = '#090A0F';
      swL.style.color = '#FFFFFF';
      swE.style.background = '#FFFFFF';
      swE.style.borderColor = '#E2E8F0';
      swE.style.color = '#475569';
      swI.style.background = '#FFFFFF';
      swI.style.borderColor = '#E2E8F0';
      swI.style.color = '#475569';

      pFrame.style.background = '#090A0F';
      pFrame.style.borderColor = '#191C24';
      pScreen.style.background = '#FFFFFF';
      imgE.style.opacity = '0';
      imgI.style.opacity = '0';
    } else if (mode === 'emerald') {
      bg.style.background = '#090A0F';
      eye.style.background = '#13151E';
      eye.style.borderColor = '#10B981';
      eye.style.color = '#34D399';
      eyeDot.style.background = '#10B981';
      eyeTxt.textContent = 'APPEARANCE · EMERALD DARK';
      title.style.color = '#FFFFFF';
      if (w2) w2.style.color = '#10B981';
      sub.style.color = '#94A3B8';

      swL.style.background = '#13151E';
      swL.style.borderColor = 'rgba(255,255,255,0.14)';
      swL.style.color = '#94A3B8';
      swE.style.background = '#10B981';
      swE.style.borderColor = '#10B981';
      swE.style.color = '#090A0F';
      swI.style.background = '#13151E';
      swI.style.borderColor = 'rgba(255,255,255,0.14)';
      swI.style.color = '#94A3B8';

      pFrame.style.background = '#13151E';
      pFrame.style.borderColor = 'rgba(16,185,129,0.55)';
      pScreen.style.background = '#090A0F';
      imgE.style.opacity = '1';
      imgI.style.opacity = '0';
    } else {
      bg.style.background = '#F8FAFC';
      eye.style.background = '#FFFFFF';
      eye.style.borderColor = '#818CF8';
      eye.style.color = '#0F172A';
      eyeDot.style.background = '#818CF8';
      eyeTxt.textContent = 'APPEARANCE · INDIGO LIGHT';
      title.style.color = '#0F172A';
      if (w2) w2.style.color = '#818CF8';
      sub.style.color = '#475569';

      swL.style.background = '#FFFFFF';
      swL.style.borderColor = '#E2E8F0';
      swL.style.color = '#475569';
      swE.style.background = '#FFFFFF';
      swE.style.borderColor = '#E2E8F0';
      swE.style.color = '#475569';
      swI.style.background = '#818CF8';
      swI.style.borderColor = '#818CF8';
      swI.style.color = '#FFFFFF';

      pFrame.style.background = '#090A0F';
      pFrame.style.borderColor = '#818CF8';
      pScreen.style.background = '#FFFFFF';
      imgE.style.opacity = '0';
      imgI.style.opacity = '1';
    }
  }

  window.renderFrame = function renderFrame(t) {
    // =========================================================
    // SHOT 1 · TITLE (00.0s - 03.0s) · #090A0F
    // =========================================================
    if (t < 3.0) {
      showOnlyShot(1);

      const p1 = easeOut(norm(t, 0.12, 0.88));
      const p2 = easeOut(norm(t, 0.185, 0.945));
      const p3 = easeOut(norm(t, 0.25, 1.01));
      animateFlowingArcs(
        's1',
        p1,
        p2,
        p3,
        clamp01(norm(t, 0.12, 0.30)),
        clamp01(norm(t, 0.185, 0.365)),
        clamp01(norm(t, 0.25, 0.43)),
        0.95
      );

      const snapP = norm(t, 0.85, 1.45);
      const snapScale = 1 + Math.sin(snapP * Math.PI) * 0.055 * (1 - snapP * 0.25);
      $('s1-symbol-wrap').style.transform = \`scale(\${snapScale.toFixed(4)})\`;

      const kP = easeOut(norm(t, 0.92, 1.42));
      $('s1-kicker').style.transform = \`translateY(\${lerp(24, 0, kP).toFixed(1)}px)\`;
      $('s1-kicker').style.opacity = clamp01(norm(t, 0.92, 1.12)).toFixed(4);

      revealWords('s1t', [0, 1, 2], t, 1.04, 0.44, 0.065);

      const tr = $('s1-trans');
      if (t >= 2.74) {
        const ep = easeIn(norm(t, 2.74, 3.0));
        const d = lerp(60, Math.hypot(W, H) * 1.45, ep);
        tr.style.display = 'block';
        tr.style.width = d.toFixed(1) + 'px';
        tr.style.height = d.toFixed(1) + 'px';
        tr.style.left = (W * 0.5 - d * 0.5).toFixed(1) + 'px';
        tr.style.top = (H * 0.5 - d * 0.5).toFixed(1) + 'px';
      } else {
        tr.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 2 · LIVE RATES SCREEN (03.0s - 10.0s) · #111318
    // =========================================================
    if (t < 10.0) {
      showOnlyShot(2);

      const phP = easeOut(norm(t, 3.04, 3.76));
      const floatY = Math.sin(t * 2.1) * 4.5;
      $('s2-phone-col').style.transform = \`translateY(\${(lerp(120, 0, phP) + floatY).toFixed(1)}px)\`;
      $('s2-phone-col').style.opacity = clamp01(norm(t, 3.04, 3.28)).toFixed(4);

      const lpP = easeOut(norm(t, 3.12, 3.64));
      $('s2-live-pill').style.transform = \`translateY(\${lerp(28, 0, lpP).toFixed(1)}px)\`;
      $('s2-live-pill').style.opacity = clamp01(norm(t, 3.12, 3.30)).toFixed(4);

      const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 5.6));
      $('s2-live-dot').style.opacity = pulse.toFixed(3);
      $('s2-live-dot').style.transform = \`scale(\${lerp(0.84, 1.18, pulse).toFixed(3)})\`;

      revealWords('s2t', [0, 1, 2], t, 3.18, 0.42, 0.06);

      const pop1 = Math.sin(norm(t, 5.55, 5.88) * Math.PI) * 0.022;
      const pop2 = Math.sin(norm(t, 7.95, 8.28) * Math.PI) * 0.022;
      const heroScale = 1 + pop1 + pop2;

      const c1 = easeOut(norm(t, 3.34, 3.92));
      $('s2-card-usd').style.transform = \`translateY(\${lerp(46, 0, c1).toFixed(1)}px) scale(\${heroScale.toFixed(4)})\`;
      $('s2-card-usd').style.opacity = clamp01(norm(t, 3.34, 3.56)).toFixed(4);

      const c2 = easeOut(norm(t, 3.41, 3.99));
      $('s2-card-eur').style.transform = \`translateY(\${lerp(46, 0, c2).toFixed(1)}px)\`;
      $('s2-card-eur').style.opacity = clamp01(norm(t, 3.41, 3.63)).toFixed(4);

      const c3 = easeOut(norm(t, 3.48, 4.06));
      $('s2-card-gbp').style.transform = \`translateY(\${lerp(46, 0, c3).toFixed(1)}px)\`;
      $('s2-card-gbp').style.opacity = clamp01(norm(t, 3.48, 3.70)).toFixed(4);

      const tr = $('s2-trans');
      if (t >= 9.74) {
        const ep = easeIn(norm(t, 9.74, 10.0));
        const d = lerp(60, Math.hypot(W, H) * 1.45, ep);
        tr.style.display = 'block';
        tr.style.width = d.toFixed(1) + 'px';
        tr.style.height = d.toFixed(1) + 'px';
        tr.style.left = (W * 0.5 - d * 0.5).toFixed(1) + 'px';
        tr.style.top = (H * 0.5 - d * 0.5).toFixed(1) + 'px';
      } else {
        tr.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 3 · CHAINS & ASSETS (10.0s - 17.0s) · #F8FAFC
    // =========================================================
    if (t < 17.0) {
      showOnlyShot(3);

      const phP = easeOut(norm(t, 10.04, 10.74));
      const floatY = Math.sin(t * 2.1) * 4.5;
      $('s3-phone-col').style.transform = \`translateY(\${(lerp(110, 0, phP) + floatY).toFixed(1)}px)\`;
      $('s3-phone-col').style.opacity = clamp01(norm(t, 10.04, 10.28)).toFixed(4);

      const eyeP = easeOut(norm(t, 10.10, 10.60));
      $('s3-eyebrow').style.transform = \`translateY(\${lerp(28, 0, eyeP).toFixed(1)}px)\`;
      $('s3-eyebrow').style.opacity = clamp01(norm(t, 10.10, 10.28)).toFixed(4);

      revealWords('s3t', [0, 2, 3], t, 10.16, 0.42, 0.06);

      for (let i = 0; i < 5; i++) {
        const t0 = 10.32 + i * 0.06;
        const pp = easeOut(norm(t, t0, t0 + 0.42));
        const el = $('s3-pill-' + i);
        el.style.transform = \`translateY(\${lerp(26, 0, pp).toFixed(1)}px)\`;
        el.style.opacity = clamp01(norm(t, t0, t0 + 0.16)).toFixed(4);
      }

      const b1 = easeOut(norm(t, 10.48, 11.06));
      $('s3-card-bal').style.transform = \`translateY(\${lerp(44, 0, b1).toFixed(1)}px)\`;
      $('s3-card-bal').style.opacity = clamp01(norm(t, 10.48, 10.70)).toFixed(4);

      const b2 = easeOut(norm(t, 10.55, 11.13));
      $('s3-card-rate').style.transform = \`translateY(\${lerp(44, 0, b2).toFixed(1)}px)\`;
      $('s3-card-rate').style.opacity = clamp01(norm(t, 10.55, 10.77)).toFixed(4);

      const b3 = easeOut(norm(t, 10.62, 11.20));
      $('s3-card-fiat').style.transform = \`translateY(\${lerp(44, 0, b3).toFixed(1)}px)\`;
      $('s3-card-fiat').style.opacity = clamp01(norm(t, 10.62, 10.84)).toFixed(4);

      const cntP = easeOut(norm(t, 10.55, 12.15));
      const usdc = 1240.5 * cntP;
      const fiat = usdc * 1585.5;
      $('s3-bal-val').innerHTML = \`$\${formatMoney(usdc)} <span class="accent-em">USDC</span>\`;
      $('s3-fiat-val').textContent = \`₦\${formatMoney(fiat)}\`;
      return;
    }

    // =========================================================
    // SHOT 4 · APPEARANCE ONE CONTINUOUS TAKE (17.0s - 26.0s)
    // 17.0-19.8s Light -> tap -> 19.8-22.8s Emerald Dark -> tap -> 22.8-26.0s Indigo Light
    // =========================================================
    if (t < 26.0) {
      showOnlyShot(4);

      const mode = t < 19.8 ? 'light' : t < 22.8 ? 'emerald' : 'indigo';
      styleAppearanceTheme(mode);

      const eP = easeOut(norm(t, 17.06, 17.56));
      $('s4-eyebrow').style.transform = \`translateY(\${lerp(24, 0, eP).toFixed(1)}px)\`;
      $('s4-eyebrow').style.opacity = clamp01(norm(t, 17.06, 17.24)).toFixed(4);

      revealWords('s4t', [0, 1, 2], t, 17.12, 0.42, 0.06);

      const subP = easeOut(norm(t, 17.28, 17.78));
      $('s4-sub').style.transform = \`translateY(\${lerp(24, 0, subP).toFixed(1)}px)\`;
      $('s4-sub').style.opacity = clamp01(norm(t, 17.28, 17.46)).toFixed(4);

      const swP = easeOut(norm(t, 17.36, 17.90));
      $('s4-swatches').style.transform = \`translateY(\${lerp(30, 0, swP).toFixed(1)}px)\`;
      $('s4-swatches').style.opacity = clamp01(norm(t, 17.36, 17.56)).toFixed(4);

      // Continuous phone float + crisp tap scale micro-bounce on each swatch tap
      const floatY = Math.sin(t * 2.1) * 4.5;
      let tapScale = 1.0;
      if (t >= 19.48 && t < 19.84) {
        tapScale = 1.0 - Math.sin(norm(t, 19.48, 19.84) * Math.PI) * 0.028;
      } else if (t >= 22.48 && t < 22.84) {
        tapScale = 1.0 - Math.sin(norm(t, 22.48, 22.84) * Math.PI) * 0.028;
      }
      const phIn = easeOut(norm(t, 17.0, 17.46));
      $('s4-phone-col').style.transform = \`translateY(\${(lerp(28, 0, phIn) + floatY).toFixed(1)}px) scale(\${tapScale.toFixed(4)})\`;

      // Tap ripple 1 (Emerald swatch at 57.2%, 41.5%) & Tap ripple 2 (Indigo swatch at 42.5%, 43.8%)
      const ring = $('s4-tap-ring');
      const dot = $('s4-tap-dot');
      if (t >= 19.36 && t < 19.96) {
        const rp = easeOut(norm(t, 19.36, 19.94));
        ring.style.left = '57.2%';
        ring.style.top = '41.5%';
        ring.style.borderColor = '#10B981';
        ring.style.opacity = (1 - rp).toFixed(4);
        ring.style.transform = \`scale(\${lerp(0.35, 1.65, rp).toFixed(3)})\`;

        dot.style.left = '57.2%';
        dot.style.top = '41.5%';
        dot.style.background = '#10B981';
        dot.style.opacity = (1 - norm(t, 19.36, 19.78)).toFixed(4);
        dot.style.transform = \`scale(\${lerp(0.5, 1.05, rp).toFixed(3)})\`;
      } else if (t >= 22.36 && t < 22.96) {
        const rp = easeOut(norm(t, 22.36, 22.94));
        ring.style.left = '42.5%';
        ring.style.top = '43.8%';
        ring.style.borderColor = '#818CF8';
        ring.style.opacity = (1 - rp).toFixed(4);
        ring.style.transform = \`scale(\${lerp(0.35, 1.65, rp).toFixed(3)})\`;

        dot.style.left = '42.5%';
        dot.style.top = '43.8%';
        dot.style.background = '#818CF8';
        dot.style.opacity = (1 - norm(t, 22.36, 22.78)).toFixed(4);
        dot.style.transform = \`scale(\${lerp(0.5, 1.05, rp).toFixed(3)})\`;
      } else {
        ring.style.opacity = '0';
        dot.style.opacity = '0';
      }

      // Live flat expanding recolor wave behind the persistent phone
      const rc = $('s4-recolor-circle');
      const maxD = Math.hypot(W, H) * 2.1;
      const cx = IS_V ? W * 0.52 : W * 0.78;
      const cy = IS_V ? H * 0.64 : H * 0.45;
      if (t >= 19.62 && t < 19.80) {
        const wp = easeIn(norm(t, 19.62, 19.80));
        const d = lerp(40, maxD, wp);
        rc.style.display = 'block';
        rc.style.background = '#090A0F';
        rc.style.width = d.toFixed(1) + 'px';
        rc.style.height = d.toFixed(1) + 'px';
        rc.style.left = (cx - d * 0.5).toFixed(1) + 'px';
        rc.style.top = (cy - d * 0.5).toFixed(1) + 'px';
      } else if (t >= 22.62 && t < 22.80) {
        const wp = easeIn(norm(t, 22.62, 22.80));
        const d = lerp(40, maxD, wp);
        rc.style.display = 'block';
        rc.style.background = '#F8FAFC';
        rc.style.width = d.toFixed(1) + 'px';
        rc.style.height = d.toFixed(1) + 'px';
        rc.style.left = (cx - d * 0.5).toFixed(1) + 'px';
        rc.style.top = (cy - d * 0.5).toFixed(1) + 'px';
      } else {
        rc.style.display = 'none';
      }

      // Flat bar match-cut to Shot 5 (#111318)
      const tr = $('s4-trans');
      if (t >= 25.74) {
        const ep = easeIn(norm(t, 25.74, 26.0));
        const bw = lerp(80, W + 40, ep);
        tr.style.display = 'block';
        tr.style.width = bw.toFixed(1) + 'px';
        tr.style.height = H + 'px';
        tr.style.left = (W * 0.5 - bw * 0.5).toFixed(1) + 'px';
        tr.style.top = '0px';
      } else {
        tr.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 5 · SETTINGS & SECURITY (26.0s - 31.0s) · #111318
    // 26.0-28.5s: security-dark.png | 28.5-31.0s: history-dark.png
    // =========================================================
    if (t < 31.0) {
      showOnlyShot(5);

      const isHist = t >= 28.5;
      $('s5-info-sec').style.display = isHist ? 'none' : 'flex';
      $('s5-info-hist').style.display = isHist ? 'flex' : 'none';

      const phP = easeOut(norm(t, 26.04, 26.68));
      const floatY = Math.sin(t * 2.1) * 4.5;
      $('s5-phone-col').style.transform = \`translateY(\${(lerp(90, 0, phP) + floatY).toFixed(1)}px)\`;
      $('s5-phone-col').style.opacity = clamp01(norm(t, 26.04, 26.26)).toFixed(4);

      if (!isHist) {
        const eP = easeOut(norm(t, 26.08, 26.56));
        $('s5a-eyebrow').style.transform = \`translateY(\${lerp(24, 0, eP).toFixed(1)}px)\`;
        $('s5a-eyebrow').style.opacity = clamp01(norm(t, 26.08, 26.26)).toFixed(4);

        revealWords('s5at', [0, 1, 2], t, 26.14, 0.40, 0.06);

        const c1 = easeOut(norm(t, 26.28, 26.82));
        $('s5a-card-1').style.transform = \`translateY(\${lerp(40, 0, c1).toFixed(1)}px)\`;
        $('s5a-card-1').style.opacity = clamp01(norm(t, 26.28, 26.48)).toFixed(4);

        const c2 = easeOut(norm(t, 26.35, 26.89));
        $('s5a-card-2').style.transform = \`translateY(\${lerp(40, 0, c2).toFixed(1)}px)\`;
        $('s5a-card-2').style.opacity = clamp01(norm(t, 26.35, 26.55)).toFixed(4);

        $('s5-history-overlay').style.opacity = '0';
        $('s5-history-overlay').style.transform = 'translateX(100%)';
      } else {
        const swP = easeOut(norm(t, 28.5, 28.92));
        $('s5-history-overlay').style.opacity = '1';
        $('s5-history-overlay').style.transform = \`translateX(\${lerp(100, 0, swP).toFixed(2)}%)\`;

        const eP = easeOut(norm(t, 28.52, 28.96));
        $('s5b-eyebrow').style.transform = \`translateY(\${lerp(24, 0, eP).toFixed(1)}px)\`;
        $('s5b-eyebrow').style.opacity = clamp01(norm(t, 28.52, 28.68)).toFixed(4);

        revealWords('s5bt', [0, 1, 2], t, 28.56, 0.38, 0.055);

        const c1 = easeOut(norm(t, 28.68, 29.18));
        $('s5b-card-1').style.transform = \`translateY(\${lerp(40, 0, c1).toFixed(1)}px)\`;
        $('s5b-card-1').style.opacity = clamp01(norm(t, 28.68, 28.88)).toFixed(4);

        const c2 = easeOut(norm(t, 28.75, 29.25));
        $('s5b-card-2').style.transform = \`translateY(\${lerp(40, 0, c2).toFixed(1)}px)\`;
        $('s5b-card-2').style.opacity = clamp01(norm(t, 28.75, 28.95)).toFixed(4);
      }

      const tr = $('s5-trans');
      if (t >= 30.74) {
        const ep = easeIn(norm(t, 30.74, 31.0));
        const d = lerp(60, Math.hypot(W, H) * 1.45, ep);
        tr.style.display = 'block';
        tr.style.width = d.toFixed(1) + 'px';
        tr.style.height = d.toFixed(1) + 'px';
        tr.style.left = (W * 0.5 - d * 0.5).toFixed(1) + 'px';
        tr.style.top = (H * 0.5 - d * 0.5).toFixed(1) + 'px';
      } else {
        tr.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 6 · OUTRO & 2.0s STILL HOLD (31.0s - 35.0s) · #090A0F
    // 33.00s - 35.00s held 100% still
    // =========================================================
    showOnlyShot(6);
    const t6 = Math.min(t, 33.0);

    const a1 = easeOvershoot(norm(t6, 31.06, 31.78));
    const a2 = easeOvershoot(norm(t6, 31.125, 31.845));
    const a3 = easeOvershoot(norm(t6, 31.19, 31.91));
    animateFlowingArcs(
      's6',
      a1,
      a2,
      a3,
      clamp01(norm(t6, 31.06, 31.26)),
      clamp01(norm(t6, 31.125, 31.325)),
      clamp01(norm(t6, 31.19, 31.39)),
      0.6
    );

    const wmP = easeOut(norm(t6, 31.62, 32.22));
    $('s6-wordmark').style.transform = \`translateY(\${lerp(28, 0, wmP).toFixed(1)}px)\`;
    $('s6-wordmark').style.opacity = clamp01(norm(t6, 31.62, 31.86)).toFixed(4);

    revealWords('s6t', IS_V ? [0, 1, 3, 4] : [0, 1, 2, 3], t6, 31.84, 0.44, 0.065);

    const fnP = easeOut(norm(t6, 32.24, 32.86));
    $('s6-footnote').style.transform = \`translateY(\${lerp(20, 0, fnP).toFixed(1)}px)\`;
    $('s6-footnote').style.opacity = clamp01(norm(t6, 32.24, 32.56)).toFixed(4);
  };
</script>
</body>
</html>`;

async function main() {
  console.log(
    `[KUDI Film 03 Inside KUDI] ASPECT=${ASPECT} (${WIDTH}x${HEIGHT} @ ${FPS}fps, ${TOTAL_FRAMES} frames, scale=${SCALE_FACTOR}) -> ${OUT_DIR}`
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
    console.log(`[KUDI Film 03 Inside KUDI] Saved preview ${file} (t=${t.toFixed(2)}s)`);
  }

  if (PREVIEW_ONLY) {
    await browser.close();
    console.log(`[KUDI Film 03 Inside KUDI] ASPECT=${ASPECT} PREVIEW_ONLY=1 complete.`);
    return;
  }

  console.log(`[KUDI Film 03 Inside KUDI] Encoding ${TOTAL_FRAMES} frames -> ${OUTPUT_WEBM}...`);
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
        `[KUDI Film 03 Inside KUDI] ${ASPECT} Frame ${i + 1}/${TOTAL_FRAMES} (t=${t.toFixed(2)}s) — ${elapsed}s elapsed`
      );
    }
  }

  ffmpeg.stdin.end();
  await ffmpegExit;
  await browser.close();

  const stat = fs.statSync(OUTPUT_WEBM);
  console.log(
    `[KUDI Film 03 Inside KUDI] DONE! ${OUTPUT_WEBM} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`
  );
}

main().catch((err) => {
  console.error('[KUDI Film 03 Inside KUDI] ERROR:', err);
  process.exit(1);
});
