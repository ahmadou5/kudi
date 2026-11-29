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
  process.env.OUT_DIR ||
  '/home/ahmadou/metropolis/brand-studio/campaign-suite/film-02-two-ways-to-send';

const ASPECT = (process.env.ASPECT || '16x9').toLowerCase() === '9x16' ? '9x16' : '16x9';
const IS_VERTICAL = ASPECT === '9x16';

const BASE_W = IS_VERTICAL ? 1080 : 1920;
const BASE_H = IS_VERTICAL ? 1920 : 1080;

const SCALE = Number(process.env.SCALE || 1);
const WIDTH = Number(process.env.WIDTH || BASE_W * SCALE);
const HEIGHT = Number(process.env.HEIGHT || BASE_H * SCALE);
const SCALE_FACTOR = WIDTH / BASE_W;

const FPS = Number(process.env.FPS || 24);
const DURATION = 45.0;
const TOTAL_FRAMES = Math.round(DURATION * FPS);
const PREVIEW_ONLY = process.env.PREVIEW_ONLY === '1';

const OUTPUT_WEBM = path.join(OUT_DIR, `kudi-film02-two-ways-to-send-${ASPECT}.webm`);

const PREVIEW_TIMES = [
  { file: `preview-${ASPECT}-01-title.png`, t: 2.0 },
  { file: `preview-${ASPECT}-02-crypto-entry.png`, t: 8.8 },
  { file: `preview-${ASPECT}-03-crypto-review.png`, t: 12.2 },
  { file: `preview-${ASPECT}-04-crypto-biometric.png`, t: 15.6 },
  { file: `preview-${ASPECT}-05-crypto-receipt.png`, t: 20.5 },
  { file: `preview-${ASPECT}-06-fiat-entry.png`, t: 24.8 },
  { file: `preview-${ASPECT}-07-bank-picker.png`, t: 28.0 },
  { file: `preview-${ASPECT}-08-name-resolved.png`, t: 32.2 },
  { file: `preview-${ASPECT}-09-fiat-review.png`, t: 35.0 },
  { file: `preview-${ASPECT}-10-fiat-receipt.png`, t: 38.8 },
  { file: `preview-${ASPECT}-11-outro.png`, t: 44.0 },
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
  sendCrypto: loadDataUri(FOOTAGE_DIR, 'send-crypto-dark.png'),
  sendFiat: loadDataUri(FOOTAGE_DIR, 'send-fiat-dark.png'),
  bankPicker: loadDataUri(FOOTAGE_DIR, 'bank-picker-dark.png'),
  usdc: loadDataUri(LOGOS_DIR, 'usdc.png'),
  solana: loadDataUri(LOGOS_DIR, 'solana.png'),
  ngnc: loadDataUri(LOGOS_DIR, 'ngnc.png'),
};

// Exact Concept 01 — Flowing Arcs SVG paths from brand-studio/logos/v2/concept-1-symbol.svg
const C1_ARC_EMERALD =
  'M 217.292 46.753 A 160 160 0 0 1 414.443 224.268 A 30 30 0 0 1 355.027 215.917 A 100 100 0 0 0 231.808 104.97 A 30 30 0 0 1 217.292 46.753 Z';
const C1_ARC_AMBER =
  'M 456.567 327.102 A 160 160 0 0 1 204.26 409.082 A 30 30 0 0 1 241.199 361.801 A 100 100 0 0 0 398.892 310.564 A 30 30 0 0 1 456.567 327.102 Z';
const C1_ARC_NAVY =
  'M 94.14 394.145 A 160 160 0 0 1 149.298 134.651 A 30 30 0 0 1 171.774 190.282 A 100 100 0 0 0 137.301 352.466 A 30 30 0 0 1 94.14 394.145 Z';

