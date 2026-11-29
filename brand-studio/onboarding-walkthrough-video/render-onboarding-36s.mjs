import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/ahmadou/.cache/ms-playwright-go/1.57.0/package');

const CHROMIUM_PATH =
  '/home/ahmadou/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell';
const FFMPEG_PATH = '/home/ahmadou/.cache/ms-playwright/ffmpeg-1011/ffmpeg-linux';

const WALKTHROUGH_DIR = '/home/ahmadou/metropolis/screenshots/account-creation-walkthrough';
const LOGOS_DIR = '/home/ahmadou/metropolis/apps/wallet/assets/logos';
const FONTS_DIR = '/home/ahmadou/metropolis/apps/wallet/assets/fonts';
const OUT_DIR =
  process.env.OUT_DIR || '/home/ahmadou/metropolis/brand-studio/onboarding-walkthrough-video';

const ASPECT = (process.env.ASPECT || '16x9').toLowerCase() === '9x16' ? '9x16' : '16x9';
const IS_VERTICAL = ASPECT === '9x16';

const BASE_W = IS_VERTICAL ? 1080 : 1920;
const BASE_H = IS_VERTICAL ? 1920 : 1080;

const WIDTH = Number(process.env.WIDTH || BASE_W);
const HEIGHT = Number(process.env.HEIGHT || BASE_H);
const FPS = Number(process.env.FPS || 24);
const DURATION = 36.0;
const TOTAL_FRAMES = Math.round(DURATION * FPS);
const PREVIEW_ONLY = process.env.PREVIEW_ONLY === '1';

const SCALE_FACTOR = WIDTH / BASE_W;
const OUTPUT_WEBM = path.join(OUT_DIR, `kudi-onboarding-36s-${ASPECT}.webm`);

