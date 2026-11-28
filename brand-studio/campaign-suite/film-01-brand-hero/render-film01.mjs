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
  process.env.OUT_DIR || '/home/ahmadou/metropolis/brand-studio/campaign-suite/film-01-brand-hero';

const ASPECT = (process.env.ASPECT || '16x9').toLowerCase() === '9x16' ? '9x16' : '16x9';
const IS_VERTICAL = ASPECT === '9x16';

const BASE_W = IS_VERTICAL ? 1080 : 1920;
const BASE_H = IS_VERTICAL ? 1920 : 1080;

const SCALE_ENV = Number(process.env.SCALE || 1);
const WIDTH = Number(process.env.WIDTH || Math.round(BASE_W * SCALE_ENV));
const HEIGHT = Number(process.env.HEIGHT || Math.round(BASE_H * SCALE_ENV));
const SCALE_FACTOR = WIDTH / BASE_W;

const FPS = Number(process.env.FPS || 24);
const DURATION = 45.0;
const TOTAL_FRAMES = Math.round(DURATION * FPS);
const PREVIEW_ONLY = process.env.PREVIEW_ONLY === '1';

const OUTPUT_WEBM = path.join(OUT_DIR, `kudi-film01-brand-hero-${ASPECT}.webm`);

const PREVIEW_TIMES = IS_VERTICAL
  ? [
      { file: 'preview-9x16-beat-2-hook.png', t: 7.4 },
      { file: 'preview-9x16-beat-3-banks.png', t: 18.9 },
      { file: 'preview-9x16-beat-4-review.png', t: 24.4 },
      { file: 'preview-9x16-beat-6-outro.png', t: 44.0 },
    ]
  : [
      { file: 'preview-16x9-beat-1-symbol.png', t: 2.8 },
      { file: 'preview-16x9-beat-2-hook.png', t: 7.4 },
      { file: 'preview-16x9-beat-3-deposit.png', t: 11.8 },
      { file: 'preview-16x9-beat-3-rates.png', t: 15.0 },
      { file: 'preview-16x9-beat-3-banks.png', t: 18.9 },
      { file: 'preview-16x9-beat-4-sent.png', t: 27.6 },
      { file: 'preview-16x9-beat-5-themes.png', t: 33.4 },
      { file: 'preview-16x9-beat-6-outro.png', t: 44.0 },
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
  depositDark: loadDataUri(FOOTAGE_DIR, 'deposit-sheet-dark.png'),
  ratesDark: loadDataUri(FOOTAGE_DIR, 'rates-dark.png'),
  bankPickerDark: loadDataUri(FOOTAGE_DIR, 'bank-picker-dark.png'),
  sendFiatDark: loadDataUri(FOOTAGE_DIR, 'send-fiat-dark.png'),
  themeLightHome: loadDataUri(FOOTAGE_DIR, 'theme-light-home.png'),
  themeEmeraldDarkHome: loadDataUri(FOOTAGE_DIR, 'theme-emerald-dark-home.png'),
  themeIndigoLightHome: loadDataUri(FOOTAGE_DIR, 'theme-indigo-light-home.png'),
  usdc: loadDataUri(LOGOS_DIR, 'usdc.png'),
  ngnc: loadDataUri(LOGOS_DIR, 'ngnc.png'),
  solana: loadDataUri(LOGOS_DIR, 'solana.png'),
  monad: loadDataUri(LOGOS_DIR, 'monad.png'),
  ausd: loadDataUri(LOGOS_DIR, 'ausd.png'),
};

// Exact Concept 01 — Flowing Arcs SVG paths
const C1_ARC_EMERALD =
  'M 217.292 46.753 A 160 160 0 0 1 414.443 224.268 A 30 30 0 0 1 355.027 215.917 A 100 100 0 0 0 231.808 104.97 A 30 30 0 0 1 217.292 46.753 Z';
const C1_ARC_AMBER =
  'M 456.567 327.102 A 160 160 0 0 1 204.26 409.082 A 30 30 0 0 1 241.199 361.801 A 100 100 0 0 0 398.892 310.564 A 30 30 0 0 1 456.567 327.102 Z';
const C1_ARC_NAVY =
  'M 94.14 394.145 A 160 160 0 0 1 149.298 134.651 A 30 30 0 0 1 171.774 190.282 A 100 100 0 0 0 137.301 352.466 A 30 30 0 0 1 94.14 394.145 Z';