function flowingArcsSvg(idPrefix, darkBg = true, size = 260) {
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

function gtbankBadge(size = 34) {
  const r = Math.round(size * 0.24);
  const sq = Math.round(size * 0.22);
  const fs = Math.round(size * 0.28);
  return `<span style="display:inline-flex;align-items:flex-end;justify-content:center;position:relative;width:${size}px;height:${size}px;border-radius:${r}px;background:#DD4F05;color:#FFFFFF;font-family:'Nunito_700Bold',sans-serif;font-weight:700;font-size:${fs}px;letter-spacing:-0.02em;padding-bottom:${Math.round(size * 0.14)}px;flex-shrink:0;">
    <span style="position:absolute;top:${Math.round(size * 0.16)}px;right:${Math.round(size * 0.16)}px;width:${sq}px;height:${sq}px;border-radius:2px;background:#FFFFFF;"></span>
    GTCO
  </span>`;
}

function iconImg(src, alt, size = 32, bg = 'transparent') {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:${bg};"><img src="${src}" alt="${alt}" /></span>`;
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

// UNCLIPPED EXACT 390:844 FLAT PHONE MOCKUP
const SCREEN_W = IS_VERTICAL ? 402 : 390;
const SCREEN_H = IS_VERTICAL ? 870 : 844;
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
    flex-shrink: 0;
    will-change: transform, opacity;
  }
  .phone-frame {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 46px;
    padding: ${BEZEL_PAD}px;
    border-width: 3px;
    border-style: solid;
  }
  .phone-screen {
    position: relative;
    width: ${SCREEN_W}px;
    height: ${SCREEN_H}px;
    border-radius: 36px;
    overflow: hidden;
    background: #090A0F;
  }
  .screen-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }

  /* Flat Tap Ripples */
  .tap-ring {
    position: absolute;
    width: 72px;
    height: 72px;
    margin-left: -36px;
    margin-top: -36px;
    border-radius: 999px;
    border: 4px solid #10B981;
    pointer-events: none;
    z-index: 40;
    opacity: 0;
  }
  .tap-dot {
    position: absolute;
    width: 22px;
    height: 22px;
    margin-left: -11px;
    margin-top: -11px;
    border-radius: 999px;
    background: #10B981;
    pointer-events: none;
    z-index: 41;
    opacity: 0;
  }

  /* Shared-shape match-cut overlay */
  .match-circle {
    position: absolute;
    border-radius: 999px;
    pointer-events: none;
    z-index: 90;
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
    padding: 0 60px;
  }
  .s1-headline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 76 : 86}px;
    letter-spacing: -0.04em;
    line-height: 1.06;
    color: #F8FAFC;
    text-align: center;
  }
  .s1-pills {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    justify-content: center;
  }
  .s1-pill {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 12px 24px;
    border-radius: 999px;
    background: #111318;
    border: 2px solid #232734;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 22 : 18}px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #F8FAFC;
  }
  .s1-dot {
    width: 11px;
    height: 11px;
    border-radius: 999px;
  }

  /* =========================================================
     SHARED TWO-COLUMN / STACKED STAGE FOR SHOTS 2 & 3
     ========================================================= */
  .flow-stage {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'center' : 'space-between'};
    padding: ${IS_VERTICAL ? '64px 54px' : '0 120px'};
    gap: ${IS_VERTICAL ? '42px' : '76px'};
    z-index: 5;
  }
  .flow-left {
    width: ${IS_VERTICAL ? '100%' : '820px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: ${IS_VERTICAL ? '20px' : '24px'};
  }
  .flow-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 11px 22px;
    border-radius: 999px;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 19 : 16}px;
    letter-spacing: 0.11em;
    text-transform: uppercase;
  }
  .flow-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 58 : 66}px;
    line-height: 1.06;
    letter-spacing: -0.04em;
  }
  .step-strip {
    display: flex;
    flex-wrap: wrap;
    justify-content: ${IS_VERTICAL ? 'center' : 'flex-start'};
    gap: 10px;
    width: 100%;
  }
  .step-chip {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: ${IS_VERTICAL ? '10px 16px' : '11px 18px'};
    border-radius: 14px;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 18 : 17}px;
    letter-spacing: -0.02em;
    border: 2px solid transparent;
  }
  .step-num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 999px;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 13px;
    flex-shrink: 0;
  }
  .context-card {
    width: 100%;
    border-radius: 22px;
    padding: ${IS_VERTICAL ? '22px 26px' : '26px 30px'};
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .ctx-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .ctx-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 16 : 15}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .ctx-val {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 26 : 30}px;
    letter-spacing: -0.03em;
  }
  .ctx-hero {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 42 : 48}px;
    letter-spacing: -0.03em;
    line-height: 1.05;
  }

  /* =========================================================
     SHOT 2 · SEND CRYPTO (03.0s - 22.0s) · Flat Emerald #10B981
     ========================================================= */
  #shot-2 {
    background: #10B981;
  }
  .s2-eyebrow {
    background: #090A0F;
    color: #F8FAFC;
  }
  .s2-title {
    color: #090A0F;
  }
  .s2-chip-idle {
    background: #0D9668;
    border-color: #090A0F;
    color: #090A0F;
  }
  .s2-chip-active {
    background: #090A0F;
    border-color: #090A0F;
    color: #F8FAFC;
  }
  .s2-chip-done {
    background: #111318;
    border-color: #090A0F;
    color: #10B981;
  }
  .s2-ctx {
    background: #090A0F;
    border: 2px solid #111318;
    color: #F8FAFC;
  }

  /* Phone internal overlays for Shot 2 */
  .ph-layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: none;
  }
  .ph-screen-flat {
    background: #090A0F;
    padding: 22px 20px 24px 20px;
    display: flex;
    flex-direction: column;
    color: #F8FAFC;
  }
  .ph-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 18px;
  }
  .ph-back {
    width: 38px;
    height: 38px;
    border-radius: 999px;
    background: #111318;
    border: 1.5px solid #242836;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #F8FAFC;
    font-size: 18px;
  }
  .ph-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 17px;
    color: #F8FAFC;
    letter-spacing: -0.02em;
  }
  .ph-progress {
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background: #1E2230;
    margin-bottom: 22px;
    overflow: hidden;
  }
  .ph-progress-fill {
    height: 100%;
    background: #10B981;
    border-radius: 999px;
  }
  .ph-card {
    background: #111318;
    border: 1.5px solid #232734;
    border-radius: 18px;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .ph-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .ph-k {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 13px;
    color: #94A3B8;
    letter-spacing: 0.04em;
  }
  .ph-v {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 15px;
    color: #F8FAFC;
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .ph-divider {
    width: 100%;
    height: 1px;
    background: #1F2430;
  }
  .ph-totals-box {
    background: #0F171A;
    border: 2px solid #10B981;
    border-radius: 16px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    transform-origin: center center;
    will-change: transform;
  }
  .ph-btn-primary {
    margin-top: auto;
    width: 100%;
    height: 54px;
    border-radius: 16px;
    background: #10B981;
    color: #090A0F;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 17px;
    letter-spacing: 0.02em;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* Live patch overlays on real send-crypto-dark.png */
  #s2-addr-pill {
    position: absolute;
    left: 20px;
    right: 20px;
    top: 9.2%;
    height: 48px;
    border-radius: 14px;
    background: #111318;
    border: 2px solid #10B981;
    padding: 0 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    z-index: 15;
    opacity: 0;
  }
  #s2-amt-patch {
    position: absolute;
    left: 20px;
    right: 20px;
    top: 16.5%;
    height: 10.5%;
    background: #090A0F;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 14;
    opacity: 0;
  }
  #s2-amt-text {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 46px;
    color: #F8FAFC;
    letter-spacing: -0.03em;
  }
  #s2-fee-patch {
    position: absolute;
    left: 7.4%;
    right: 7.4%;
    top: 37.0%;
    height: 12.8%;
    border-radius: 16px;
    background: #111318;
    border: 1.5px solid #242836;
    padding: 14px 18px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    z-index: 14;
    opacity: 0;
  }
  #s2-cont-patch {
    position: absolute;
    left: 5.0%;
    right: 5.0%;
    bottom: 2.0%;
    height: 6.4%;
    border-radius: 16px;
    background: #10B981;
    color: #090A0F;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 15;
    opacity: 0;
  }

  /* Biometric bottom sheet */
  #s2-bio-dim {
    position: absolute;
    inset: 0;
    background: rgba(9, 10, 15, 0.72);
    z-index: 25;
    display: none;
  }
  #s2-bio-sheet {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 52%;
    background: #111318;
    border-top: 2px solid #242836;
    border-radius: 28px 28px 0 0;
    padding: 24px 24px 32px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    z-index: 26;
  }

  /* =========================================================
     SHOT 3 · SEND FIAT (22.0s - 40.0s) · Flat Midnight #090A0F
     ========================================================= */
  #shot-3 {
    background: #090A0F;
  }
  .s3-eyebrow {
    background: #111318;
    border: 2px solid #232734;
    color: #F59E0B;
  }
  .s3-title {
    color: #F8FAFC;
  }
  .s3-chip-idle {
    background: #111318;
    border-color: #232734;
    color: #94A3B8;
  }
  .s3-chip-active {
    background: #F59E0B;
    border-color: #F59E0B;
    color: #090A0F;
  }
  .s3-chip-done {
    background: #111318;
    border-color: #10B981;
    color: #10B981;
  }
  .s3-ctx {
    background: #111318;
    border: 2px solid #232734;
    color: #F8FAFC;
  }

  /* Live overlays on real send-fiat-dark.png */
  #s3-fiat-rate-card {
    position: absolute;
    left: 20px;
    right: 20px;
    top: 47%;
    background: #111318;
    border: 2px solid #242836;
    border-radius: 18px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    z-index: 15;
  }
  #s3-acct-filled {
    position: absolute;
    left: 9.5%;
    right: 9.5%;
    top: 11.7%;
    height: 6.9%;
    border-radius: 12px;
    background: #090A0F;
    border: 2px solid #10B981;
    padding: 0 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    z-index: 16;
    opacity: 0;
  }
  #s3-bank-filled {
    position: absolute;
    left: 9.5%;
    right: 9.5%;
    top: 20.1%;
    height: 6.9%;
    border-radius: 12px;
    background: #090A0F;
    border: 1.5px solid #242836;
    padding: 0 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    z-index: 16;
    opacity: 0;
  }
  #s3-resolved-name {
    position: absolute;
    left: 5.5%;
    right: 5.5%;
    top: 47.0%;
    background: #0F1B18;
    border: 2.5px solid #10B981;
    border-radius: 18px;
    padding: 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    z-index: 18;
    opacity: 0;
    transform-origin: center center;
    will-change: transform, opacity;
  }
  #s3-fiat-cont-btn {
    position: absolute;
    left: 9.5%;
    right: 9.5%;
    top: 28.6%;
    height: 6.9%;
    border-radius: 12px;
    background: #10B981;
    color: #090A0F;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 16;
    opacity: 0;
  }

  /* Bank picker GTBank highlight */
  #s3-gtb-highlight {
    position: absolute;
    left: 4.0%;
    top: 41.0%;
    width: 29.2%;
    height: 11.3%;
    border-radius: 16px;
    border: 4px solid #10B981;
    pointer-events: none;
    z-index: 22;
    opacity: 0;
  }

  /* PIN dots */
  .pin-dots {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    margin: 18px 0;
  }
  .pin-dot {
    width: 20px;
    height: 20px;
    border-radius: 999px;
    border: 2.5px solid #475569;
    background: transparent;
  }
  .pin-keypad {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    width: 100%;
    margin-top: 8px;
  }
  .pin-key {
    height: 46px;
    border-radius: 12px;
    background: #181B24;
    color: #F8FAFC;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* =========================================================
     SHOT 4 · OUTRO + 2.0s STILL HOLD (40.0s - 45.0s) · #090A0F
     ========================================================= */
  #shot-4 {
    background: #090A0F;
  }
  .s4-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 32 : 24}px;
    padding: 0 60px;
  }
  .s4-wordmark {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 76 : 68}px;
    letter-spacing: 0.24em;
    text-indent: 0.24em;
    color: #F8FAFC;
  }
  .s4-tagline {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 54 : 58}px;
    letter-spacing: -0.04em;
    line-height: 1.08;
    color: #F8FAFC;
    text-align: center;
  }
  .s4-summary-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    flex-wrap: wrap;
    margin-top: 6px;
  }
  .s4-pill {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 12px 22px;
    border-radius: 999px;
    background: #111318;
    border: 2px solid #232734;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 19 : 16}px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #F8FAFC;
  }
  .s4-footnote {
    position: absolute;
    bottom: ${IS_VERTICAL ? 76 : 46}px;
    left: 0;
    right: 0;
    text-align: center;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 18 : 15}px;
    letter-spacing: 0.04em;
    color: #64748B;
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
        ${flowingArcsSvg('s1', true, IS_VERTICAL ? 250 : 220)}
      </div>
      <div class="s1-headline">
        ${kineticWords('s1h', IS_VERTICAL ? ['Two', 'ways', '<br/>', 'to', 'send.'] : ['Two', 'ways', 'to', 'send.'], IS_VERTICAL ? { 3: '#10B981', 4: '#10B981' } : { 2: '#10B981', 3: '#10B981' })}
      </div>
      <div id="s1-pills" class="s1-pills">
        <span class="s1-pill"><span class="s1-dot" style="background:#10B981;"></span>01 · Send Crypto</span>
        <span class="s1-pill"><span class="s1-dot" style="background:#F59E0B;"></span>02 · Send Fiat</span>
      </div>
    </div>
    <div id="s1-match-circle" class="match-circle" style="background:#10B981;"></div>
  </section>

  <!-- =========================================================
       SHOT 2 · SEND CRYPTO (03.0s - 22.0s) · Flat Emerald #10B981
       ========================================================= -->
  <section id="shot-2" class="shot">
    <div class="flow-stage">
      <div class="flow-left">
        <div id="s2-eyebrow" class="flow-eyebrow s2-eyebrow">
          <span class="s1-dot" style="background:#10B981;"></span>
          <span>PATH 01 · SEND CRYPTO</span>
        </div>
        <div id="s2-title" class="flow-title s2-title">
          ${kineticWords('s2t', ['Send', 'crypto', '<br/>', 'in', 'seconds.'])}
        </div>
        <div id="s2-chips" class="step-strip">
          <span id="s2-c1" class="step-chip s2-chip-idle">
            ${iconImg(IMAGES.usdc, 'USDC', 24)}
            <span>USDC</span>
          </span>
          <span id="s2-c2" class="step-chip s2-chip-idle">
            ${iconImg(IMAGES.solana, 'Solana', 24, '#090A0F')}
            <span>Solana</span>
          </span>
          <span id="s2-c3" class="step-chip s2-chip-idle">
            <span class="step-num" style="background:#10B981;color:#090A0F;">3</span>
            <span>7xK2...9fQ</span>
          </span>
          <span id="s2-c4" class="step-chip s2-chip-idle">
            <span class="step-num" style="background:#F59E0B;color:#090A0F;">$</span>
            <span>$45.00</span>
          </span>
        </div>

        <div id="s2-ctx" class="context-card s2-ctx">
          <div class="ctx-row">
            <span id="s2-ctx-k1" class="ctx-label" style="color:#94A3B8;">AVAILABLE BALANCE</span>
            <span id="s2-ctx-badge" class="micro" style="font-size:13px;padding:5px 12px;border-radius:999px;background:#111318;border:1.5px solid #10B981;color:#10B981;letter-spacing:0.08em;">SOLANA</span>
          </div>
          <div id="s2-ctx-hero" class="ctx-hero" style="color:#F8FAFC;">$1,240.50 <span style="color:#10B981;">USDC</span></div>
          <div class="ctx-row" style="border-top:1.5px solid #1D212C;padding-top:12px;">
            <span id="s2-ctx-sub1" class="micro" style="font-size:15px;color:#94A3B8;">Recipient: 7xK2...9fQ</span>
            <span id="s2-ctx-sub2" class="mono" style="font-size:17px;color:#10B981;">Fee $0.00</span>
          </div>
        </div>
      </div>

      <div id="s2-phone-wrap" class="phone-shell">
        <div class="phone-frame" style="background:#090A0F;border-color:#111318;">
          <div class="phone-screen">
            <!-- Layer 2A: Real send-crypto-dark.png + live animated overlays -->
            <div id="s2-ph-entry" class="ph-layer" style="display:block;">
              <img class="screen-img" src="${IMAGES.sendCrypto}" alt="" />

              <div id="s2-addr-pill">
                <span class="micro" style="font-size:12px;color:#94A3B8;letter-spacing:0.06em;">TO</span>
                <span class="mono" style="font-size:15px;color:#F8FAFC;">7xK2...9fQ</span>
                <span class="micro" style="font-size:11px;padding:3px 8px;border-radius:999px;background:#10B981;color:#090A0F;">SOL</span>
              </div>

              <div id="s2-amt-patch">
                <span id="s2-amt-text">$0.00</span>
              </div>

              <div id="s2-fee-patch">
                <div class="ph-row">
                  <span class="ph-k">Network fee</span>
                  <span class="ph-v" style="color:#10B981;">$0.00</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Total debit</span>
                  <span id="s2-fee-total" class="ph-v">$0.00 USDC</span>
                </div>
              </div>

              <div id="s2-cont-patch">Continue</div>
            </div>

            <!-- Layer 2B: Crypto Review Screen (09.5s - 16.5s) -->
            <div id="s2-ph-review" class="ph-layer ph-screen-flat">
              <div class="ph-header">
                <span class="ph-back">←</span>
                <span class="ph-title">Review Transfer</span>
                <span style="width:38px;"></span>
              </div>
              <div class="ph-progress"><div class="ph-progress-fill" style="width:100%;"></div></div>

              <div style="text-align:center;margin:10px 0 22px 0;">
                <div class="micro" style="font-size:13px;color:#94A3B8;letter-spacing:0.1em;text-transform:uppercase;margin-bottom:8px;">YOU ARE SENDING</div>
                <div class="mono" style="font-size:38px;color:#F8FAFC;letter-spacing:-0.03em;">$45.00 <span style="color:#10B981;">USDC</span></div>
              </div>

              <div class="ph-card" style="margin-bottom:16px;">
                <div class="ph-row">
                  <span class="ph-k">Recipient</span>
                  <span class="ph-v">7xK2...9fQ</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Network</span>
                  <span class="ph-v">${iconImg(IMAGES.solana, 'Solana', 20, '#090A0F')} Solana</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Asset</span>
                  <span class="ph-v">${iconImg(IMAGES.usdc, 'USDC', 20)} USDC</span>
                </div>
              </div>

              <!-- ZOOM TARGET: Totals block only (1.0 -> 1.08) -->
              <div id="s2-review-totals" class="ph-totals-box">
                <div class="ph-row">
                  <span class="ph-k" style="color:#CBD5E1;">Network fee</span>
                  <span class="ph-v" style="color:#10B981;">$0.00</span>
                </div>
                <div class="ph-divider" style="background:#1B3831;"></div>
                <div class="ph-row">
                  <span class="ph-k" style="color:#F8FAFC;font-size:14px;">Total</span>
                  <span class="ph-v" style="font-size:19px;color:#F8FAFC;">$45.00 USDC</span>
                </div>
              </div>

              <div class="ph-btn-primary">Confirm Send</div>
            </div>

            <!-- Layer 2C: Biometric Confirm Sheet (13.5s - 16.5s) -->
            <div id="s2-bio-dim">
              <div id="s2-bio-sheet">
                <div style="width:44px;height:5px;border-radius:999px;background:#2E3342;"></div>
                <div style="text-align:center;">
                  <div class="mono" style="font-size:19px;color:#F8FAFC;margin-bottom:6px;">Biometric Confirm</div>
                  <div id="s2-bio-sub" class="micro" style="font-size:14px;color:#94A3B8;">Confirm $45.00 USDC to 7xK2...9fQ</div>
                </div>

                <div id="s2-bio-badge" style="width:104px;height:104px;border-radius:999px;background:#191D28;border:3px solid #2D3345;display:flex;align-items:center;justify-content:center;">
                  <!-- Face ID / Touch ID flat vector -->
                  <svg id="s2-bio-face" width="54" height="54" viewBox="0 0 64 64" fill="none">
                    <path d="M10 22V14C10 11.8 11.8 10 14 10H22" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round"/>
                    <path d="M42 10H50C52.2 10 54 11.8 54 14V22" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round"/>
                    <path d="M54 42V50C54 52.2 52.2 54 50 54H42" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round"/>
                    <path d="M22 54H14C11.8 54 10 52.2 10 50V42" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round"/>
                    <circle cx="24" cy="27" r="2.8" fill="#F8FAFC"/>
                    <circle cx="40" cy="27" r="2.8" fill="#F8FAFC"/>
                    <path d="M24 39C26.2 41.8 29 43 32 43C35 43 37.8 41.8 40 39" stroke="#F8FAFC" stroke-width="3.6" stroke-linecap="round"/>
                  </svg>
                  <svg id="s2-bio-check" width="54" height="54" viewBox="0 0 64 64" fill="none" style="display:none;">
                    <path id="s2-bio-check-path" d="M16 33L27 44L48 21" stroke="#090A0F" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="60" stroke-dashoffset="60"/>
                  </svg>
                </div>

                <div id="s2-bio-status" class="micro" style="font-size:15px;color:#F8FAFC;letter-spacing:0.04em;">Face ID / Touch ID</div>
              </div>
            </div>

            <!-- Layer 2D: Pending (16.5s - 18.5s) -->
            <div id="s2-ph-pending" class="ph-layer ph-screen-flat" style="align-items:center;justify-content:center;gap:26px;">
              <div id="s2-spinner" style="width:110px;height:110px;display:flex;align-items:center;justify-content:center;">
                ${flowingArcsSvg('s2spin', true, 108)}
              </div>
              <div style="text-align:center;">
                <div class="mono" style="font-size:22px;color:#F8FAFC;margin-bottom:8px;">Sending $45.00</div>
                <div class="micro" style="font-size:14px;color:#94A3B8;">Confirming on Solana...</div>
              </div>
            </div>

            <!-- Layer 2E: Confirmed + Receipt (18.5s - 22.0s) -->
            <div id="s2-ph-receipt" class="ph-layer ph-screen-flat" style="align-items:center;padding-top:54px;gap:20px;">
              <div id="s2-ok-circle" style="width:88px;height:88px;border-radius:999px;background:#10B981;display:flex;align-items:center;justify-content:center;">
                <svg width="46" height="46" viewBox="0 0 64 64" fill="none">
                  <path id="s2-ok-path" d="M15 33L27 45L49 20" stroke="#090A0F" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="66" stroke-dashoffset="66"/>
                </svg>
              </div>
              <div style="text-align:center;">
                <div class="micro" style="font-size:14px;color:#10B981;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">CONFIRMED</div>
                <div class="mono" style="font-size:36px;color:#F8FAFC;letter-spacing:-0.03em;">$45.00 USDC</div>
              </div>

              <div class="ph-card" style="width:100%;margin-top:8px;">
                <div class="ph-row">
                  <span class="ph-k">Sent to</span>
                  <span class="ph-v">7xK2...9fQ</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Network</span>
                  <span class="ph-v">${iconImg(IMAGES.solana, 'Solana', 20, '#090A0F')} Solana</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Network fee</span>
                  <span class="ph-v" style="color:#10B981;">$0.00</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Status</span>
                  <span class="ph-v" style="color:#10B981;">Confirmed</span>
                </div>
              </div>

              <div class="ph-btn-primary" style="background:#111318;border:2px solid #242836;color:#F8FAFC;">Done</div>
            </div>

            <!-- Tap Ripple inside Shot 2 phone -->
            <div id="s2-tap-ring" class="tap-ring"></div>
            <div id="s2-tap-dot" class="tap-dot"></div>
          </div>
        </div>
      </div>
    </div>
    <div id="s2-match-circle" class="match-circle" style="background:#090A0F;"></div>
  </section>

  <!-- =========================================================
       SHOT 3 · SEND FIAT (22.0s - 40.0s) · Flat Midnight #090A0F
       ========================================================= -->
  <section id="shot-3" class="shot">
    <div class="flow-stage">
      <div class="flow-left">
        <div id="s3-eyebrow" class="flow-eyebrow s3-eyebrow">
          <span class="s1-dot" style="background:#F59E0B;"></span>
          <span>PATH 02 · SEND FIAT</span>
        </div>
        <div id="s3-title" class="flow-title s3-title">
          ${kineticWords('s3t', ['Send', 'fiat', 'to', '<br/>', 'any', 'bank.'], { 1: '#F59E0B' })}
        </div>

        <div id="s3-chips" class="step-strip">
          <span id="s3-c1" class="step-chip s3-chip-idle">
            <span class="step-num" style="background:#10B981;color:#090A0F;">1</span>
            <span>$45.00</span>
          </span>
          <span id="s3-c2" class="step-chip s3-chip-idle">
            <span class="step-num" style="background:#F59E0B;color:#090A0F;">2</span>
            <span>GTBank</span>
          </span>
          <span id="s3-c3" class="step-chip s3-chip-idle">
            <span class="step-num" style="background:#818CF8;color:#090A0F;">3</span>
            <span>Adaeze O.</span>
          </span>
          <span id="s3-c4" class="step-chip s3-chip-idle">
            <span class="step-num" style="background:#10B981;color:#090A0F;">4</span>
            <span>Review</span>
          </span>
        </div>

        <div id="s3-ctx" class="context-card s3-ctx">
          <div class="ctx-row">
            <span id="s3-ctx-k1" class="ctx-label" style="color:#94A3B8;">LIVE CONVERSION</span>
            <span class="micro" style="display:inline-flex;align-items:center;gap:7px;font-size:13px;padding:5px 12px;border-radius:999px;background:#090A0F;border:1.5px solid #10B981;color:#10B981;letter-spacing:0.08em;">
              <span id="s3-live-dot" style="width:8px;height:8px;border-radius:999px;background:#10B981;"></span>
              ₦1,585.50/USDC
            </span>
          </div>
          <div id="s3-ctx-hero" class="ctx-hero" style="color:#F8FAFC;">₦71,347.50</div>
          <div class="ctx-row" style="border-top:1.5px solid #1F2430;padding-top:12px;">
            <span id="s3-ctx-sub1" class="micro" style="font-size:15px;color:#94A3B8;">From $45.00 USDC</span>
            <span id="s3-ctx-sub2" class="mono" style="font-size:16px;color:#F59E0B;">Fee ₦0.00</span>
          </div>
        </div>
      </div>

      <div id="s3-phone-wrap" class="phone-shell">
        <div class="phone-frame" style="background:#111318;border-color:#232734;">
          <div class="phone-screen">

            <!-- Layer 3A & 3C: Real send-fiat-dark.png + live rate & name resolution overlays -->
            <div id="s3-ph-fiat" class="ph-layer" style="display:block;">
              <img class="screen-img" src="${IMAGES.sendFiat}" alt="" />

              <!-- Filled Account Number (29.5s+) -->
              <div id="s3-acct-filled">
                <span id="s3-acct-val" class="mono" style="font-size:16px;color:#F8FAFC;">••••4821</span>
                <span class="micro" style="font-size:11px;color:#10B981;letter-spacing:0.06em;">10 DIGITS</span>
              </div>

              <!-- Selected Bank GTBank (29.5s+) -->
              <div id="s3-bank-filled">
                <span style="display:inline-flex;align-items:center;gap:10px;">
                  ${gtbankBadge(28)}
                  <span class="mono" style="font-size:15px;color:#F8FAFC;">GTBank</span>
                </span>
                <span style="color:#94A3B8;font-size:14px;">▾</span>
              </div>

              <!-- Active Continue button (31.2s+) -->
              <div id="s3-fiat-cont-btn">Continue</div>

              <!-- Live Conversion Card shown during 22.0s - 26.0s -->
              <div id="s3-fiat-rate-card">
                <div class="ph-row">
                  <span class="ph-k">YOU SEND</span>
                  <span class="ph-v">${iconImg(IMAGES.usdc, 'USDC', 20)} $45.00</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">LIVE RATE</span>
                  <span class="ph-v" style="color:#10B981;">₦1,585.50/USDC</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k" style="color:#F8FAFC;">RECIPIENT GETS</span>
                  <span id="s3-ph-fiat-amt" class="ph-v" style="font-size:19px;color:#F59E0B;">₦71,347.50</span>
                </div>
              </div>

              <!-- ZOOM TARGET: Resolved Name Card (29.5s - 33.0s, zoom 1.0 -> 1.08) -->
              <div id="s3-resolved-name">
                <div style="display:flex;align-items:center;gap:12px;">
                  <div style="width:42px;height:42px;border-radius:999px;background:#10B981;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                      <path d="M5 12.5L10 17.5L19 7.5" stroke="#090A0F" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                  </div>
                  <div>
                    <div class="micro" style="font-size:11px;color:#10B981;letter-spacing:0.1em;text-transform:uppercase;">ACCOUNT VERIFIED</div>
                    <div class="mono" style="font-size:21px;color:#F8FAFC;margin-top:2px;">Adaeze O.</div>
                    <div class="micro" style="font-size:12px;color:#94A3B8;margin-top:2px;">GTBank · ••••4821</div>
                  </div>
                </div>
                ${gtbankBadge(32)}
              </div>
            </div>

            <!-- Layer 3B: Real bank-picker-dark.png (26.0s - 29.5s) -->
            <div id="s3-ph-picker" class="ph-layer">
              <img class="screen-img" src="${IMAGES.bankPicker}" alt="" />
              <div id="s3-gtb-highlight"></div>
            </div>

            <!-- Layer 3D: Fiat Review Screen (33.0s - 37.4s) -->
            <div id="s3-ph-review" class="ph-layer ph-screen-flat">
              <div class="ph-header">
                <span class="ph-back">←</span>
                <span class="ph-title">Review Payout</span>
                <span style="width:38px;"></span>
              </div>
              <div class="ph-progress"><div class="ph-progress-fill" style="width:100%;"></div></div>

              <div style="text-align:center;margin:8px 0 20px 0;">
                <div class="micro" style="font-size:13px;color:#94A3B8;letter-spacing:0.1em;text-transform:uppercase;margin-bottom:6px;">RECIPIENT RECEIVES</div>
                <div class="mono" style="font-size:36px;color:#F8FAFC;letter-spacing:-0.03em;">₦71,347.50</div>
                <div class="micro" style="font-size:13px;color:#94A3B8;margin-top:4px;">From $45.00 USDC</div>
              </div>

              <div class="ph-card" style="margin-bottom:16px;">
                <div class="ph-row">
                  <span class="ph-k">Recipient</span>
                  <span class="ph-v" style="color:#10B981;">Adaeze O.</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Bank</span>
                  <span class="ph-v">${gtbankBadge(22)} GTBank · ••••4821</span>
                </div>
              </div>

              <!-- ZOOM TARGET: Totals block only (1.0 -> 1.08) -->
              <div id="s3-review-totals" class="ph-totals-box">
                <div class="ph-row">
                  <span class="ph-k" style="color:#CBD5E1;">Rate</span>
                  <span class="ph-v" style="color:#F59E0B;">₦1,585.50/USDC</span>
                </div>
                <div class="ph-divider" style="background:#1B3831;"></div>
                <div class="ph-row">
                  <span class="ph-k" style="color:#CBD5E1;">Fee</span>
                  <span class="ph-v" style="color:#10B981;">₦0.00</span>
                </div>
                <div class="ph-divider" style="background:#1B3831;"></div>
                <div class="ph-row">
                  <span class="ph-k" style="color:#F8FAFC;font-size:14px;">Total</span>
                  <span class="ph-v" style="font-size:19px;color:#F8FAFC;">₦71,347.50</span>
                </div>
              </div>

              <div class="ph-btn-primary">Confirm &amp; Send</div>
            </div>

            <!-- Layer 3E-1: PIN Confirm Sheet (36.0s - 37.4s) -->
            <div id="s3-pin-dim" style="position:absolute;inset:0;background:rgba(9,10,15,0.75);z-index:25;display:none;">
              <div id="s3-pin-sheet" style="position:absolute;left:0;right:0;bottom:0;height:62%;background:#111318;border-top:2px solid #242836;border-radius:28px 28px 0 0;padding:20px 22px 24px 22px;display:flex;flex-direction:column;align-items:center;">
                <div style="width:44px;height:5px;border-radius:999px;background:#2E3342;margin-bottom:14px;"></div>
                <div class="mono" style="font-size:19px;color:#F8FAFC;">Enter PIN</div>
                <div class="micro" style="font-size:13px;color:#94A3B8;margin-top:4px;">Authorize ₦71,347.50 to Adaeze O.</div>
                <div class="pin-dots">
                  <span id="pin-d1" class="pin-dot"></span>
                  <span id="pin-d2" class="pin-dot"></span>
                  <span id="pin-d3" class="pin-dot"></span>
                  <span id="pin-d4" class="pin-dot"></span>
                </div>
                <div class="pin-keypad">
                  <div class="pin-key">1</div><div class="pin-key">2</div><div class="pin-key">3</div>
                  <div class="pin-key">4</div><div class="pin-key">5</div><div class="pin-key">6</div>
                  <div class="pin-key">7</div><div class="pin-key">8</div><div class="pin-key">9</div>
                  <div class="pin-key" style="background:transparent;"></div><div class="pin-key">0</div><div class="pin-key" style="background:transparent;color:#94A3B8;">⌫</div>
                </div>
              </div>
            </div>

            <!-- Layer 3E-2: Success + Receipt (37.4s - 40.0s) -->
            <div id="s3-ph-receipt" class="ph-layer ph-screen-flat" style="align-items:center;padding-top:52px;gap:18px;">
              <div id="s3-ok-circle" style="width:88px;height:88px;border-radius:999px;background:#10B981;display:flex;align-items:center;justify-content:center;">
                <svg width="46" height="46" viewBox="0 0 64 64" fill="none">
                  <path id="s3-ok-path" d="M15 33L27 45L49 20" stroke="#090A0F" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="66" stroke-dashoffset="66"/>
                </svg>
              </div>
              <div style="text-align:center;">
                <div class="micro" style="font-size:14px;color:#10B981;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">PAYOUT SENT</div>
                <div class="mono" style="font-size:34px;color:#F8FAFC;letter-spacing:-0.03em;">₦71,347.50</div>
              </div>

              <div class="ph-card" style="width:100%;margin-top:6px;">
                <div class="ph-row">
                  <span class="ph-k">Recipient</span>
                  <span class="ph-v" style="color:#10B981;">Adaeze O.</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Bank</span>
                  <span class="ph-v">${gtbankBadge(22)} GTBank · ••••4821</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Rate</span>
                  <span class="ph-v">₦1,585.50/USDC</span>
                </div>
                <div class="ph-divider"></div>
                <div class="ph-row">
                  <span class="ph-k">Fee</span>
                  <span class="ph-v" style="color:#10B981;">₦0.00</span>
                </div>
              </div>

              <div class="ph-btn-primary" style="background:#111318;border:2px solid #242836;color:#F8FAFC;">Done</div>
            </div>

            <!-- Tap Ripple inside Shot 3 phone -->
            <div id="s3-tap-ring" class="tap-ring"></div>
            <div id="s3-tap-dot" class="tap-dot"></div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- =========================================================
       SHOT 4 · OUTRO + 2.0s STILL HOLD (40.0s - 45.0s) · #090A0F
       ========================================================= -->
  <section id="shot-4" class="shot">
    <div class="s4-center">
      <div id="s4-symbol-wrap">
        ${flowingArcsSvg('s4', true, IS_VERTICAL ? 220 : 196)}
      </div>
      <div id="s4-wordmark" class="s4-wordmark">KUDI</div>
      <div class="s4-tagline">
        ${kineticWords('s4t', IS_VERTICAL ? ['Crypto', 'in.', '<br/>', 'Fiat', 'out.'] : ['Crypto', 'in.', 'Fiat', 'out.'], IS_VERTICAL ? { 0: '#10B981', 3: '#F59E0B' } : { 0: '#10B981', 2: '#F59E0B' })}
      </div>
      <div id="s4-summary" class="s4-summary-row">
        <span class="s4-pill"><span class="s1-dot" style="background:#10B981;"></span>Crypto · Zero Fee</span>
        <span class="s4-pill"><span class="s1-dot" style="background:#F59E0B;"></span>Fiat · Instant Bank Payout</span>
      </div>
    </div>
    <div id="s4-footnote" class="s4-footnote">Rates illustrative. Availability may vary.</div>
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

  // Entrances: cubic-bezier(0.22, 1, 0.36, 1) | Exits: cubic-bezier(0.4, 0, 1, 1)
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
    for (let i = 1; i <= 4; i++) {
      $('shot-' + i).style.display = i === num ? 'block' : 'none';
    }
  }

  function revealWords(prefix, indices, t, startT, dur = 0.40, stagger = 0.06) {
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

    g1.style.transform = \`translate(\${lerp(130 * distScale, 0, p1).toFixed(2)}px, \${lerp(-165 * distScale, 0, p1).toFixed(2)}px) rotate(\${lerp(-38, 0, p1).toFixed(2)}deg)\`;
    g1.style.opacity = o1.toFixed(4);

    g2.style.transform = \`translate(\${lerp(150 * distScale, 0, p2).toFixed(2)}px, \${lerp(165 * distScale, 0, p2).toFixed(2)}px) rotate(\${lerp(-38, 0, p2).toFixed(2)}deg)\`;
    g2.style.opacity = o2.toFixed(4);

    g3.style.transform = \`translate(\${lerp(-200 * distScale, 0, p3).toFixed(2)}px, \${lerp(36 * distScale, 0, p3).toFixed(2)}px) rotate(\${lerp(-38, 0, p3).toFixed(2)}deg)\`;
    g3.style.opacity = o3.toFixed(4);
  }

  function renderTapRipple(ringId, dotId, t, taps) {
    const ring = $(ringId);
    const dot = $(dotId);
    let active = null;
    for (const tap of taps) {
      if (t >= tap.t && t < tap.t + 0.58) {
        active = tap;
        break;
      }
    }
    if (!active) {
      ring.style.opacity = '0';
      dot.style.opacity = '0';
      return;
    }
    ring.style.left = active.x + '%';
    ring.style.top = active.y + '%';
    dot.style.left = active.x + '%';
    dot.style.top = active.y + '%';

    const rp = easeOut(norm(t, active.t, active.t + 0.55));
    ring.style.opacity = (1 - rp).toFixed(4);
    ring.style.transform = \`scale(\${lerp(0.35, 1.55, rp).toFixed(3)})\`;

    const dp = norm(t, active.t, active.t + 0.40);
    dot.style.opacity = (1 - dp).toFixed(4);
    dot.style.transform = \`scale(\${lerp(0.45, 1.05, easeOut(dp)).toFixed(3)})\`;
  }

  window.renderFrame = function renderFrame(t) {
    // =========================================================
    // SHOT 1 · TITLE (00.0s - 03.0s) · #090A0F
    // =========================================================
    if (t < 3.0) {
      showOnlyShot(1);

      const p1 = easeOut(norm(t, 0.08, 0.78));
      const p2 = easeOut(norm(t, 0.145, 0.845));
      const p3 = easeOut(norm(t, 0.21, 0.91));
      animateFlowingArcs(
        's1',
        p1,
        p2,
        p3,
        clamp01(norm(t, 0.08, 0.24)),
        clamp01(norm(t, 0.145, 0.305)),
        clamp01(norm(t, 0.21, 0.37)),
        0.95
      );

      const snapP = norm(t, 0.80, 1.35);
      const snapScale = 1 + Math.sin(snapP * Math.PI) * 0.055 * (1 - snapP * 0.25);
      $('s1-symbol-wrap').style.transform = \`scale(\${snapScale.toFixed(4)})\`;

      revealWords('s1h', IS_V ? [0, 1, 3, 4] : [0, 1, 2, 3], t, 0.82, 0.42, 0.06);

      const pillP = easeOut(norm(t, 1.25, 1.80));
      $('s1-pills').style.transform = \`translateY(\${lerp(28, 0, pillP).toFixed(1)}px)\`;
      $('s1-pills').style.opacity = clamp01(norm(t, 1.25, 1.48)).toFixed(4);

      // Shared-shape Emerald match-cut circle (2.64s -> 3.00s)
      const mc = $('s1-match-circle');
      if (t >= 2.64) {
        const ep = easeIn(norm(t, 2.64, 3.0));
        const maxD = Math.hypot(W, H) * 2.15;
        const d = lerp(40, maxD, ep);
        mc.style.display = 'block';
        mc.style.width = d.toFixed(1) + 'px';
        mc.style.height = d.toFixed(1) + 'px';
        mc.style.left = (W * 0.5 - d * 0.5).toFixed(1) + 'px';
        mc.style.top = (H * 0.5 - d * 0.5).toFixed(1) + 'px';
      } else {
        mc.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 2 · SEND CRYPTO (03.0s - 22.0s) · Flat Emerald #10B981
    // =========================================================
    if (t < 22.0) {
      showOnlyShot(2);

      // Left column entrance
      const eyeP = easeOut(norm(t, 3.05, 3.55));
      $('s2-eyebrow').style.transform = \`translateY(\${lerp(26, 0, eyeP).toFixed(1)}px)\`;
      $('s2-eyebrow').style.opacity = clamp01(norm(t, 3.05, 3.25)).toFixed(4);

      revealWords('s2t', [0, 1, 3, 4], t, 3.12, 0.40, 0.055);

      const chipsP = easeOut(norm(t, 3.24, 3.74));
      $('s2-chips').style.transform = \`translateY(\${lerp(28, 0, chipsP).toFixed(1)}px)\`;
      $('s2-chips').style.opacity = clamp01(norm(t, 3.24, 3.45)).toFixed(4);

      const ctxP = easeOut(norm(t, 3.32, 3.86));
      $('s2-ctx').style.transform = \`translateY(\${lerp(36, 0, ctxP).toFixed(1)}px)\`;
      $('s2-ctx').style.opacity = clamp01(norm(t, 3.32, 3.55)).toFixed(4);

      // Phone entrance + micro-press on key taps
      const phIn = easeOut(norm(t, 3.02, 3.62));
      let phScale = 1.0;
      if (t >= 9.08 && t < 9.36) phScale = 1.0 - Math.sin(norm(t, 9.08, 9.36) * Math.PI) * 0.025;
      if (t >= 13.12 && t < 13.42) phScale = 1.0 - Math.sin(norm(t, 13.12, 13.42) * Math.PI) * 0.025;
      $('s2-phone-wrap').style.transform = \`translateY(\${lerp(90, 0, phIn).toFixed(1)}px) scale(\${phScale.toFixed(4)})\`;
      $('s2-phone-wrap').style.opacity = clamp01(norm(t, 3.02, 3.26)).toFixed(4);

      // Step chip states across 03.0 -> 22.0s
      const setChip = (id, state) => {
        $(id).className = 'step-chip ' + (state === 'active' ? 's2-chip-active' : state === 'done' ? 's2-chip-done' : 's2-chip-idle');
      };
      setChip('s2-c1', t < 3.4 ? 'idle' : t < 4.6 ? 'active' : 'done');
      setChip('s2-c2', t < 4.6 ? 'idle' : t < 6.0 ? 'active' : 'done');
      setChip('s2-c3', t < 6.0 ? 'idle' : t < 7.5 ? 'active' : 'done');
      setChip('s2-c4', t < 7.5 ? 'idle' : t < 9.5 ? 'active' : 'done');

      // Context card live updates
      if (t < 9.5) {
        $('s2-ctx-k1').textContent = 'AVAILABLE BALANCE';
        $('s2-ctx-badge').textContent = t < 4.6 ? 'USDC' : 'SOLANA';
        $('s2-ctx-hero').innerHTML = '$1,240.50 <span style="color:#10B981;">USDC</span>';
        $('s2-ctx-sub1').textContent = t < 6.0 ? 'Select token & network' : 'Recipient: 7xK2...9fQ';
        $('s2-ctx-sub2').textContent = t < 7.6 ? 'Fee $0.00' : 'Sending $45.00';
      } else if (t < 13.5) {
        $('s2-ctx-k1').textContent = 'REVIEW TRANSFER';
        $('s2-ctx-badge').textContent = 'ZERO FEE';
        $('s2-ctx-hero').innerHTML = '$45.00 <span style="color:#10B981;">USDC</span>';
        $('s2-ctx-sub1').textContent = '7xK2...9fQ · Solana';
        $('s2-ctx-sub2').textContent = 'Fee $0.00';
      } else if (t < 16.5) {
        $('s2-ctx-k1').textContent = 'SECURITY CHECK';
        $('s2-ctx-badge').textContent = t >= 14.85 ? 'VERIFIED' : 'BIOMETRIC';
        $('s2-ctx-hero').innerHTML = t >= 14.85 ? 'Verified <span style="color:#10B981;">✓</span>' : 'Face ID / Touch ID';
        $('s2-ctx-sub1').textContent = 'Authorizing $45.00 USDC';
        $('s2-ctx-sub2').textContent = '7xK2...9fQ';
      } else if (t < 18.5) {
        $('s2-ctx-k1').textContent = 'SETTLEMENT';
        $('s2-ctx-badge').textContent = 'PENDING';
        $('s2-ctx-hero').innerHTML = 'Broadcasting...';
        $('s2-ctx-sub1').textContent = '$45.00 USDC · Solana';
        $('s2-ctx-sub2').textContent = 'Fee $0.00';
      } else {
        $('s2-ctx-k1').textContent = 'CRYPTO RECEIPT';
        $('s2-ctx-badge').textContent = 'CONFIRMED';
        $('s2-ctx-hero').innerHTML = '$45.00 <span style="color:#10B981;">USDC</span>';
        $('s2-ctx-sub1').textContent = '$45.00 USDC sent to 7xK2...9fQ · Solana';
        $('s2-ctx-sub2').textContent = 'Fee $0.00';
      }

      // Phone screen layers
      const phEntry = $('s2-ph-entry');
      const phReview = $('s2-ph-review');
      const bioDim = $('s2-bio-dim');
      const phPending = $('s2-ph-pending');
      const phReceipt = $('s2-ph-receipt');

      phEntry.style.display = t < 9.5 ? 'block' : 'none';
      phReview.style.display = t >= 9.5 && t < 16.5 ? 'flex' : 'none';
      bioDim.style.display = t >= 13.5 && t < 16.5 ? 'block' : 'none';
      phPending.style.display = t >= 16.5 && t < 18.5 ? 'flex' : 'none';
      phReceipt.style.display = t >= 18.5 ? 'flex' : 'none';

      // Phase 2A overlays on send-crypto-dark.png (03.0 - 09.5s)
      if (t < 9.5) {
        const addrP = easeOut(norm(t, 6.05, 6.50));
        $('s2-addr-pill').style.opacity = clamp01(norm(t, 6.05, 6.25)).toFixed(4);
        $('s2-addr-pill').style.transform = \`translateY(\${lerp(-14, 0, addrP).toFixed(1)}px)\`;

        if (t >= 7.60) {
          $('s2-amt-patch').style.opacity = '1';
          $('s2-fee-patch').style.opacity = '1';
          if (t < 8.15) {
            $('s2-amt-text').textContent = '$4';
            $('s2-fee-total').textContent = '$4.00 USDC';
          } else {
            $('s2-amt-text').textContent = '$45.00';
            $('s2-fee-total').textContent = '$45.00 USDC';
          }
          const contP = easeOut(norm(t, 8.20, 8.55));
          $('s2-cont-patch').style.opacity = contP.toFixed(4);
        } else {
          $('s2-amt-patch').style.opacity = '0';
          $('s2-fee-patch').style.opacity = '0';
          $('s2-cont-patch').style.opacity = '0';
        }
      }

      // Phase 2B Review Screen (09.5 - 13.5s, held 4.0s) — Smooth zoom 1.0 -> 1.08 on totals block ONLY
      if (t >= 9.5 && t < 16.5) {
        const revIn = easeOut(norm(t, 9.50, 9.95));
        phReview.style.transform = \`translateY(\${lerp(42, 0, revIn).toFixed(1)}px)\`;
        phReview.style.opacity = clamp01(norm(t, 9.50, 9.72)).toFixed(4);

        const zoomP = easeOut(norm(t, 10.25, 13.15));
        const totalsScale = t < 13.5 ? lerp(1.0, 1.08, zoomP) : 1.0;
        $('s2-review-totals').style.transform = \`scale(\${totalsScale.toFixed(4)})\`;
      }

      // Phase 2C Biometric Confirm Sheet (13.5 - 16.5s)
      if (t >= 13.5 && t < 16.5) {
        const shP = easeOut(norm(t, 13.50, 13.98));
        $('s2-bio-sheet').style.transform = \`translateY(\${lerp(100, 0, shP).toFixed(1)}%)\`;
        bioDim.style.opacity = clamp01(norm(t, 13.50, 13.75)).toFixed(4);

        const verified = t >= 14.80;
        const badge = $('s2-bio-badge');
        $('s2-bio-face').style.display = verified ? 'none' : 'block';
        $('s2-bio-check').style.display = verified ? 'block' : 'none';

        if (verified) {
          badge.style.background = '#10B981';
          badge.style.borderColor = '#10B981';
          const cPop = easeOvershoot(norm(t, 14.80, 15.25));
          badge.style.transform = \`scale(\${lerp(0.82, 1.0, cPop).toFixed(4)})\`;
          const stP = easeOut(norm(t, 14.90, 15.35));
          $('s2-bio-check-path').style.strokeDashoffset = (60 * (1 - stP)).toFixed(2);
          $('s2-bio-status').textContent = 'Face ID / Touch ID verified';
          $('s2-bio-status').style.color = '#10B981';
        } else {
          badge.style.background = '#191D28';
          badge.style.borderColor = '#2D3345';
          const pulse = 1 + Math.sin(norm(t, 13.9, 14.8) * Math.PI * 2) * 0.04;
          badge.style.transform = \`scale(\${pulse.toFixed(4)})\`;
          $('s2-bio-status').textContent = 'Verifying Face ID / Touch ID...';
          $('s2-bio-status').style.color = '#F8FAFC';
        }
      }

      // Phase 2D Pending (16.5 - 18.5s)
      if (t >= 16.5 && t < 18.5) {
        const rot = ((t - 16.5) / 1.15) * 360;
        $('s2-spinner').style.transform = \`rotate(\${rot.toFixed(2)}deg)\`;
      }

      // Phase 2E Confirmed + Receipt (18.5 - 22.0s)
      if (t >= 18.5) {
        const okPop = easeOvershoot(norm(t, 18.52, 19.05));
        $('s2-ok-circle').style.transform = \`scale(\${lerp(0.35, 1.0, okPop).toFixed(4)})\`;
        const stP = easeOut(norm(t, 18.68, 19.20));
        $('s2-ok-path').style.strokeDashoffset = (66 * (1 - stP)).toFixed(2);
      }

      // Tap ripples in Shot 2
      renderTapRipple('s2-tap-ring', 's2-tap-dot', t, [
        { t: 3.65, x: 52, y: 3.8 },   // Pick USDC
        { t: 4.85, x: 70, y: 3.8 },   // Pick Solana
        { t: 6.10, x: 50, y: 12.8 },  // Paste 7xK2...9fQ
        { t: 7.62, x: 19, y: 72.0 },  // Key 4
        { t: 8.15, x: 50, y: 72.0 },  // Key 5
        { t: 9.08, x: 50, y: 94.8 },  // Continue
        { t: 13.12, x: 50, y: 93.0 }, // Confirm Send
      ]);

      // Shared-shape Midnight match-cut circle (21.64s -> 22.00s)
      const mc2 = $('s2-match-circle');
      if (t >= 21.64) {
        const ep = easeIn(norm(t, 21.64, 22.0));
        const maxD = Math.hypot(W, H) * 2.15;
        const d = lerp(40, maxD, ep);
        mc2.style.display = 'block';
        mc2.style.width = d.toFixed(1) + 'px';
        mc2.style.height = d.toFixed(1) + 'px';
        mc2.style.left = (W * 0.5 - d * 0.5).toFixed(1) + 'px';
        mc2.style.top = (H * 0.5 - d * 0.5).toFixed(1) + 'px';
      } else {
        mc2.style.display = 'none';
      }
      return;
    }

    // =========================================================
    // SHOT 3 · SEND FIAT (22.0s - 40.0s) · Flat Midnight #090A0F
    // =========================================================
    if (t < 40.0) {
      showOnlyShot(3);

      const exitP = t >= 39.62 ? easeIn(norm(t, 39.62, 40.0)) : 0;
      const exitY = lerp(0, 120, exitP);
      const exitOp = 1 - exitP;

      const eyeP = easeOut(norm(t, 22.05, 22.55));
      $('s3-eyebrow').style.transform = \`translateY(\${(lerp(26, 0, eyeP) + exitY * 0.4).toFixed(1)}px)\`;
      $('s3-eyebrow').style.opacity = (clamp01(norm(t, 22.05, 22.25)) * exitOp).toFixed(4);

      revealWords('s3t', [0, 1, 2, 4, 5], t, 22.12, 0.40, 0.055);
      $('s3-title').style.opacity = exitOp.toFixed(4);

      const chipsP = easeOut(norm(t, 22.24, 22.74));
      $('s3-chips').style.transform = \`translateY(\${(lerp(28, 0, chipsP) + exitY * 0.5).toFixed(1)}px)\`;
      $('s3-chips').style.opacity = (clamp01(norm(t, 22.24, 22.45)) * exitOp).toFixed(4);

      const ctxP = easeOut(norm(t, 22.32, 22.86));
      $('s3-ctx').style.transform = \`translateY(\${(lerp(36, 0, ctxP) + exitY * 0.6).toFixed(1)}px)\`;
      $('s3-ctx').style.opacity = (clamp01(norm(t, 22.32, 22.55)) * exitOp).toFixed(4);

      // Pulsing LIVE dot
      const pulse = 0.5 + 0.5 * Math.sin(t * 5.0);
      $('s3-live-dot').style.opacity = lerp(0.45, 1.0, pulse).toFixed(3);

      // Phone entrance + micro-press
      const phIn = easeOut(norm(t, 22.02, 22.62));
      let phScale = 1.0;
      if (t >= 27.60 && t < 27.95) phScale = 1.0 - Math.sin(norm(t, 27.60, 27.95) * Math.PI) * 0.03;
      if (t >= 35.62 && t < 35.92) phScale = 1.0 - Math.sin(norm(t, 35.62, 35.92) * Math.PI) * 0.025;
      $('s3-phone-wrap').style.transform = \`translateY(\${(lerp(90, 0, phIn) + exitY).toFixed(1)}px) scale(\${phScale.toFixed(4)})\`;
      $('s3-phone-wrap').style.opacity = (clamp01(norm(t, 22.02, 22.26)) * exitOp).toFixed(4);

      // Step chip states
      const setChip3 = (id, state) => {
        $(id).className = 'step-chip ' + (state === 'active' ? 's3-chip-active' : state === 'done' ? 's3-chip-done' : 's3-chip-idle');
      };
      setChip3('s3-c1', t < 22.3 ? 'idle' : t < 26.0 ? 'active' : 'done');
      setChip3('s3-c2', t < 26.0 ? 'idle' : t < 29.5 ? 'active' : 'done');
      setChip3('s3-c3', t < 29.5 ? 'idle' : t < 33.0 ? 'active' : 'done');
      setChip3('s3-c4', t < 33.0 ? 'idle' : t < 36.0 ? 'active' : 'done');

      // Live conversion count-up (22.4s -> 24.2s)
      const amtCountP = easeOut(norm(t, 22.40, 24.20));
      const fiatAmt = 71347.5 * amtCountP;

      if (t < 26.0) {
        $('s3-ctx-k1').textContent = 'LIVE CONVERSION';
        $('s3-ctx-hero').textContent = '₦' + formatMoney(fiatAmt);
        $('s3-ctx-sub1').textContent = 'From $45.00 USDC · Bal $1,240.50';
        $('s3-ctx-sub2').textContent = 'Fee ₦0.00';
      } else if (t < 29.5) {
        $('s3-ctx-k1').textContent = 'SELECT BANK';
        $('s3-ctx-hero').textContent = t >= 27.6 ? 'GTBank' : '₦71,347.50';
        $('s3-ctx-sub1').textContent = 'Instant bank payout rail';
        $('s3-ctx-sub2').textContent = 'Fee ₦0.00';
      } else if (t < 33.0) {
        $('s3-ctx-k1').textContent = 'NAME RESOLUTION';
        $('s3-ctx-hero').innerHTML = t >= 30.65 ? 'Adaeze O. <span style="color:#10B981;">✓</span>' : '••••4821';
        $('s3-ctx-sub1').textContent = 'GTBank · ••••4821';
        $('s3-ctx-sub2').textContent = t >= 30.65 ? 'Verified' : 'Checking...';
      } else if (t < 36.0) {
        $('s3-ctx-k1').textContent = 'REVIEW PAYOUT';
        $('s3-ctx-hero').textContent = '₦71,347.50';
        $('s3-ctx-sub1').textContent = 'Adaeze O. · GTBank ••••4821';
        $('s3-ctx-sub2').textContent = 'Fee ₦0.00';
      } else if (t < 37.4) {
        $('s3-ctx-k1').textContent = 'PIN CONFIRM';
        $('s3-ctx-hero').textContent = 'Authorizing...';
        $('s3-ctx-sub1').textContent = '₦71,347.50 to Adaeze O.';
        $('s3-ctx-sub2').textContent = 'GTBank ••••4821';
      } else {
        $('s3-ctx-k1').textContent = 'FIAT RECEIPT';
        $('s3-ctx-hero').textContent = '₦71,347.50';
        $('s3-ctx-sub1').textContent = '₦71,347.50 sent to Adaeze O. · GTBank ••••4821';
        $('s3-ctx-sub2').textContent = 'Fee ₦0.00';
      }

      // Phone layers in Shot 3
      const phFiat = $('s3-ph-fiat');
      const phPicker = $('s3-ph-picker');
      const phReview = $('s3-ph-review');
      const pinDim = $('s3-pin-dim');
      const phReceipt = $('s3-ph-receipt');

      const showFiatBase = t < 26.0 || (t >= 29.5 && t < 33.0);
      phFiat.style.display = showFiatBase ? 'block' : 'none';
      phPicker.style.display = t >= 26.0 && t < 29.5 ? 'block' : 'none';
      phReview.style.display = t >= 33.0 && t < 37.4 ? 'flex' : 'none';
      pinDim.style.display = t >= 36.0 && t < 37.4 ? 'block' : 'none';
      phReceipt.style.display = t >= 37.4 ? 'flex' : 'none';

      // Phase 3A (22.0 - 26.0s): Live rate card on send-fiat-dark.png
      if (t < 26.0) {
        $('s3-fiat-rate-card').style.display = 'flex';
        const rcP = easeOut(norm(t, 22.30, 22.85));
        $('s3-fiat-rate-card').style.transform = \`translateY(\${lerp(24, 0, rcP).toFixed(1)}px)\`;
        $('s3-fiat-rate-card').style.opacity = clamp01(norm(t, 22.30, 22.55)).toFixed(4);
        $('s3-ph-fiat-amt').textContent = '₦' + formatMoney(fiatAmt);

        $('s3-acct-filled').style.opacity = '0';
        $('s3-bank-filled').style.opacity = '0';
        $('s3-fiat-cont-btn').style.opacity = '0';
        $('s3-resolved-name').style.opacity = '0';
      }

      // Phase 3B (26.0 - 29.5s): Real bank-picker-dark.png + tap ripple on GTBank
      if (t >= 26.0 && t < 29.5) {
        const pkIn = easeOut(norm(t, 26.0, 26.48));
        phPicker.style.transform = \`translateY(\${lerp(36, 0, pkIn).toFixed(1)}px)\`;
        phPicker.style.opacity = clamp01(norm(t, 26.0, 26.20)).toFixed(4);

        const hl = $('s3-gtb-highlight');
        if (t >= 27.55) {
          const hlP = easeOut(norm(t, 27.55, 27.80));
          hl.style.opacity = hlP.toFixed(4);
          hl.style.transform = \`scale(\${lerp(1.06, 1.0, hlP).toFixed(4)})\`;
        } else {
          hl.style.opacity = '0';
        }
      }

      // Phase 3C (29.5 - 33.0s): Account ••••4821 -> NAME RESOLVES "Adaeze O." verified + zoom 1.0 -> 1.08
      if (t >= 29.5 && t < 33.0) {
        $('s3-fiat-rate-card').style.display = 'none';
        $('s3-bank-filled').style.opacity = '1';

        const acP = easeOut(norm(t, 29.65, 30.15));
        $('s3-acct-filled').style.opacity = acP.toFixed(4);
        const chars = '••••4821';
        const shown = Math.max(1, Math.round(norm(t, 29.65, 30.40) * chars.length));
        $('s3-acct-val').textContent = chars.slice(0, shown);

        if (t >= 30.65) {
          const rnIn = easeOut(norm(t, 30.65, 31.05));
          const rnZoom = easeOut(norm(t, 30.90, 32.85));
          const rnScale = lerp(1.0, 1.08, rnZoom);
          $('s3-resolved-name').style.opacity = clamp01(norm(t, 30.65, 30.88)).toFixed(4);
          $('s3-resolved-name').style.transform = \`translateY(\${lerp(18, 0, rnIn).toFixed(1)}px) scale(\${rnScale.toFixed(4)})\`;
          $('s3-fiat-cont-btn').style.opacity = clamp01(norm(t, 31.10, 31.40)).toFixed(4);
        } else {
          $('s3-resolved-name').style.opacity = '0';
          $('s3-fiat-cont-btn').style.opacity = '0';
        }
      }

      // Phase 3D (33.0 - 36.0s, held 3.0s): Fiat Review Screen + zoom 1.0 -> 1.08 on totals ONLY
      if (t >= 33.0 && t < 37.4) {
        const rvIn = easeOut(norm(t, 33.0, 33.42));
        phReview.style.transform = \`translateY(\${lerp(36, 0, rvIn).toFixed(1)}px)\`;
        phReview.style.opacity = clamp01(norm(t, 33.0, 33.20)).toFixed(4);

        const zoomP = easeOut(norm(t, 33.45, 35.65));
        const tScale = t < 36.0 ? lerp(1.0, 1.08, zoomP) : 1.0;
        $('s3-review-totals').style.transform = \`scale(\${tScale.toFixed(4)})\`;
      }

      // Phase 3E-1 (36.0 - 37.4s): PIN Confirm (4 dots fill)
      if (t >= 36.0 && t < 37.4) {
        const pinIn = easeOut(norm(t, 36.0, 36.32));
        $('s3-pin-sheet').style.transform = \`translateY(\${lerp(100, 0, pinIn).toFixed(1)}%)\`;
        pinDim.style.opacity = clamp01(norm(t, 36.0, 36.20)).toFixed(4);

        const dotTimes = [36.30, 36.55, 36.80, 37.05];
        dotTimes.forEach((dt, i) => {
          const el = $('pin-d' + (i + 1));
          if (t >= dt) {
            const dp = easeOvershoot(norm(t, dt, dt + 0.18));
            el.style.background = '#10B981';
            el.style.borderColor = '#10B981';
            el.style.transform = \`scale(\${lerp(0.75, 1.0, dp).toFixed(3)})\`;
          } else {
            el.style.background = 'transparent';
            el.style.borderColor = '#475569';
            el.style.transform = 'scale(1)';
          }
        });
      }

      // Phase 3E-2 (37.4 - 40.0s): Success + Receipt
      if (t >= 37.4) {
        const okPop = easeOvershoot(norm(t, 37.42, 37.92));
        $('s3-ok-circle').style.transform = \`scale(\${lerp(0.35, 1.0, okPop).toFixed(4)})\`;
        const stP = easeOut(norm(t, 37.56, 38.06));
        $('s3-ok-path').style.strokeDashoffset = (66 * (1 - stP)).toFixed(2);
      }

      // Tap ripples in Shot 3
      renderTapRipple('s3-tap-ring', 's3-tap-dot', t, [
        { t: 25.55, x: 50, y: 23.5 },   // Open bank dropdown
        { t: 27.60, x: 18.6, y: 46.6 }, // Pick GTBank (exact 3x3 grid tile)
        { t: 32.60, x: 50, y: 32.0 },   // Continue after name resolved
        { t: 35.62, x: 50, y: 93.0 },   // Confirm & Send
      ]);
      return;
    }

    // =========================================================
    // SHOT 4 · OUTRO + 2.0s STILL HOLD (40.0s - 45.0s) · #090A0F
    // =========================================================
    showOnlyShot(4);
    const t4 = Math.min(t, 43.0); // 43.00s - 45.00s held 100% still

    const o1 = easeOvershoot(norm(t4, 40.08, 40.82));
    const o2 = easeOvershoot(norm(t4, 40.145, 40.885));
    const o3 = easeOvershoot(norm(t4, 40.21, 40.95));
    animateFlowingArcs(
      's4',
      o1,
      o2,
      o3,
      clamp01(norm(t4, 40.08, 40.28)),
      clamp01(norm(t4, 40.145, 40.345)),
      clamp01(norm(t4, 40.21, 40.41)),
      0.65
    );

    const wmP = easeOut(norm(t4, 40.75, 41.32));
    $('s4-wordmark').style.transform = \`translateY(\${lerp(28, 0, wmP).toFixed(1)}px)\`;
    $('s4-wordmark').style.opacity = clamp01(norm(t4, 40.75, 41.00)).toFixed(4);

    revealWords('s4t', IS_V ? [0, 1, 3, 4] : [0, 1, 2, 3], t4, 41.02, 0.44, 0.065);

    const sumP = easeOut(norm(t4, 41.45, 42.05));
    $('s4-summary').style.transform = \`translateY(\${lerp(26, 0, sumP).toFixed(1)}px)\`;
    $('s4-summary').style.opacity = clamp01(norm(t4, 41.45, 41.72)).toFixed(4);

    const fnP = easeOut(norm(t4, 41.80, 42.35));
    $('s4-footnote').style.transform = \`translateY(\${lerp(16, 0, fnP).toFixed(1)}px)\`;
    $('s4-footnote').style.opacity = clamp01(norm(t4, 41.80, 42.10)).toFixed(4);
  };
</script>
</body>
</html>`;

async function main() {
  console.log(
    `[KUDI Film 02] ASPECT=${ASPECT} (${WIDTH}x${HEIGHT} @ ${FPS}fps, ${TOTAL_FRAMES} frames, scale=${SCALE_FACTOR}) -> ${OUT_DIR}`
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
    console.log(`[KUDI Film 02] Saved preview ${file} (t=${t.toFixed(2)}s)`);
  }

  if (PREVIEW_ONLY) {
    await browser.close();
    console.log(`[KUDI Film 02] ASPECT=${ASPECT} PREVIEW_ONLY=1 complete.`);
    return;
  }

  console.log(`[KUDI Film 02] Encoding ${TOTAL_FRAMES} frames -> ${OUTPUT_WEBM}...`);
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
        `[KUDI Film 02] ${ASPECT} Frame ${i + 1}/${TOTAL_FRAMES} (t=${t.toFixed(2)}s) — ${elapsed}s elapsed`
      );
    }
  }

  ffmpeg.stdin.end();
  await ffmpegExit;
  await browser.close();

  const stat = fs.statSync(OUTPUT_WEBM);
  console.log(
    `[KUDI Film 02] DONE! ${OUTPUT_WEBM} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`
  );
}

main().catch((err) => {
  console.error('[KUDI Film 02] ERROR:', err);
  process.exit(1);
});