const PREVIEW_TIMES = IS_VERTICAL
  ? [
      { file: 'preview-9x16-scene-2.png', t: 7.5 },
      { file: 'preview-9x16-scene-3.png', t: 14.6 },
      { file: 'preview-9x16-scene-5.png', t: 24.4 },
      { file: 'preview-9x16-scene-7.png', t: 35.2 },
    ]
  : [
      { file: 'preview-16x9-scene-1.png', t: 2.4 },
      { file: 'preview-16x9-scene-2.png', t: 7.5 },
      { file: 'preview-16x9-scene-3.png', t: 14.6 },
      { file: 'preview-16x9-scene-4.png', t: 19.2 },
      { file: 'preview-16x9-scene-5.png', t: 24.4 },
      { file: 'preview-16x9-scene-6.png', t: 30.6 },
      { file: 'preview-16x9-scene-7.png', t: 35.2 },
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
  s02Email: loadDataUri(WALKTHROUGH_DIR, '02-welcome-email-filled.png'),
  s03Otp: loadDataUri(WALKTHROUGH_DIR, '03-email-otp-verification.png'),
  s03bName: loadDataUri(WALKTHROUGH_DIR, '03b-onboarding-step1-name.png'),
  s03cHandle: loadDataUri(WALKTHROUGH_DIR, '03c-onboarding-step2-username.png'),
  s03dDob: loadDataUri(WALKTHROUGH_DIR, '03d-onboarding-step3-dob-picker.png'),
  s03eAvatar: loadDataUri(WALKTHROUGH_DIR, '03e-onboarding-step4-avatar.png'),
  s04Dash: loadDataUri(WALKTHROUGH_DIR, '04-new-account-dashboard.png'),
  s05Deposit: loadDataUri(WALKTHROUGH_DIR, '05-deposit-address-sheet.png'),
  s06KycIntro: loadDataUri(WALKTHROUGH_DIR, '06-kyc-verification-intro.png'),
  s07KycNuban: loadDataUri(WALKTHROUGH_DIR, '07-kyc-verified-nuban.png'),
  s08Pin: loadDataUri(WALKTHROUGH_DIR, '08-create-security-pin.png'),
  s09Lock: loadDataUri(WALKTHROUGH_DIR, '09-auth-lock-welcome-back.png'),
  s10Profile: loadDataUri(WALKTHROUGH_DIR, '10-user-profile.png'),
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

function flowingArcsSvg(idPrefix, size = 320) {
  return `
    <svg id="${idPrefix}-svg" width="${size}" height="${size}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;display:block;">
      <g id="${idPrefix}-p1" style="transform-origin:256px 256px;">
        <path d="${C1_ARC_EMERALD}" fill="#10B981"/>
      </g>
      <g id="${idPrefix}-p2" style="transform-origin:256px 256px;">
        <path d="${C1_ARC_AMBER}" fill="#F59E0B"/>
      </g>
      <g id="${idPrefix}-p3" style="transform-origin:256px 256px;">
        <path d="${C1_ARC_NAVY}" fill="#FFFFFF"/>
      </g>
    </svg>
  `;
}

function iconImg(src, alt, size = 32, bg = 'transparent') {
  return `<span class="tok-icon" style="width:${size}px;height:${size}px;background:${bg};"><img src="${src}" alt="${alt}" /></span>`;
}
const iconUsdc = (s = 32) => iconImg(IMAGES.usdc, 'USDC', s);
const iconNgnc = (s = 32) => iconImg(IMAGES.ngnc, 'NGN', s);
const iconSolana = (s = 32) => iconImg(IMAGES.solana, 'Solana', s, '#090A0F');
const iconMonad = (s = 32) => iconImg(IMAGES.monad, 'Monad', s, '#090A0F');
const iconAusd = (s = 32) => iconImg(IMAGES.ausd, 'AUSD', s);

function iconUsdt(size = 32) {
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

// UNCLIPPED EXACT 390:844 FLAT PHONE MOCKUP (0% hidden pixels!)
function multiScreenPhone({ id, screens, darkBgFrame = true }) {
  const bezelBg = darkBgFrame ? '#13151E' : '#090A0F';
  const bezelStroke = darkBgFrame ? 'rgba(255,255,255,0.16)' : '#191C24';

  const layers = screens
    .map(
      (s, i) =>
        `<img id="${id}-img-${i}" class="screen-layer" src="${s.src}" alt="" style="z-index:${i + 1};opacity:${i === 0 ? 1 : 0};" />`
    )
    .join('\n');

  return `
    <div id="${id}" class="phone-shell">
      <div class="phone-frame" style="background:${bezelBg};border-color:${bezelStroke};">
        <div class="phone-screen" style="background:#090A0F;">
          ${layers}
          <div id="${id}-tap-ring" class="tap-ring"></div>
          <div id="${id}-tap-dot" class="tap-dot"></div>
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

  .scene {
    position: absolute;
    inset: 0;
    width: ${BASE_W}px;
    height: ${BASE_H}px;
    overflow: hidden;
    display: none;
  }

  /* UNCLIPPED 390:844 PHONE SHELL */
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
  .screen-layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    will-change: transform, opacity;
  }
  .tap-ring {
    position: absolute;
    width: 86px;
    height: 86px;
    margin-left: -43px;
    margin-top: -43px;
    border-radius: 999px;
    border: 5px solid #10B981;
    pointer-events: none;
    z-index: 20;
    opacity: 0;
  }
  .tap-dot {
    position: absolute;
    width: 28px;
    height: 28px;
    margin-left: -14px;
    margin-top: -14px;
    border-radius: 999px;
    background: #10B981;
    pointer-events: none;
    z-index: 21;
    opacity: 0;
  }

  /* Shared Split / Stacked Stage */
  .split-stage {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '72px 56px 56px 56px' : '0 116px'};
    gap: ${IS_VERTICAL ? '32px' : '74px'};
  }
  .copy-col {
    width: ${IS_VERTICAL ? '100%' : '820px'};
    display: flex;
    flex-direction: column;
    align-items: ${IS_VERTICAL ? 'center' : 'flex-start'};
    text-align: ${IS_VERTICAL ? 'center' : 'left'};
    gap: ${IS_VERTICAL ? '18px' : '22px'};
  }
  .phone-col {
    position: relative;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    will-change: transform, opacity;
  }

  .step-pill-dark {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 22px;
    border-radius: 999px;
    background: #13151E;
    border: 1.5px solid rgba(255,255,255,0.14);
    color: #34D399;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 18 : 16}px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .step-pill-light {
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
  .pill-dot {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    background: #10B981;
  }
  .headline-lg {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 52 : 58}px;
    line-height: 1.08;
    letter-spacing: -0.04em;
  }
  .sub-copy {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: ${IS_VERTICAL ? 24 : 24}px;
    line-height: 1.4;
    max-width: ${IS_VERTICAL ? '860px' : '740px'};
  }

  /* =========================================================
     SCENE 1 · INTRO (0.0 - 3.5s) · #090A0F
     ========================================================= */
  #scene-1 {
    background: #090A0F;
  }
  .s1-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${IS_VERTICAL ? 34 : 28}px;
    padding: 0 64px;
    text-align: center;
  }
  .s1-wordmark {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 76 : 66}px;
    letter-spacing: 0.24em;
    color: #FFFFFF;
    text-indent: 0.24em;
  }
  .s1-sub {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 46 : 50}px;
    line-height: 1.14;
    letter-spacing: -0.035em;
    color: #FFFFFF;
  }

  /* =========================================================
     SCENE 2 · PASSWORDLESS SIGN-UP (3.5 - 9.0s) · #F8FAFC
     ========================================================= */
  #scene-2 {
    background: #F8FAFC;
  }
  .s2-badges {
    display: flex;
    flex-wrap: wrap;
    justify-content: ${IS_VERTICAL ? 'center' : 'flex-start'};
    gap: 12px;
    margin-top: 6px;
  }
  .s2-chip {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 12px 20px;
    border-radius: 16px;
    background: #FFFFFF;
    border: 2px solid #E2E8F0;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 18 : 18}px;
    color: #0F172A;
  }
  .s2-chip-check {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: #10B981;
    color: #FFFFFF;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 14px;
  }

  /* =========================================================
     SCENE 3 · PROFILE SETUP 4-STEP CHECKLIST (9.0 - 15.5s) · #090A0F
     ========================================================= */
  #scene-3 {
    background: #090A0F;
  }
  .checklist {
    width: 100%;
    display: grid;
    grid-template-columns: ${IS_VERTICAL ? '1fr 1fr' : '1fr'};
    gap: 14px;
  }
  .chk-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: ${IS_VERTICAL ? '16px 20px' : '20px 24px'};
    border-radius: 18px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.10);
    transition: none;
  }
  .chk-left {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .chk-badge {
    width: 34px;
    height: 34px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: 16px;
    flex-shrink: 0;
  }
  .chk-label {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 20 : 24}px;
    letter-spacing: -0.02em;
    color: #FFFFFF;
  }
  .chk-status {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 13px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  /* =========================================================
     SCENE 4 · INSTANT WALLETS (15.5 - 20.5s) · #111318
     ========================================================= */
  #scene-4 {
    background: #111318;
  }
  .s4-token-strip {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: ${IS_VERTICAL ? 'center' : 'flex-start'};
    gap: 10px;
  }
  .s4-tok-chip {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 8px 16px 8px 10px;
    border-radius: 999px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.12);
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 17 : 17}px;
    color: #FFFFFF;
  }
  .s4-tok-chip-accent {
    background: #090A0F;
    border-color: #10B981;
  }
  .s4-info-card {
    width: 100%;
    padding: 22px 26px;
    border-radius: 20px;
    background: #090A0F;
    border: 2px solid rgba(16,185,129,0.45);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .s4-info-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 14px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #34D399;
  }
  .s4-info-val {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 24 : 26}px;
    color: #FFFFFF;
    letter-spacing: -0.02em;
  }

  /* =========================================================
     SCENE 5 · IDENTITY & NUBAN (20.5 - 26.0s) · #F8FAFC
     ========================================================= */
  #scene-5 {
    background: #F8FAFC;
  }
  .kyc-grid {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .kyc-card {
    background: #FFFFFF;
    border: 2px solid #E2E8F0;
    border-radius: 20px;
    padding: ${IS_VERTICAL ? '16px 20px' : '20px 24px'};
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
  .kyc-card-nuban {
    grid-column: 1 / -1;
    background: #090A0F;
    border-color: #10B981;
  }
  .kyc-label {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 14px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #475569;
  }
  .kyc-card-nuban .kyc-label {
    color: #94A3B8;
  }
  .kyc-val {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 28 : 34}px;
    color: #0F172A;
    letter-spacing: -0.03em;
  }
  .kyc-card-nuban .kyc-val {
    color: #FFFFFF;
    font-size: ${IS_VERTICAL ? 30 : 36}px;
  }
  .nuban-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .nuban-left {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .verified-pill {
    padding: 6px 14px;
    border-radius: 999px;
    background: #10B981;
    color: #090A0F;
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 13px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  /* =========================================================
     SCENE 6 · SECURITY & PROFILE (26.0 - 31.5s) · #090A0F
     ========================================================= */
  #scene-6 {
    background: #090A0F;
  }
  .sec-bar {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
  }
  .sec-pill {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: ${IS_VERTICAL ? '16px 16px' : '20px 22px'};
    border-radius: 18px;
    background: #13151E;
    border: 2px solid rgba(255,255,255,0.10);
  }
  .sec-num {
    font-family: 'Nunito_700Bold', sans-serif;
    font-size: 13px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #94A3B8;
  }
  .sec-title {
    font-family: 'SpaceMono_400Regular', monospace;
    font-size: ${IS_VERTICAL ? 18 : 20}px;
    line-height: 1.2;
    color: #FFFFFF;
  }

  /* =========================================================
     SCENE 7 · OUTRO & 1.5s STILL HOLD (31.5 - 36.0s) · #090A0F
     ========================================================= */
  #scene-7 {
    background: #090A0F;
  }
  #s7-recede-phone {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: ${IS_VERTICAL ? 'column' : 'row'};
    align-items: center;
    justify-content: ${IS_VERTICAL ? 'flex-start' : 'space-between'};
    padding: ${IS_VERTICAL ? '72px 56px 56px 56px' : '0 116px'};
    gap: ${IS_VERTICAL ? '32px' : '74px'};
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
       SCENE 1 · INTRO (0.0 - 3.5s) · #090A0F
       ======================================================= -->
  <section id="scene-1" class="scene">
    <div class="s1-center">
      <div id="s1-symbol-wrap">
        ${flowingArcsSvg('s1', IS_VERTICAL ? 380 : 310)}
      </div>
      <div id="s1-wordmark" class="s1-wordmark">KUDI</div>
      <div id="s1-sub" class="s1-sub">
        ${
          IS_VERTICAL
            ? kineticWords('s1t', ['Create', 'your', 'account', '<br/>', 'in', '60', 'seconds.'], { 5: '#10B981', 6: '#10B981' })
            : kineticWords('s1t', ['Create', 'your', 'account', 'in', '60', 'seconds.'], { 4: '#10B981', 5: '#10B981' })
        }
      </div>
    </div>
  </section>

  <!-- =======================================================
       SCENE 2 · PASSWORDLESS SIGN-UP (3.5 - 9.0s) · #F8FAFC
       ======================================================= -->
  <section id="scene-2" class="scene">
    <div class="split-stage">
      <div class="copy-col">
        <div id="s2-pill" class="step-pill-light">
          <span class="pill-dot"></span>
          <span>STEP 01 · PASSWORDLESS SIGN-UP</span>
        </div>
        <h1 class="headline-lg" style="color:#0F172A;">
          ${kineticWords('s2t', ['Email', 'in.', '<br/>', 'Code', 'verified.'], { 3: '#10B981', 4: '#10B981' })}
        </h1>
        <p id="s2-sub" class="sub-copy" style="color:#475569;">
          No passwords. No seed phrases. Secured by Privy.
        </p>
        <div id="s2-badges" class="s2-badges">
          <span class="s2-chip"><span class="s2-chip-check">✓</span><span>Instant Email OTP</span></span>
          <span class="s2-chip"><span class="s2-chip-check">✓</span><span>Embedded Privy Wallet</span></span>
        </div>
      </div>

      <div id="s2-phone-col" class="phone-col">
        ${multiScreenPhone({
          id: 's2-phone',
          darkBgFrame: false,
          screens: [{ src: IMAGES.s02Email }, { src: IMAGES.s03Otp }],
        })}
      </div>
    </div>
  </section>

  <!-- =======================================================
       SCENE 3 · PROFILE SETUP (9.0 - 15.5s) · #090A0F
       ======================================================= -->
  <section id="scene-3" class="scene">
    <div class="split-stage">
      <div class="copy-col">
        <div id="s3-pill" class="step-pill-dark">
          <span class="pill-dot"></span>
          <span>STEP 02 · PROFILE SETUP</span>
        </div>
        <h2 class="headline-lg" style="color:#FFFFFF;">
          ${kineticWords('s3t', ['Make', 'it', 'yours', '<br/>', 'in', '4', 'taps.'], { 5: '#10B981', 6: '#10B981' })}
        </h2>

        <div class="checklist">
          <div id="s3-chk-0" class="chk-row">
            <div class="chk-left">
              <span id="s3-chk-b0" class="chk-badge">1</span>
              <span class="chk-label">Official Name</span>
            </div>
            <span id="s3-chk-s0" class="chk-status">ACTIVE</span>
          </div>
          <div id="s3-chk-1" class="chk-row">
            <div class="chk-left">
              <span id="s3-chk-b1" class="chk-badge">2</span>
              <span class="chk-label">Unique @handle</span>
            </div>
            <span id="s3-chk-s1" class="chk-status">NEXT</span>
          </div>
          <div id="s3-chk-2" class="chk-row">
            <div class="chk-left">
              <span id="s3-chk-b2" class="chk-badge">3</span>
              <span class="chk-label">Date of Birth (18+)</span>
            </div>
            <span id="s3-chk-s2" class="chk-status">NEXT</span>
          </div>
          <div id="s3-chk-3" class="chk-row">
            <div class="chk-left">
              <span id="s3-chk-b3" class="chk-badge">4</span>
              <span class="chk-label">Blobatar Avatar</span>
            </div>
            <span id="s3-chk-s3" class="chk-status">NEXT</span>
          </div>
        </div>
      </div>

      <div id="s3-phone-col" class="phone-col">
        ${multiScreenPhone({
          id: 's3-phone',
          darkBgFrame: true,
          screens: [
            { src: IMAGES.s03bName },
            { src: IMAGES.s03cHandle },
            { src: IMAGES.s03dDob },
            { src: IMAGES.s03eAvatar },
          ],
        })}
      </div>
    </div>
  </section>

  <!-- =======================================================
       SCENE 4 · INSTANT WALLETS (15.5 - 20.5s) · #111318
       ======================================================= -->
  <section id="scene-4" class="scene">
    <div class="split-stage">
      <div class="copy-col">
        <div id="s4-pill" class="step-pill-dark">
          <span class="pill-dot"></span>
          <span>STEP 03 · INSTANT WALLETS</span>
        </div>
        <h2 class="headline-lg" style="color:#FFFFFF;">
          ${kineticWords('s4t', ['Deposit', 'stablecoins.', '<br/>', 'Spend', 'naira.'], { 3: '#10B981', 4: '#10B981' })}
        </h2>

        <div id="s4-tokens" class="s4-token-strip">
          <span class="s4-tok-chip s4-tok-chip-accent">${iconSolana(30)}<span>Solana</span></span>
          <span class="s4-tok-chip s4-tok-chip-accent">${iconMonad(30)}<span>Monad</span></span>
          <span class="s4-tok-chip">${iconUsdc(30)}<span>USDC</span></span>
          <span class="s4-tok-chip">${iconUsdt(30)}<span>USDT</span></span>
          <span class="s4-tok-chip">${iconAusd(30)}<span>AUSD</span></span>
          <span class="s4-tok-chip">${iconNgnc(30)}<span>NGN</span></span>
        </div>

        <div id="s4-card" class="s4-info-card">
          <span class="s4-info-label">AUTO-PROVISIONED ON SIGN-UP</span>
          <span class="s4-info-val">Instant Solana &amp; Monad QR Deposit Address</span>
        </div>
      </div>

      <div id="s4-phone-col" class="phone-col">
        ${multiScreenPhone({
          id: 's4-phone',
          darkBgFrame: true,
          screens: [{ src: IMAGES.s04Dash }, { src: IMAGES.s05Deposit }],
        })}
      </div>
    </div>
  </section>

  <!-- =======================================================
       SCENE 5 · IDENTITY & NUBAN (20.5 - 26.0s) · #F8FAFC
       ======================================================= -->
  <section id="scene-5" class="scene">
    <div class="split-stage">
      <div class="copy-col">
        <div id="s5-pill" class="step-pill-light">
          <span class="pill-dot"></span>
          <span>STEP 04 · IDENTITY &amp; NUBAN</span>
        </div>
        <h2 class="headline-lg" style="color:#0F172A;">
          ${kineticWords('s5t', ['Verify', 'once.', '<br/>', 'Unlock', '₦5M/day.'], { 4: '#10B981' })}
        </h2>

        <div class="kyc-grid">
          <div id="s5-c1" class="kyc-card">
            <span class="kyc-label">Tier 1 · BVN / NIN</span>
            <span class="kyc-val mono">₦100,000/day</span>
          </div>
          <div id="s5-c2" class="kyc-card">
            <span class="kyc-label">Tier 2 · Hosted Selfie</span>
            <span class="kyc-val mono" style="color:#10B981;">₦5,000,000/day</span>
          </div>
          <div id="s5-c3" class="kyc-card kyc-card-nuban">
            <span class="kyc-label">Dedicated NUBAN</span>
            <div class="nuban-row">
              <div class="nuban-left">
                ${iconNgnc(38)}
                <span class="kyc-val mono">GTBank · 0829410523</span>
              </div>
              <span id="s5-verified-badge" class="verified-pill">VERIFIED</span>
            </div>
          </div>
        </div>
      </div>

      <div id="s5-phone-col" class="phone-col">
        ${multiScreenPhone({
          id: 's5-phone',
          darkBgFrame: false,
          screens: [{ src: IMAGES.s06KycIntro }, { src: IMAGES.s07KycNuban }],
        })}
      </div>
    </div>
  </section>

  <!-- =======================================================
       SCENE 6 · SECURITY & PROFILE (26.0 - 31.5s) · #090A0F
       ======================================================= -->
  <section id="scene-6" class="scene">
    <div class="split-stage">
      <div class="copy-col">
        <div id="s6-pill" class="step-pill-dark">
          <span class="pill-dot"></span>
          <span>STEP 05 · SECURITY &amp; PROFILE</span>
        </div>
        <h2 class="headline-lg" style="color:#FFFFFF;">
          ${kineticWords('s6t', ['Protected', 'by', 'PIN.', '<br/>', 'Ready', 'to', 'go.'], { 4: '#10B981', 5: '#10B981', 6: '#10B981' })}
        </h2>

        <div class="sec-bar">
          <div id="s6-step-0" class="sec-pill">
            <span id="s6-num-0" class="sec-num">01 · PIN</span>
            <span class="sec-title">Set 4-Digit<br/>PIN</span>
          </div>
          <div id="s6-step-1" class="sec-pill">
            <span id="s6-num-1" class="sec-num">02 · LOCK</span>
            <span class="sec-title">Biometric<br/>Lock</span>
          </div>
          <div id="s6-step-2" class="sec-pill">
            <span id="s6-num-2" class="sec-num">03 · READY</span>
            <span class="sec-title">Your<br/>Profile</span>
          </div>
        </div>
      </div>

      <div id="s6-phone-col" class="phone-col">
        ${multiScreenPhone({
          id: 's6-phone',
          darkBgFrame: true,
          screens: [
            { src: IMAGES.s08Pin },
            { src: IMAGES.s09Lock },
            { src: IMAGES.s10Profile },
          ],
        })}
      </div>
    </div>
  </section>

  <!-- =======================================================
       SCENE 7 · OUTRO & 1.5s STILL HOLD (31.5 - 36.0s) · #090A0F
       ======================================================= -->
  <section id="scene-7" class="scene">
    <div id="s7-recede-phone">
      <div class="copy-col" style="opacity:0;"></div>
      <div id="s7-phone-exit" class="phone-col">
        ${multiScreenPhone({
          id: 's7-phone',
          darkBgFrame: true,
          screens: [{ src: IMAGES.s10Profile }],
        })}
      </div>
    </div>

    <div class="s7-lockup">
      <div class="s7-brand-row">
        <div id="s7-symbol-wrap">
          ${flowingArcsSvg('s7', IS_VERTICAL ? 290 : 230)}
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

  function showOnlyScene(num) {
    for (let i = 1; i <= 7; i++) {
      $('scene-' + i).style.display = i === num ? 'block' : 'none';
    }
  }

  function revealWords(prefix, indices, t, startT, dur = 0.40, stagger = 0.05) {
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

  function renderTap(phoneId, t, tapT, leftPct, topPct) {
    const ring = $(phoneId + '-tap-ring');
    const dot = $(phoneId + '-tap-dot');
    if (t >= tapT && t < tapT + 0.58) {
      ring.style.left = leftPct + '%';
      ring.style.top = topPct + '%';
      dot.style.left = leftPct + '%';
      dot.style.top = topPct + '%';
      const rp = easeOut(norm(t, tapT, tapT + 0.56));
      ring.style.opacity = (1 - rp).toFixed(4);
      ring.style.transform = \`scale(\${lerp(0.35, 1.55, rp).toFixed(3)})\`;
      dot.style.opacity = (1 - norm(t, tapT, tapT + 0.40)).toFixed(4);
      dot.style.transform = \`scale(\${lerp(0.5, 1.05, rp).toFixed(3)})\`;
    } else {
      ring.style.opacity = '0';
      dot.style.opacity = '0';
    }
  }

  // Smooth horizontal or vertical slide transition between stacked screenshots inside phone
  function renderScreenDeck(phoneId, count, t, switchTimes, axis = 'X') {
    for (let i = 0; i < count; i++) {
      const img = $(phoneId + '-img-' + i);
      if (!img) continue;
      if (i === 0) {
        img.style.opacity = '1';
        img.style.transform = 'translate(0, 0)';
      } else {
        const sw = switchTimes[i - 1];
        if (t >= sw) {
          const p = easeOut(norm(t, sw, sw + 0.42));
          img.style.opacity = clamp01(norm(t, sw, sw + 0.14)).toFixed(4);
          if (axis === 'Y') {
            img.style.transform = \`translateY(\${lerp(24, 0, p).toFixed(2)}%)\`;
          } else {
            img.style.transform = \`translateX(\${lerp(100, 0, p).toFixed(2)}%)\`;
          }
        } else {
          img.style.opacity = '0';
          img.style.transform = axis === 'Y' ? 'translateY(24%)' : 'translateX(100%)';
        }
      }
    }
  }

  window.renderFrame = function renderFrame(t) {
    // =========================================================
    // SCENE 1 · INTRO (0.0 - 3.5s) · #090A0F
    // =========================================================
    if (t < 3.5) {
      showOnlyScene(1);

      const p1 = easeOut(norm(t, 0.12, 0.90));
      const p2 = easeOut(norm(t, 0.185, 0.965));
      const p3 = easeOut(norm(t, 0.25, 1.03));

      animateFlowingArcs(
        's1',
        p1,
        p2,
        p3,
        clamp01(norm(t, 0.12, 0.30)),
        clamp01(norm(t, 0.185, 0.365)),
        clamp01(norm(t, 0.25, 0.43)),
        1.0
      );

      const snapP = norm(t, 0.86, 1.56);
      const snapScale = 1 + Math.sin(snapP * Math.PI) * 0.06 * (1 - snapP * 0.25);
      $('s1-symbol-wrap').style.transform = \`scale(\${snapScale.toFixed(4)})\`;

      const wmP = easeOut(norm(t, 1.10, 1.72));
      $('s1-wordmark').style.transform = \`translateY(\${lerp(32, 0, wmP).toFixed(1)}px)\`;
      $('s1-wordmark').style.opacity = clamp01(norm(t, 1.10, 1.38)).toFixed(4);

      revealWords('s1t', IS_V ? [0, 1, 2, 4, 5, 6] : [0, 1, 2, 3, 4, 5], t, 1.32, 0.42, 0.055);
      return;
    }

    // =========================================================
    // SCENE 2 · PASSWORDLESS SIGN-UP (3.5 - 9.0s) · #F8FAFC
    // =========================================================
    if (t < 9.0) {
      showOnlyScene(2);

      const pPill = easeOut(norm(t, 3.56, 4.10));
      $('s2-pill').style.transform = \`translateY(\${lerp(28, 0, pPill).toFixed(1)}px)\`;
      $('s2-pill').style.opacity = clamp01(norm(t, 3.56, 3.76)).toFixed(4);

      revealWords('s2t', [0, 1, 3, 4], t, 3.64, 0.40, 0.055);

      const pSub = easeOut(norm(t, 3.88, 4.42));
      $('s2-sub').style.transform = \`translateY(\${lerp(28, 0, pSub).toFixed(1)}px)\`;
      $('s2-sub').style.opacity = clamp01(norm(t, 3.88, 4.10)).toFixed(4);

      const pBad = easeOut(norm(t, 4.02, 4.58));
      $('s2-badges').style.transform = \`translateY(\${lerp(28, 0, pBad).toFixed(1)}px)\`;
      $('s2-badges').style.opacity = clamp01(norm(t, 4.02, 4.24)).toFixed(4);

      const phP = easeOut(norm(t, 3.50, 4.25));
      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : lerp(-6, -2.5, norm(t, 3.5, 9.0));
      let tapScale = 1.0;
      if (t >= 5.74 && t < 6.06) {
        tapScale = 1.0 - Math.sin(norm(t, 5.74, 6.06) * Math.PI) * 0.032;
      }
      $('s2-phone-col').style.transform = \`perspective(1400px) rotateY(\${rotY.toFixed(2)}deg) translateY(\${(lerp(140, 0, phP) + floatY).toFixed(1)}px) scale(\${tapScale.toFixed(4)})\`;
      $('s2-phone-col').style.opacity = clamp01(norm(t, 3.50, 3.75)).toFixed(4);

      renderTap('s2-phone', t, 5.75, 50, 62);
      renderScreenDeck('s2-phone', 2, t, [6.0], 'X');
      return;
    }

    // =========================================================
    // SCENE 3 · PROFILE SETUP 4-STEP CHECKLIST (9.0 - 15.5s) · #090A0F
    // 03b (9.0-10.6) -> 03c (10.6-12.2) -> 03d (12.2-13.8) -> 03e (13.8-15.5)
    // =========================================================
    if (t < 15.5) {
      showOnlyScene(3);

      const pPill = easeOut(norm(t, 9.06, 9.60));
      $('s3-pill').style.transform = \`translateY(\${lerp(28, 0, pPill).toFixed(1)}px)\`;
      $('s3-pill').style.opacity = clamp01(norm(t, 9.06, 9.26)).toFixed(4);

      revealWords('s3t', [0, 1, 2, 4, 5, 6], t, 9.12, 0.40, 0.05);

      const activeIdx = t < 10.6 ? 0 : t < 12.2 ? 1 : t < 13.8 ? 2 : 3;

      for (let i = 0; i < 4; i++) {
        const row = $('s3-chk-' + i);
        const badge = $('s3-chk-b' + i);
        const status = $('s3-chk-s' + i);
        const cP = easeOut(norm(t, 9.24 + i * 0.06, 9.80 + i * 0.06));
        row.style.transform = \`translateY(\${lerp(36, 0, cP).toFixed(1)}px)\`;
        row.style.opacity = clamp01(norm(t, 9.24 + i * 0.06, 9.46 + i * 0.06)).toFixed(4);

        if (i < activeIdx) {
          // Completed
          row.style.background = '#13151E';
          row.style.borderColor = 'rgba(16,185,129,0.45)';
          badge.style.background = '#10B981';
          badge.style.color = '#090A0F';
          badge.textContent = '✓';
          status.textContent = 'DONE';
          status.style.color = '#34D399';
        } else if (i === activeIdx) {
          // Active
          row.style.background = '#16241F';
          row.style.borderColor = '#10B981';
          badge.style.background = '#10B981';
          badge.style.color = '#090A0F';
          badge.textContent = String(i + 1);
          status.textContent = 'ACTIVE';
          status.style.color = '#34D399';
        } else {
          // Upcoming
          row.style.background = '#13151E';
          row.style.borderColor = 'rgba(255,255,255,0.10)';
          badge.style.background = '#191C24';
          badge.style.color = '#94A3B8';
          badge.textContent = String(i + 1);
          status.textContent = 'NEXT';
          status.style.color = '#64748B';
        }
      }

      const phP = easeOut(norm(t, 9.0, 9.75));
      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : lerp(-6, -2.5, norm(t, 9.0, 15.5));
      $('s3-phone-col').style.transform = \`perspective(1400px) rotateY(\${rotY.toFixed(2)}deg) translateY(\${(lerp(130, 0, phP) + floatY).toFixed(1)}px)\`;
      $('s3-phone-col').style.opacity = clamp01(norm(t, 9.0, 9.25)).toFixed(4);

      renderScreenDeck('s3-phone', 4, t, [10.6, 12.2, 13.8], 'X');
      return;
    }

    // =========================================================
    // SCENE 4 · INSTANT WALLETS (15.5 - 20.5s) · #111318
    // 04-dashboard (15.5-17.6) -> tap Deposit (17.35) -> 05-deposit-sheet (17.6-20.5)
    // =========================================================
    if (t < 20.5) {
      showOnlyScene(4);

      const pPill = easeOut(norm(t, 15.56, 16.10));
      $('s4-pill').style.transform = \`translateY(\${lerp(28, 0, pPill).toFixed(1)}px)\`;
      $('s4-pill').style.opacity = clamp01(norm(t, 15.56, 15.76)).toFixed(4);

      revealWords('s4t', [0, 1, 3, 4], t, 15.62, 0.40, 0.055);

      const tokP = easeOut(norm(t, 15.82, 16.38));
      $('s4-tokens').style.transform = \`translateY(\${lerp(30, 0, tokP).toFixed(1)}px)\`;
      $('s4-tokens').style.opacity = clamp01(norm(t, 15.82, 16.05)).toFixed(4);

      const cP = easeOut(norm(t, 15.96, 16.52));
      $('s4-card').style.transform = \`translateY(\${lerp(36, 0, cP).toFixed(1)}px)\`;
      $('s4-card').style.opacity = clamp01(norm(t, 15.96, 16.20)).toFixed(4);

      const phP = easeOut(norm(t, 15.50, 16.25));
      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : lerp(-6, -2.5, norm(t, 15.5, 20.5));
      let tapScale = 1.0;
      if (t >= 17.32 && t < 17.64) {
        tapScale = 1.0 - Math.sin(norm(t, 17.32, 17.64) * Math.PI) * 0.032;
      }
      $('s4-phone-col').style.transform = \`perspective(1400px) rotateY(\${rotY.toFixed(2)}deg) translateY(\${(lerp(130, 0, phP) + floatY).toFixed(1)}px) scale(\${tapScale.toFixed(4)})\`;
      $('s4-phone-col').style.opacity = clamp01(norm(t, 15.50, 15.75)).toFixed(4);

      renderTap('s4-phone', t, 17.35, 28.6, 29.9);
      renderScreenDeck('s4-phone', 2, t, [17.6], 'Y');
      return;
    }

    // =========================================================
    // SCENE 5 · IDENTITY & NUBAN (20.5 - 26.0s) · #F8FAFC
    // 06-kyc-intro (20.5-22.8) -> 07-kyc-verified-nuban (22.8-26.0)
    // =========================================================
    if (t < 26.0) {
      showOnlyScene(5);

      const pPill = easeOut(norm(t, 20.56, 21.10));
      $('s5-pill').style.transform = \`translateY(\${lerp(28, 0, pPill).toFixed(1)}px)\`;
      $('s5-pill').style.opacity = clamp01(norm(t, 20.56, 20.76)).toFixed(4);

      revealWords('s5t', [0, 1, 3, 4], t, 20.62, 0.40, 0.055);

      const c1 = easeOut(norm(t, 20.80, 21.38));
      $('s5-c1').style.transform = \`translateY(\${lerp(42, 0, c1).toFixed(1)}px)\`;
      $('s5-c1').style.opacity = clamp01(norm(t, 20.80, 21.04)).toFixed(4);

      const c2 = easeOut(norm(t, 20.88, 21.46));
      $('s5-c2').style.transform = \`translateY(\${lerp(42, 0, c2).toFixed(1)}px)\`;
      $('s5-c2').style.opacity = clamp01(norm(t, 20.88, 21.12)).toFixed(4);

      const c3 = easeOut(norm(t, 20.96, 21.54));
      $('s5-c3').style.transform = \`translateY(\${lerp(42, 0, c3).toFixed(1)}px)\`;
      $('s5-c3').style.opacity = clamp01(norm(t, 20.96, 21.20)).toFixed(4);

      // VERIFIED badge pops in when 07-kyc-verified-nuban arrives at 22.8s
      const vPop = easeOvershoot(norm(t, 22.85, 23.35));
      $('s5-verified-badge').style.transform = \`scale(\${lerp(0.5, 1.0, vPop).toFixed(3)})\`;
      $('s5-verified-badge').style.opacity = clamp01(norm(t, 22.85, 23.05)).toFixed(4);

      const phP = easeOut(norm(t, 20.50, 21.25));
      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : lerp(-6, -2.5, norm(t, 20.5, 26.0));
      $('s5-phone-col').style.transform = \`perspective(1400px) rotateY(\${rotY.toFixed(2)}deg) translateY(\${(lerp(130, 0, phP) + floatY).toFixed(1)}px)\`;
      $('s5-phone-col').style.opacity = clamp01(norm(t, 20.50, 20.75)).toFixed(4);

      renderScreenDeck('s5-phone', 2, t, [22.8], 'X');
      return;
    }

    // =========================================================
    // SCENE 6 · SECURITY & PROFILE (26.0 - 31.5s) · #090A0F
    // 08-pin (26.0-27.8) -> 09-lock (27.8-29.6) -> 10-profile (29.6-31.5)
    // =========================================================
    if (t < 31.5) {
      showOnlyScene(6);

      const pPill = easeOut(norm(t, 26.06, 26.60));
      $('s6-pill').style.transform = \`translateY(\${lerp(28, 0, pPill).toFixed(1)}px)\`;
      $('s6-pill').style.opacity = clamp01(norm(t, 26.06, 26.26)).toFixed(4);

      revealWords('s6t', [0, 1, 2, 4, 5, 6], t, 26.12, 0.40, 0.05);

      const activeIdx = t < 27.8 ? 0 : t < 29.6 ? 1 : 2;
      for (let i = 0; i < 3; i++) {
        const el = $('s6-step-' + i);
        const num = $('s6-num-' + i);
        const sp = easeOut(norm(t, 26.28 + i * 0.06, 26.82 + i * 0.06));
        el.style.transform = \`translateY(\${lerp(36, 0, sp).toFixed(1)}px)\`;
        el.style.opacity = clamp01(norm(t, 26.28 + i * 0.06, 26.50 + i * 0.06)).toFixed(4);

        if (i === activeIdx) {
          el.style.background = '#16241F';
          el.style.borderColor = '#10B981';
          num.style.color = '#34D399';
        } else if (i < activeIdx) {
          el.style.background = '#13151E';
          el.style.borderColor = 'rgba(16,185,129,0.45)';
          num.style.color = '#10B981';
        } else {
          el.style.background = '#13151E';
          el.style.borderColor = 'rgba(255,255,255,0.10)';
          num.style.color = '#64748B';
        }
      }

      const phP = easeOut(norm(t, 26.0, 26.75));
      const floatY = Math.sin(t * 2.2) * 5;
      const rotY = IS_V ? 0 : lerp(-6, -2.5, norm(t, 26.0, 31.5));
      $('s6-phone-col').style.transform = \`perspective(1400px) rotateY(\${rotY.toFixed(2)}deg) translateY(\${(lerp(130, 0, phP) + floatY).toFixed(1)}px)\`;
      $('s6-phone-col').style.opacity = clamp01(norm(t, 26.0, 26.25)).toFixed(4);

      renderScreenDeck('s6-phone', 3, t, [27.8, 29.6], 'X');
      return;
    }

    // =========================================================
    // SCENE 7 · OUTRO & 1.5s STILL HOLD (31.5 - 36.0s) · #090A0F
    // =========================================================
    showOnlyScene(7);
    const t7 = Math.min(t, 34.5); // Final 1.5s (34.50s - 36.00s) held 100% still

    const rec = $('s7-recede-phone');
    if (t7 < 32.25) {
      rec.style.display = 'flex';
      const exP = easeIn(norm(t7, 31.5, 32.20));
      $('s7-phone-exit').style.transform = \`translateY(\${lerp(0, H * 0.72, exP).toFixed(1)}px) scale(\${lerp(1.0, 0.86, exP).toFixed(4)})\`;
      $('s7-phone-exit').style.opacity = (1 - exP).toFixed(4);
    } else {
      rec.style.display = 'none';
    }

    const s1 = easeOvershoot(norm(t7, 32.20, 32.92));
    const s2 = easeOvershoot(norm(t7, 32.265, 32.985));
    const s3 = easeOvershoot(norm(t7, 32.33, 33.05));

    animateFlowingArcs(
      's7',
      s1,
      s2,
      s3,
      clamp01(norm(t7, 32.20, 32.40)),
      clamp01(norm(t7, 32.265, 32.465)),
      clamp01(norm(t7, 32.33, 32.53)),
      0.6
    );

    const wmP = easeOut(norm(t7, 33.00, 33.58));
    $('s7-wordmark').style.transform = \`translateY(\${lerp(30, 0, wmP).toFixed(1)}px)\`;
    $('s7-wordmark').style.opacity = clamp01(norm(t7, 33.00, 33.24)).toFixed(4);

    revealWords('s7t', IS_V ? [0, 1, 3, 4] : [0, 1, 2, 3], t7, 33.16, 0.42, 0.06);

    const ctP = easeOut(norm(t7, 33.48, 34.04));
    $('s7-cta').style.transform = \`translateY(\${lerp(28, 0, ctP).toFixed(1)}px)\`;
    $('s7-cta').style.opacity = clamp01(norm(t7, 33.48, 33.72)).toFixed(4);

    const bgP = easeOut(norm(t7, 33.62, 34.25));
    $('s7-badges').style.transform = \`translateY(\${lerp(34, 0, bgP).toFixed(1)}px)\`;
    $('s7-badges').style.opacity = clamp01(norm(t7, 33.62, 33.90)).toFixed(4);
  };
</script>
</body>
</html>`;

async function main() {
  console.log(
    `[KUDI Onboarding 36s] ASPECT=${ASPECT} (${WIDTH}x${HEIGHT} @ ${FPS}fps, ${TOTAL_FRAMES} frames, scale=${SCALE_FACTOR}) -> ${OUT_DIR}`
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
    console.log(`[KUDI Onboarding 36s] Saved preview ${file} (t=${t.toFixed(2)}s)`);
  }

  if (PREVIEW_ONLY) {
    await browser.close();
    console.log(`[KUDI Onboarding 36s] ASPECT=${ASPECT} PREVIEW_ONLY=1 complete.`);
    return;
  }

  console.log(`[KUDI Onboarding 36s] Encoding ${TOTAL_FRAMES} frames -> ${OUTPUT_WEBM}...`);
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
        `[KUDI Onboarding 36s] ${ASPECT} Frame ${i + 1}/${TOTAL_FRAMES} (t=${t.toFixed(2)}s) — ${elapsed}s elapsed`
      );
    }
  }

  ffmpeg.stdin.end();
  await ffmpegExit;
  await browser.close();

  const stat = fs.statSync(OUTPUT_WEBM);
  console.log(
    `[KUDI Onboarding 36s] DONE! ${OUTPUT_WEBM} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`
  );
}

main().catch((err) => {
  console.error('[KUDI Onboarding 36s] ERROR:', err);
  process.exit(1);
});