function flowingArcsSvg(idPrefix, darkBg = true, size = 320) {
  const neutralColor = darkBg ? '#FFFFFF' : '#090A0F';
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

function iconImg(src, alt, size = 36, bg = 'transparent') {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:${bg};"><img src="${src}" alt="${alt}" /></span>`;
}
const iconUsdc = (s = 36) => iconImg(IMAGES.usdc, 'USDC', s);
const iconFiat = (s = 36) => iconImg(IMAGES.ngnc, 'Fiat', s);
const iconSolana = (s = 36) => iconImg(IMAGES.solana, 'Solana', s, '#090A0F');
const iconMonad = (s = 36) => iconImg(IMAGES.monad, 'Monad', s, '#090A0F');
const iconAusd = (s = 36) => iconImg(IMAGES.ausd, 'AUSD', s);

function iconUsdt(size = 36) {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:#26A17B;color:#FFFFFF;font-size:${Math.round(size * 0.56)}px;font-family:'Nunito_700Bold',sans-serif;font-weight:700;">₮</span>`;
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

function flatPhone({ id, imgSrc, darkBgFrame = true, extraInner = '' }) {
  const bezelBg = darkBgFrame ? '#13151E' : '#090A0F';
  const bezelStroke = darkBgFrame ? 'rgba(255,255,255,0.16)' : '#191C24';
  return `
    <div id="${id}" class="phone-shell">
      <div class="phone-frame" style="background:${bezelBg};border-color:${bezelStroke};">
        <div class="phone-screen" style="background:#090A0F;">
          <img id="${id}-img" class="screen-img" src="${imgSrc}" alt="" />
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

  .beat {
    position: absolute;
    inset: 0;
    width: ${BASE_W}px;
    height: ${BASE_H}px;
    overflow: hidden;
    display: none;
  }

  /* UNCLIPPED EXACT 390:844 FLAT PHONE MOCKUP (0% clipping, zero 3D/glow) */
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
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }

  .split-stage {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '78px 56px 56px 56px' : '0 120px'};
    gap: ${IS_VERTICAL ? '34px' : '78px'};
  }
  .copy-col {
    width: ${IS_VERTICAL ? '100%' : '820px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: ${IS_VERTICAL ? '20px' : '24px'};
  }
  .phone-col {
    position: relative;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    will-change: transform, opacity;
  }

  .eyebrow-dark {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 999px;
    background: #13151E;
    border: 1.5px solid rgba(255,255,255,0.14);
    color: #10B981;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 18 : 16}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .eyebrow-light {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 999px;
    background: #090A0F;
    color: #FFFFFF;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 18 : 16}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .dot-em {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    background: #10B981;
  }
  .h-display {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 54 : 60}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
  }

  /* =========================================================
     BEAT 1 · SYMBOL BUILD (00.0 - 05.0s) · #090A0F
     ========================================================= */
  #beat-1 {
    background: #090A0F;
  }
  .b1-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 38 : 30}px;
  }
  .b1-wordmark {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 78 : 68}px;
    letter-spacing: 0.24em;
    color: #FFFFFF;
    text-indent: 0.24em;
  }

  /* =========================================================
     BEAT 2 · KINETIC HOOK (05.0 - 10.0s)
     ========================================================= */
  #beat-2 {
    background: #090A0F;
  }
  .b2-shape {
    position: absolute;
    pointer-events: none;
  }
  .b2-field {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 34px;
    padding: 0 56px;
    z-index: 5;
  }
  .b2-headline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 104 : 124}px;
    letter-spacing: -0.04em;
    line-height: 1.04;
    text-align: center;
  }
  .b2-pill {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    padding: 12px 24px;
    border-radius: 999px;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 20 : 18}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  /* =========================================================
     BEAT 3 · 3 QUICK UI MOMENTS (10.0 - 20.0s)
     ========================================================= */
  .flat-card-dark {
    width: 100%;
    padding: ${IS_VERTICAL ? '18px 22px' : '22px 28px'};
    border-radius: 20px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.12);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .flat-card-light {
    width: 100%;
    padding: ${IS_VERTICAL ? '18px 22px' : '22px 28px'};
    border-radius: 20px;
    background: #FFFFFF;
    border: 2px solid #E2E8F0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .card-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 14px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #94A3B8;
  }
  .card-val {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 32 : 38}px;
    letter-spacing: -0.03em;
    color: #FFFFFF;
  }
  .val-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .chain-strip {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: ${IS_VERTICAL ? 'center' : 'flex-start'};
    gap: 10px;
  }
  .chain-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px 8px 10px;
    border-radius: 999px;
    background: #090A0F;
    border: 2px solid rgba(255,255,255,0.14);
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 17px;
    color: #FFFFFF;
  }

  /* GTBank tap highlight on bank-picker-dark.png (Row 2 Col 1) */
  #b3-gt-hl {
    position: absolute;
    left: 4.0%;
    top: 41.0%;
    width: 29.0%;
    height: 11.4%;
    border-radius: 16px;
    border: 4px solid #10B981;
    pointer-events: none;
    z-index: 6;
    opacity: 0;
  }
  #b3-gt-ring {
    position: absolute;
    left: 18.5%;
    top: 46.7%;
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
  #b3-gt-dot {
    position: absolute;
    left: 18.5%;
    top: 46.7%;
    width: 30px;
    height: 30px;
    margin-left: -15px;
    margin-top: -15px;
    border-radius: 999px;
    background: #10B981;
    pointer-events: none;
    z-index: 8;
    opacity: 0;
  }

  /* =========================================================
     BEAT 4 · HERO SEND MOMENT (20.0 - 30.0s)
     ========================================================= */
  #beat-4 {
    background: #090A0F;
  }
  /* Live flat interactive overlays inside Send Fiat phone */
  #b4-form-overlay {
    position: absolute;
    inset: 0;
    background: #090A0F;
    padding: 24px 20px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    z-index: 5;
  }
  .in-app-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 8px;
  }
  .in-app-back {
    width: 38px;
    height: 38px;
    border-radius: 999px;
    background: #13151E;
    border: 1.5px solid rgba(255,255,255,0.12);
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px;
  }
  .in-app-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 19px;
    color: #FFFFFF;
  }
  .in-app-card {
    background: #13151E;
    border: 1.5px solid rgba(255,255,255,0.12);
    border-radius: 20px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .in-app-lbl {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 12px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #94A3B8;
  }
  .in-app-amt {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 34px;
    color: #FFFFFF;
    letter-spacing: -0.03em;
  }
  .in-app-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 14px;
    color: #CBD5E1;
    padding: 8px 0;
    border-top: 1px solid rgba(255,255,255,0.08);
  }
  .in-app-cta {
    width: 100%;
    height: 54px;
    border-radius: 999px;
    background: #10B981;
    color: #090A0F;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 17px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  #b4-review-sheet {
    position: absolute;
    inset: 0;
    background: #090A0F;
    padding: 24px 20px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    z-index: 8;
    opacity: 0;
  }
  #b4-confirm-ring {
    position: absolute;
    left: 50%;
    bottom: 50px;
    width: 84px;
    height: 84px;
    margin-left: -42px;
    margin-bottom: -42px;
    border-radius: 999px;
    border: 5px solid #FFFFFF;
    pointer-events: none;
    z-index: 12;
    opacity: 0;
  }

  #b4-sent-circle {
    position: absolute;
    border-radius: 999px;
    background: #10B981;
    pointer-events: none;
    z-index: 20;
    display: none;
  }
  #b4-sent-layer {
    position: absolute;
    inset: 0;
    background: #10B981;
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 36 : 30}px;
    z-index: 25;
    padding: 0 64px;
  }
  .sent-check {
    width: ${IS_VERTICAL ? 180 : 160}px;
    height: ${IS_VERTICAL ? 180 : 160}px;
    border-radius: 999px;
    background: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .sent-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 96 : 108}px;
    letter-spacing: -0.04em;
    color: #FFFFFF;
    text-align: center;
  }
  .sent-pill {
    display: inline-flex;
    align-items: center;
    gap: 16px;
    padding: ${IS_VERTICAL ? '20px 36px 20px 24px' : '18px 40px 18px 24px'};
    border-radius: 999px;
    background: #090A0F;
    color: #FFFFFF;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 32 : 38}px;
    letter-spacing: -0.03em;
  }
  .sent-meta {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 22 : 21}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #090A0F;
  }

  /* =========================================================
     BEAT 5 · THEMES IN ONE CONTINUOUS TAKE (30.0 - 37.0s)
     ========================================================= */
  #beat-5 {
    background: #F8FAFC;
  }
  .theme-dots {
    display: inline-flex;
    align-items: center;
    gap: 12px;
  }
  .t-dot {
    width: 34px;
    height: 10px;
    border-radius: 999px;
  }
  .t-pill {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    padding: 15px 30px 15px 18px;
    border-radius: 999px;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 25px;
  }

  /* =========================================================
     BEAT 6 · OUTRO & 2.0s STILL HOLD (37.0 - 45.0s) · #090A0F
     ========================================================= */
  #beat-6 {
    background: #090A0F;
  }
  .b6-lockup {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 0 56px;
    gap: ${IS_VERTICAL ? 30 : 24}px;
    z-index: 10;
  }
  .b6-brand {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: ${IS_VERTICAL ? 24 : 18}px;
  }
  .b6-wordmark {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 66 : 56}px;
    letter-spacing: 0.22em;
    color: #FFFFFF;
    text-indent: 0.22em;
  }
  .b6-tagline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 60 : 66}px;
    line-height: 1.06;
    letter-spacing: -0.04em;
    color: #FFFFFF;
    text-align: center;
  }
  .b6-badges {
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 16 : 22}px;
    margin-top: 8px;
  }
  .soon-pill {
    min-width: ${IS_VERTICAL ? 430 : 356}px;
    height: ${IS_VERTICAL ? 78 : 70}px;
    border-radius: 999px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.14);
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 0 28px;
  }
  .soon-platform {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 23 : 21}px;
    color: #FFFFFF;
  }
  .soon-sep { color: #475569; font-size: 20px; }
  .soon-tag {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 16 : 15}px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #94A3B8;
  }
  .b6-footnote {
    position: absolute;
    bottom: ${IS_VERTICAL ? 64 : 38}px;
    left: 0;
    right: 0;
    text-align: center;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 18 : 15}px;
    letter-spacing: 0.06em;
    color: #64748B;
  }
</style>
</head>
<body>
<div id="stage">

  <!-- BEAT 1 · SYMBOL BUILD (00.0 - 05.0s) -->
  <section id="beat-1" class="beat">
    <div class="b1-center">
      <div id="b1-sym">${flowingArcsSvg('b1', true, IS_VERTICAL ? 420 : 340)}</div>
      <div id="b1-wm" class="b1-wordmark">KUDI</div>
    </div>
  </section>

  <!-- BEAT 2 · KINETIC HOOK (05.0 - 10.0s) -->
  <section id="beat-2" class="beat">
    <div id="b2-bg-em" class="b2-shape" style="background:#10B981;border-radius:999px;"></div>
    <div id="b2-bg-lt" class="b2-shape" style="background:#F8FAFC;"></div>

    <div id="b2-f1" class="b2-field">
      <div id="b2-p1" class="b2-pill" style="background:#13151E;color:#34D399;border:1.5px solid rgba(255,255,255,0.14);">
        ${iconUsdc(34)}${iconUsdt(34)}<span>USDC · USDT · AUSD</span>
      </div>
      <div class="b2-headline" style="color:#FFFFFF;">${kineticWords('b2w1', ['Crypto', 'in.'])}</div>
    </div>

    <div id="b2-f2" class="b2-field">
      <div id="b2-p2" class="b2-pill" style="background:#090A0F;color:#FFFFFF;">
        ${iconFiat(34)}<span>INSTANT LOCAL FIAT</span>
      </div>
      <div class="b2-headline" style="color:#090A0F;">${kineticWords('b2w2', ['Fiat', 'out.'])}</div>
    </div>

    <div id="b2-f3" class="b2-field">
      <div class="b2-headline" style="color:#090A0F;">${kineticWords('b2w3', ['Your', 'move.'], { 1: '#10B981' })}</div>
      <div id="b2-emblem">${flowingArcsSvg('b2', false, IS_VERTICAL ? 124 : 100)}</div>
    </div>
  </section>

  <!-- BEAT 3 · 3 QUICK UI MOMENTS (10.0 - 20.0s) -->
  <section id="beat-3" class="beat">
    <!-- 3A: Deposit USDC (10.0 - 13.3s, #111318) -->
    <div id="b3-a" class="split-stage" style="background:#111318;">
      <div class="copy-col">
        <div id="b3a-ey" class="eyebrow-dark"><span class="dot-em"></span><span>INSTANT DEPOSIT</span></div>
        <h2 class="h-display" style="color:#FFFFFF;">${kineticWords('b3at', ['Deposit', 'USDC.'], { 1: '#10B981' })}</h2>
        <div id="b3a-chains" class="chain-strip">
          <span class="chain-chip">${iconSolana(28)}<span>Solana</span></span>
          <span class="chain-chip">${iconMonad(28)}<span>Monad</span></span>
          <span class="chain-chip">${iconUsdc(28)}<span>USDC</span></span>
        </div>
        <div id="b3a-card" class="flat-card-dark">
          <span class="card-label">SOLANA DEPOSIT ADDRESS</span>
          <div class="val-row">${iconUsdc(36)}<span class="card-val mono">7xK2...9fQ</span></div>
          <span class="card-label" style="color:#10B981;">BALANCE · $1,240.50 USDC</span>
        </div>
      </div>
      <div id="b3a-ph" class="phone-col">
        ${flatPhone({ id: 'b3-ph-a', imgSrc: IMAGES.depositDark, darkBgFrame: true })}
      </div>
    </div>

    <!-- 3B: Live Rates (13.3 - 16.6s, #090A0F) -->
    <div id="b3-b" class="split-stage" style="background:#090A0F;">
      <div class="copy-col">
        <div id="b3b-ey" class="eyebrow-dark" style="border-color:#10B981;">
          <span id="b3b-dot" class="dot-em"></span><span>LIVE MARKET RATE</span>
        </div>
        <h2 class="h-display" style="color:#FFFFFF;">${kineticWords('b3bt', ['Real-time', 'rates.', '<br/>', 'Zero', 'spread.'], { 3: '#10B981', 4: '#10B981' })}</h2>
        <div id="b3b-card" class="flat-card-dark" style="border-color:rgba(16,185,129,0.5);">
          <span class="card-label">USD / FIAT ENGINE</span>
          <span class="card-val mono">₦1,585.50 <span style="color:#10B981;font-size:24px;">/ USDC</span></span>
        </div>
      </div>
      <div id="b3b-ph" class="phone-col">
        ${flatPhone({ id: 'b3-ph-b', imgSrc: IMAGES.ratesDark, darkBgFrame: true })}
      </div>
    </div>

    <!-- 3C: Bank Picker + GTBank Tap (16.6 - 20.0s, #F8FAFC) -->
    <div id="b3-c" class="split-stage" style="background:#F8FAFC;">
      <div class="copy-col">
        <div id="b3c-ey" class="eyebrow-light"><span class="dot-em"></span><span>41 LOCAL BANKS</span></div>
        <h2 class="h-display" style="color:#090A0F;">${kineticWords('b3ct', ['Pick', 'any', 'bank.', '<br/>', 'One', 'tap.'], { 4: '#10B981', 5: '#10B981' })}</h2>
        <div id="b3c-card" class="flat-card-light">
          <span class="card-label" style="color:#475569;">SELECTED RECIPIENT BANK</span>
          <span class="card-val mono" style="color:#090A0F;">GTBank <span style="color:#10B981;">✓</span></span>
        </div>
      </div>
      <div id="b3c-ph" class="phone-col">
        ${flatPhone({
          id: 'b3-ph-c',
          imgSrc: IMAGES.bankPickerDark,
          darkBgFrame: false,
          extraInner: `
            <div id="b3-gt-hl"></div>
            <div id="b3-gt-ring"></div>
            <div id="b3-gt-dot"></div>
          `,
        })}
      </div>
    </div>
  </section>

  <!-- BEAT 4 · HERO SEND MOMENT (20.0 - 30.0s) -->
  <section id="beat-4" class="beat">
    <div id="b4-main" class="split-stage" style="background:#090A0F;">
      <div class="copy-col">
        <div id="b4-ey" class="eyebrow-dark"><span class="dot-em"></span><span id="b4-ey-txt">SEND FIAT</span></div>
        <h2 class="h-display" style="color:#FFFFFF;">${kineticWords('b4t', ['Send', '$45.00.', '<br/>', 'Arrive', 'in', 'seconds.'], { 1: '#10B981', 5: '#10B981' })}</h2>
        <div id="b4-card" class="flat-card-dark" style="border-color:rgba(16,185,129,0.45);">
          <span class="card-label">RECIPIENT · GTBANK ••••4821</span>
          <span class="card-val mono" style="font-size:${IS_VERTICAL ? 28 : 34}px;">Adaeze O.</span>
          <div class="val-row" style="margin-top:4px;">
            ${iconUsdc(32)}<span class="mono" style="color:#CBD5E1;font-size:24px;">$45.00</span>
            <span style="color:#10B981;font-size:24px;">→</span>
            ${iconFiat(32)}<span id="b4-fiat-amt" class="mono" style="color:#10B981;font-size:26px;">₦71,347.50</span>
          </div>
        </div>
      </div>

      <div id="b4-ph-col" class="phone-col">
        ${flatPhone({
          id: 'b4-ph',
          imgSrc: IMAGES.sendFiatDark,
          darkBgFrame: true,
          extraInner: `
            <div id="b4-form-overlay">
              <div>
                <div class="in-app-top">
                  <span class="in-app-back">←</span>
                  <span class="in-app-title">Send Fiat</span>
                  <span style="width:38px;"></span>
                </div>
                <div class="in-app-card" style="margin-top:20px;">
                  <span class="in-app-lbl">AMOUNT (USDC)</span>
                  <span id="b4-in-usd" class="in-app-amt mono">$45.00</span>
                  <div class="in-app-row"><span>Recipient receives</span><span id="b4-in-fiat" style="color:#10B981;">₦71,347.50</span></div>
                  <div class="in-app-row"><span>Rate</span><span>₦1,585.50 / USDC</span></div>
                </div>
                <div class="in-app-card" style="margin-top:14px;">
                  <span class="in-app-lbl">RECIPIENT</span>
                  <div class="in-app-row" style="border:none;padding:0;"><span style="color:#FFFFFF;font-size:17px;">Adaeze O.</span><span style="color:#10B981;">GTBank</span></div>
                  <span class="mono" style="font-size:14px;color:#94A3B8;">Account ••••4821</span>
                </div>
              </div>
              <div class="in-app-cta">Review Transfer</div>
            </div>

            <div id="b4-review-sheet">
              <div>
                <div class="in-app-top">
                  <span class="in-app-back">←</span>
                  <span class="in-app-title">Review</span>
                  <span style="width:38px;"></span>
                </div>
                <div class="in-app-card" style="margin-top:22px;border-color:#10B981;">
                  <span class="in-app-lbl" style="color:#10B981;">CONFIRM PAYOUT</span>
                  <span class="in-app-amt mono" style="color:#10B981;">₦71,347.50</span>
                  <div class="in-app-row"><span>You send</span><span style="color:#FFFFFF;">$45.00 USDC</span></div>
                  <div class="in-app-row"><span>Recipient</span><span style="color:#FFFFFF;">Adaeze O.</span></div>
                  <div class="in-app-row"><span>Bank</span><span style="color:#FFFFFF;">GTBank ••••4821</span></div>
                  <div class="in-app-row"><span>Rate</span><span>₦1,585.50 / USDC</span></div>
                  <div class="in-app-row"><span>Fee</span><span style="color:#10B981;">$0.00</span></div>
                </div>
              </div>
              <div id="b4-confirm-btn" class="in-app-cta">Confirm &amp; Send</div>
            </div>
            <div id="b4-confirm-ring"></div>
          `,
        })}
      </div>
    </div>

    <div id="b4-sent-circle"></div>

    <div id="b4-sent-layer">
      <div id="b4-check-circle" class="sent-check">
        <svg width="${IS_VERTICAL ? 92 : 82}" height="${IS_VERTICAL ? 92 : 82}" viewBox="0 0 96 96" fill="none">
          <path id="b4-check-path" d="M 20 50 L 40 70 L 76 28" stroke="#10B981" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="104" stroke-dashoffset="104"/>
        </svg>
      </div>
      <div class="sent-title">${kineticWords('b4s', ['Sent'])}</div>
      <div id="b4-sent-pill" class="sent-pill mono">
        ${iconFiat(IS_VERTICAL ? 44 : 48)}
        <span>₦71,347.50 to GTBank</span>
      </div>
      <div id="b4-sent-meta" class="sent-meta">ADAEZE O. · ••••4821 · INSTANT FIAT RAIL</div>
    </div>
  </section>

  <!-- BEAT 5 · THEMES IN ONE CONTINUOUS TAKE (30.0 - 37.0s) -->
  <section id="beat-5" class="beat">
    <div id="b5-stage" class="split-stage">
      <div class="copy-col">
        <div id="b5-dots" class="theme-dots">
          <span id="b5-d0" class="t-dot"></span>
          <span id="b5-d1" class="t-dot"></span>
          <span id="b5-d2" class="t-dot"></span>
        </div>
        <h2 id="b5-title" class="h-display">Light Mode</h2>
        <div id="b5-pill" class="t-pill">
          <span id="b5-pill-icon"></span>
          <span id="b5-pill-txt">Solana USDC</span>
        </div>
      </div>

      <div id="b5-ph-col" class="phone-col">
        <div class="phone-shell">
          <div id="b5-frame" class="phone-frame" style="background:#090A0F;border-color:#191C24;">
            <div class="phone-screen" style="background:#FFFFFF;">
              <img id="b5-img-0" class="screen-img" src="${IMAGES.themeLightHome}" alt="" style="z-index:1;opacity:1;" />
              <img id="b5-img-1" class="screen-img" src="${IMAGES.themeEmeraldDarkHome}" alt="" style="z-index:2;opacity:0;" />
              <img id="b5-img-2" class="screen-img" src="${IMAGES.themeIndigoLightHome}" alt="" style="z-index:3;opacity:0;" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- BEAT 6 · OUTRO & 2.0s STILL HOLD (37.0 - 45.0s) -->
  <section id="beat-6" class="beat">
    <div class="b6-lockup">
      <div class="b6-brand">
        <div id="b6-sym">${flowingArcsSvg('b6', true, IS_VERTICAL ? 290 : 230)}</div>
        <div id="b6-wm" class="b6-wordmark">KUDI</div>
      </div>

      <div class="b6-tagline">
        ${
          IS_VERTICAL
            ? kineticWords('b6t', ['Crypto', 'in.', '<br/>', 'Fiat', 'out.'], { 3: '#10B981', 4: '#10B981' })
            : kineticWords('b6t', ['Crypto', 'in.', 'Fiat', 'out.'], { 2: '#10B981', 3: '#10B981' })
        }
      </div>

      <div id="b6-badges" class="b6-badges">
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

    <div id="b6-foot" class="b6-footnote">Rates illustrative. Availability may vary.</div>
  </section>

</div>

<script>
  const IS_V = ${IS_VERTICAL ? 'true' : 'false'};
  const W = ${BASE_W};
  const H = ${BASE_H};

  const ICON_SOL = \`${iconSolana(34)}\`;
  const ICON_MON = \`${iconMonad(34)}\`;
  const ICON_FIAT = \`${iconFiat(34)}\`;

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
    const bump = Math.sin(u * Math.PI) * 0.06 * (1 - u * 0.25);
    return base + bump;
  };

  function showOnlyBeat(num) {
    for (let i = 1; i <= 6; i++) {
      $('beat-' + i).style.display = i === num ? 'block' : 'none';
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

  function animateArcs(prefix, p1, p2, p3, o1, o2, o3, distScale = 1.0) {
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

  function formatMoney(v) {
    return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  window.renderFrame = function renderFrame(t) {
    // =========================================================
    // BEAT 1 · SYMBOL BUILD (00.0 - 05.0s) · #090A0F
    // =========================================================
    if (t < 5.0) {
      showOnlyBeat(1);
      const p1 = easeOut(norm(t, 0.20, 1.10));
      const p2 = easeOut(norm(t, 0.265, 1.165));
      const p3 = easeOut(norm(t, 0.33, 1.23));
      animateArcs('b1', p1, p2, p3, clamp01(norm(t, 0.20, 0.40)), clamp01(norm(t, 0.265, 0.465)), clamp01(norm(t, 0.33, 0.53)), 1.0);
      const snap = norm(t, 1.05, 1.85);
      $('b1-sym').style.transform = \`scale(\${(1 + Math.sin(snap * Math.PI) * 0.055 * (1 - snap * 0.3)).toFixed(4)})\`;
      const wmP = easeOut(norm(t, 1.45, 2.20));
      $('b1-wm').style.transform = \`translateY(\${lerp(34, 0, wmP).toFixed(1)}px)\`;
      $('b1-wm').style.opacity = clamp01(norm(t, 1.45, 1.75)).toFixed(4);
      return;
    }

    // =========================================================
    // BEAT 2 · KINETIC HOOK (05.0 - 10.0s)
    // 5.0-6.66s: Crypto in. (#090A0F)
    // 6.66-8.33s: Fiat out. (#10B981)
    // 8.33-10.0s: Your move. (#F8FAFC)
    // =========================================================
    if (t < 10.0) {
      showOnlyBeat(2);
      const diag = Math.hypot(W, H) * 1.18;

      const bgEm = $('b2-bg-em');
      if (t >= 6.66) {
        const pEm = easeOut(norm(t, 6.66, 7.04));
        const d = lerp(90, diag, pEm);
        bgEm.style.display = 'block';
        bgEm.style.width = d.toFixed(1) + 'px';
        bgEm.style.height = d.toFixed(1) + 'px';
        bgEm.style.left = (W * 0.5 - d * 0.5).toFixed(1) + 'px';
        bgEm.style.top = (H * 0.5 - d * 0.5).toFixed(1) + 'px';
      } else {
        bgEm.style.display = 'none';
      }

      const bgLt = $('b2-bg-lt');
      if (t >= 8.33) {
        const pLt = easeOut(norm(t, 8.33, 8.70));
        const bw = lerp(90, W + 40, pLt);
        bgLt.style.display = 'block';
        bgLt.style.width = bw.toFixed(1) + 'px';
        bgLt.style.height = H + 'px';
        bgLt.style.left = (W * 0.5 - bw * 0.5).toFixed(1) + 'px';
        bgLt.style.top = '0px';
      } else {
        bgLt.style.display = 'none';
      }

      $('b2-f1').style.display = t < 6.66 ? 'flex' : 'none';
      $('b2-f2').style.display = t >= 6.66 && t < 8.33 ? 'flex' : 'none';
      $('b2-f3').style.display = t >= 8.33 ? 'flex' : 'none';

      if (t < 6.66) {
        const pp = easeOut(norm(t, 5.04, 5.44));
        $('b2-p1').style.transform = \`translateY(\${lerp(36, 0, pp).toFixed(1)}px)\`;
        $('b2-p1').style.opacity = clamp01(norm(t, 5.04, 5.22)).toFixed(4);
        revealWords('b2w1', [0, 1], t, 5.10, 0.42, 0.065);
      } else if (t < 8.33) {
        const pp = easeOut(norm(t, 6.72, 7.12));
        $('b2-p2').style.transform = \`translateY(\${lerp(36, 0, pp).toFixed(1)}px)\`;
        $('b2-p2').style.opacity = clamp01(norm(t, 6.72, 6.90)).toFixed(4);
        revealWords('b2w2', [0, 1], t, 6.78, 0.42, 0.065);
      } else {
        revealWords('b2w3', [0, 1], t, 8.40, 0.42, 0.065);
        const e1 = easeOvershoot(norm(t, 8.54, 9.08));
        const e2 = easeOvershoot(norm(t, 8.60, 9.14));
        const e3 = easeOvershoot(norm(t, 8.66, 9.20));
        animateArcs('b2', e1, e2, e3, clamp01(norm(t, 8.54, 8.72)), clamp01(norm(t, 8.60, 8.78)), clamp01(norm(t, 8.66, 8.84)), 0.35);
      }
      return;
    }

    // =========================================================
    // BEAT 3 · 3 QUICK UI MOMENTS (10.0 - 20.0s)
    // 3A: 10.0-13.3s Deposit USDC (#111318)
    // 3B: 13.3-16.6s Live Rates (#090A0F)
    // 3C: 16.6-20.0s Bank Picker + GTBank tap (#F8FAFC)
    // =========================================================
    if (t < 20.0) {
      showOnlyBeat(3);
      const isA = t < 13.33;
      const isB = t >= 13.33 && t < 16.66;
      const isC = t >= 16.66;

      $('b3-a').style.display = isA ? 'flex' : 'none';
      $('b3-b').style.display = isB ? 'flex' : 'none';
      $('b3-c').style.display = isC ? 'flex' : 'none';

      if (isA) {
        const ey = easeOut(norm(t, 10.06, 10.56));
        $('b3a-ey').style.transform = \`translateY(\${lerp(28, 0, ey).toFixed(1)}px)\`;
        $('b3a-ey').style.opacity = clamp01(norm(t, 10.06, 10.26)).toFixed(4);
        revealWords('b3at', [0, 1], t, 10.12, 0.40, 0.06);
        const ch = easeOut(norm(t, 10.28, 10.80));
        $('b3a-chains').style.transform = \`translateY(\${lerp(30, 0, ch).toFixed(1)}px)\`;
        $('b3a-chains').style.opacity = clamp01(norm(t, 10.28, 10.50)).toFixed(4);
        const cd = easeOut(norm(t, 10.36, 10.90));
        $('b3a-card').style.transform = \`translateY(\${lerp(38, 0, cd).toFixed(1)}px)\`;
        $('b3a-card').style.opacity = clamp01(norm(t, 10.36, 10.60)).toFixed(4);
        const ph = easeOut(norm(t, 10.0, 10.72));
        $('b3a-ph').style.transform = \`translateY(\${lerp(120, 0, ph).toFixed(1)}px) scale(\${lerp(1.0, 1.025, norm(t, 10.0, 13.33)).toFixed(4)})\`;
      } else if (isB) {
        const ey = easeOut(norm(t, 13.38, 13.86));
        $('b3b-ey').style.transform = \`translateY(\${lerp(28, 0, ey).toFixed(1)}px)\`;
        $('b3b-ey').style.opacity = clamp01(norm(t, 13.38, 13.58)).toFixed(4);
        const pulse = 0.45 + 0.55 * Math.sin(t * 6.0);
        $('b3b-dot').style.opacity = pulse.toFixed(3);
        revealWords('b3bt', [0, 1, 3, 4], t, 13.44, 0.40, 0.055);
        const cd = easeOut(norm(t, 13.62, 14.16));
        $('b3b-card').style.transform = \`translateY(\${lerp(38, 0, cd).toFixed(1)}px)\`;
        $('b3b-card').style.opacity = clamp01(norm(t, 13.62, 13.86)).toFixed(4);
        const ph = easeOut(norm(t, 13.33, 14.00));
        $('b3b-ph').style.transform = \`translateY(\${lerp(90, 0, ph).toFixed(1)}px) scale(\${lerp(1.0, 1.025, norm(t, 13.33, 16.66)).toFixed(4)})\`;
      } else if (isC) {
        const ey = easeOut(norm(t, 16.72, 17.20));
        $('b3c-ey').style.transform = \`translateY(\${lerp(28, 0, ey).toFixed(1)}px)\`;
        $('b3c-ey').style.opacity = clamp01(norm(t, 16.72, 16.92)).toFixed(4);
        revealWords('b3ct', [0, 1, 2, 4, 5], t, 16.78, 0.40, 0.05);
        const cd = easeOut(norm(t, 16.98, 17.50));
        $('b3c-card').style.transform = \`translateY(\${lerp(38, 0, cd).toFixed(1)}px)\`;
        $('b3c-card').style.opacity = clamp01(norm(t, 16.98, 17.22)).toFixed(4);
        const ph = easeOut(norm(t, 16.66, 17.30));
        let tapDip = 1.0;
        if (t >= 18.70 && t < 19.06) tapDip = 1.0 - Math.sin(norm(t, 18.70, 19.06) * Math.PI) * 0.035;
        $('b3c-ph').style.transform = \`translateY(\${lerp(90, 0, ph).toFixed(1)}px) scale(\${tapDip.toFixed(4)})\`;

        // GTBank tap ripple at 18.72s
        const hl = $('b3-gt-hl');
        const ring = $('b3-gt-ring');
        const dot = $('b3-gt-dot');
        if (t >= 18.66) {
          const hp = easeOut(norm(t, 18.66, 18.88));
          hl.style.opacity = hp.toFixed(4);
          const rp = easeOut(norm(t, 18.72, 19.44));
          ring.style.opacity = (t < 19.48 ? (1 - rp * 0.85) : 0).toFixed(4);
          ring.style.transform = \`scale(\${lerp(0.35, 1.60, rp).toFixed(3)})\`;
          const dp = norm(t, 18.72, 19.18);
          dot.style.opacity = (t < 19.22 ? (1 - dp * 0.7) : 0).toFixed(4);
        } else {
          hl.style.opacity = '0';
          ring.style.opacity = '0';
          dot.style.opacity = '0';
        }
      }
      return;
    }

    // =========================================================
    // BEAT 4 · HERO SEND MOMENT (20.0 - 30.0s)
    // 20.0-23.0s: Send Fiat form ($0 -> $45.00 -> ₦71,347.50)
    // 23.0-25.5s: Review card + Confirm tap at 25.2s
    // 25.5-30.0s: Flat Emerald "Sent" success screen
    // =========================================================
    if (t < 30.0) {
      showOnlyBeat(4);

      const main = $('b4-main');
      const sentCircle = $('b4-sent-circle');
      const sentLayer = $('b4-sent-layer');

      if (t < 25.86) {
        main.style.display = 'flex';
        const ey = easeOut(norm(t, 20.06, 20.56));
        $('b4-ey').style.transform = \`translateY(\${lerp(28, 0, ey).toFixed(1)}px)\`;
        $('b4-ey').style.opacity = clamp01(norm(t, 20.06, 20.26)).toFixed(4);
        $('b4-ey-txt').textContent = t < 23.0 ? 'SEND FIAT' : 'REVIEW & CONFIRM';
        revealWords('b4t', [0, 1, 3, 4, 5], t, 20.12, 0.40, 0.05);

        const cd = easeOut(norm(t, 20.32, 20.86));
        $('b4-card').style.transform = \`translateY(\${lerp(40, 0, cd).toFixed(1)}px)\`;
        $('b4-card').style.opacity = clamp01(norm(t, 20.32, 20.56)).toFixed(4);

        // Smooth amount count-up $0 -> $45.00 (20.4s -> 22.0s)
        const cp = easeOut(norm(t, 20.4, 22.0));
        const usd = 45.0 * cp;
        const fiat = usd * 1585.5;
        $('b4-in-usd').textContent = '$' + formatMoney(usd);
        $('b4-in-fiat').textContent = '₦' + formatMoney(fiat);
        $('b4-fiat-amt').textContent = '₦' + formatMoney(fiat);

        const ph = easeOut(norm(t, 20.0, 20.70));
        let tapDip = 1.0;
        if (t >= 25.16 && t < 25.50) tapDip = 1.0 - Math.sin(norm(t, 25.16, 25.50) * Math.PI) * 0.035;
        $('b4-ph-col').style.transform = \`translateY(\${lerp(110, 0, ph).toFixed(1)}px) scale(\${tapDip.toFixed(4)})\`;

        // Review sheet slides up at 23.0s
        const rev = $('b4-review-sheet');
        if (t >= 23.0) {
          const rp = easeOut(norm(t, 23.0, 23.52));
          rev.style.opacity = clamp01(norm(t, 23.0, 23.16)).toFixed(4);
          rev.style.transform = \`translateY(\${lerp(100, 0, rp).toFixed(2)}%)\`;
        } else {
          rev.style.opacity = '0';
          rev.style.transform = 'translateY(100%)';
        }

        // Confirm tap ring at 25.18s
        const cr = $('b4-confirm-ring');
        if (t >= 25.18 && t < 25.72) {
          const tp = easeOut(norm(t, 25.18, 25.70));
          cr.style.opacity = (1 - tp).toFixed(4);
          cr.style.transform = \`scale(\${lerp(0.4, 1.7, tp).toFixed(3)})\`;
        } else {
          cr.style.opacity = '0';
        }
      } else {
        main.style.display = 'none';
      }

      if (t >= 25.50 && t < 25.88) {
        const exp = easeOut(norm(t, 25.50, 25.88));
        const maxD = Math.hypot(W, H) * 2.2;
        const d = lerp(40, maxD, exp);
        const cx = IS_V ? W * 0.5 : W * 0.74;
        const cy = IS_V ? H * 0.78 : H * 0.76;
        sentCircle.style.display = 'block';
        sentCircle.style.width = d.toFixed(1) + 'px';
        sentCircle.style.height = d.toFixed(1) + 'px';
        sentCircle.style.left = (cx - d * 0.5).toFixed(1) + 'px';
        sentCircle.style.top = (cy - d * 0.5).toFixed(1) + 'px';
      } else {
        sentCircle.style.display = 'none';
      }

      if (t >= 25.82) {
        sentLayer.style.display = 'flex';
        const cPop = easeOvershoot(norm(t, 25.84, 26.32));
        $('b4-check-circle').style.transform = \`scale(\${lerp(0.35, 1.0, cPop).toFixed(4)})\`;
        $('b4-check-circle').style.opacity = clamp01(norm(t, 25.84, 25.98)).toFixed(4);

        const st = easeOut(norm(t, 26.00, 26.54));
        $('b4-check-path').style.strokeDashoffset = (104 * (1 - st)).toFixed(2);
        revealWords('b4s', [0], t, 25.98, 0.42, 0.06);

        const p1 = easeOut(norm(t, 26.08, 26.58));
        $('b4-sent-pill').style.transform = \`translateY(\${lerp(36, 0, p1).toFixed(1)}px)\`;
        $('b4-sent-pill').style.opacity = clamp01(norm(t, 26.08, 26.30)).toFixed(4);

        const p2 = easeOut(norm(t, 26.18, 26.68));
        $('b4-sent-meta').style.transform = \`translateY(\${lerp(24, 0, p2).toFixed(1)}px)\`;
        $('b4-sent-meta').style.opacity = clamp01(norm(t, 26.18, 26.40)).toFixed(4);
      } else {
        sentLayer.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // BEAT 5 · THEMES IN ONE CONTINUOUS TAKE (30.0 - 37.0s)
    // 30.0-32.33s: Light (#F8FAFC)
    // 32.33-34.66s: Emerald Dark (#090A0F)
    // 34.66-37.0s: Indigo Light (#F8FAFC)
    // =========================================================
    if (t < 37.0) {
      showOnlyBeat(5);
      const idx = t < 32.33 ? 0 : t < 34.66 ? 1 : 2;
      const stage = $('b5-stage');
      const title = $('b5-title');
      const pill = $('b5-pill');
      const pIcon = $('b5-pill-icon');
      const pTxt = $('b5-pill-txt');
      const frame = $('b5-frame');

      const configs = [
        { bg: '#F8FAFC', ink: '#090A0F', name: 'Light Mode', pillBg: '#090A0F', pillInk: '#FFFFFF', icon: ICON_SOL, txt: 'Solana USDC', frameBg: '#090A0F', frameBr: '#191C24', activeDot: '#10B981', idleDot: '#CBD5E1' },
        { bg: '#090A0F', ink: '#FFFFFF', name: 'Emerald Dark', pillBg: '#10B981', pillInk: '#090A0F', icon: ICON_MON, txt: 'Monad AUSD', frameBg: '#13151E', frameBr: 'rgba(255,255,255,0.16)', activeDot: '#10B981', idleDot: '#191C24' },
        { bg: '#F8FAFC', ink: '#090A0F', name: 'Indigo Light', pillBg: '#818CF8', pillInk: '#090A0F', icon: ICON_FIAT, txt: 'Instant Fiat Rails', frameBg: '#090A0F', frameBr: '#191C24', activeDot: '#818CF8', idleDot: '#CBD5E1' },
      ];
      const c = configs[idx];

      stage.style.background = c.bg;
      title.style.color = c.ink;
      title.textContent = c.name;
      pill.style.background = c.pillBg;
      pill.style.color = c.pillInk;
      pIcon.innerHTML = c.icon;
      pTxt.textContent = c.txt;
      frame.style.background = c.frameBg;
      frame.style.borderColor = c.frameBr;

      for (let i = 0; i < 3; i++) {
        $('b5-d' + i).style.background = i === idx ? c.activeDot : c.idleDot;
      }

      // Live UI recolor on the single steady phone
      $('b5-img-0').style.opacity = '1';
      $('b5-img-1').style.opacity = t >= 32.33 ? clamp01(norm(t, 32.33, 32.65)).toFixed(4) : '0';
      $('b5-img-2').style.opacity = t >= 34.66 ? clamp01(norm(t, 34.66, 34.98)).toFixed(4) : '0';

      const phIn = easeOut(norm(t, 30.0, 30.55));
      const beatStart = idx === 0 ? 30.0 : idx === 1 ? 32.33 : 34.66;
      const microPop = 1 + Math.sin(norm(t, beatStart, beatStart + 0.35) * Math.PI) * 0.018;
      $('b5-ph-col').style.transform = \`translateY(\${lerp(70, 0, phIn).toFixed(1)}px) scale(\${microPop.toFixed(4)})\`;
      return;
    }

    // =========================================================
    // BEAT 6 · OUTRO & 2.0s STILL HOLD (37.0 - 45.0s) · #090A0F
    // =========================================================
    showOnlyBeat(6);
    const t6 = Math.min(t, 43.0); // Final 2.0s (43.0 - 45.0s) held 100% still

    const s1 = easeOvershoot(norm(t6, 37.15, 37.95));
    const s2 = easeOvershoot(norm(t6, 37.215, 38.015));
    const s3 = easeOvershoot(norm(t6, 37.28, 38.08));
    animateArcs('b6', s1, s2, s3, clamp01(norm(t6, 37.15, 37.35)), clamp01(norm(t6, 37.215, 37.415)), clamp01(norm(t6, 37.28, 37.48)), 0.6);

    const wmP = easeOut(norm(t6, 38.10, 38.75));
    $('b6-wm').style.transform = \`translateY(\${lerp(30, 0, wmP).toFixed(1)}px)\`;
    $('b6-wm').style.opacity = clamp01(norm(t6, 38.10, 38.35)).toFixed(4);

    revealWords('b6t', IS_V ? [0, 1, 3, 4] : [0, 1, 2, 3], t6, 38.35, 0.44, 0.065);

    const bgP = easeOut(norm(t6, 38.75, 39.45));
    $('b6-badges').style.transform = \`translateY(\${lerp(34, 0, bgP).toFixed(1)}px)\`;
    $('b6-badges').style.opacity = clamp01(norm(t6, 38.75, 39.05)).toFixed(4);

    $('b6-foot').style.opacity = clamp01(norm(t6, 39.20, 39.70)).toFixed(4);
  };
</script>
</body>
</html>`;

async function main() {
  console.log(
    `[KUDI Film 01 Brand Hero 45s] ASPECT=${ASPECT} (${WIDTH}x${HEIGHT} @ ${FPS}fps, ${TOTAL_FRAMES} frames, scale=${SCALE_FACTOR}) -> ${OUT_DIR}`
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
    console.log(`[KUDI Film 01] Saved preview ${file} (t=${t.toFixed(2)}s)`);
  }

  if (PREVIEW_ONLY) {
    await browser.close();
    console.log(`[KUDI Film 01] ASPECT=${ASPECT} PREVIEW_ONLY=1 complete.`);
    return;
  }

  console.log(`[KUDI Film 01] Encoding ${TOTAL_FRAMES} frames -> ${OUTPUT_WEBM}...`);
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

    if ((i + 1) % 108 === 0 || i === TOTAL_FRAMES - 1) {
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[KUDI Film 01] ${ASPECT} Frame ${i + 1}/${TOTAL_FRAMES} (t=${t.toFixed(2)}s) — ${elapsed}s elapsed`
      );
    }
  }

  ffmpeg.stdin.end();
  await ffmpegExit;
  await browser.close();

  const stat = fs.statSync(OUTPUT_WEBM);
  console.log(
    `[KUDI Film 01] DONE! ${OUTPUT_WEBM} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`
  );
}

main().catch((err) => {
  console.error('[KUDI Film 01] ERROR:', err);
  process.exit(1);
});
