import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/ahmadou/.cache/ms-playwright-go/1.57.0/package');

const CHROMIUM_PATH =
  '/home/ahmadou/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell';
const FFMPEG_PATH = '/home/ahmadou/.cache/ms-playwright/ffmpeg-1011/ffmpeg-linux';

const OUT_DIR = '/home/ahmadou/metropolis/brand-studio/motion-video';
const SCREENSHOTS_DIR = '/home/ahmadou/metropolis/brand-studio/app-screenshots';
const OUTPUT_WEBM = path.join(OUT_DIR, 'kudi-explainer.webm');

const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 30;
const DURATION = 16.0;
const TOTAL_FRAMES = Math.round(DURATION * FPS); // 480

const PREVIEW_TIMES = [
  { file: 'preview-scene-1.png', t: 1.6 },
  { file: 'preview-scene-2.png', t: 4.5 },
  { file: 'preview-scene-3.png', t: 8.0 },
  { file: 'preview-scene-4.png', t: 11.5 },
  { file: 'preview-scene-5.png', t: 14.8 },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

function loadDataUri(filename) {
  const fullPath = path.join(SCREENSHOTS_DIR, filename);
  const buf = fs.readFileSync(fullPath);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

const IMAGES = {
  darkHome: loadDataUri('dark-home.png'),
  lightHome: loadDataUri('light-home.png'),
  darkBankPicker: loadDataUri('dark-bank-picker.png'),
  lightBankPicker: loadDataUri('light-bank-picker.png'),
  darkRates: loadDataUri('dark-rates.png'),
  lightRates: loadDataUri('light-rates.png'),
  emeraldDark: loadDataUri('theme-emerald-dark-home.png'),
  indigoLight: loadDataUri('theme-indigo-light-home.png'),
  roseDark: loadDataUri('theme-rose-dark-home.png'),
};

function phoneMarkup({ id, imgSrc, isLight = false, extraClass = '', secondImgSrc = null }) {
  const screenBg = isLight ? '#FFFFFF' : '#0B0E11';
  const statusInk = isLight ? '#090A0F' : '#F8FAFC';
  const homeBarBg = isLight ? 'rgba(9,10,15,0.22)' : 'rgba(255,255,255,0.28)';
  const bezelClass = isLight ? 'phone-bezel phone-bezel-light' : 'phone-bezel phone-bezel-dark';

  return `
    <div id="${id}" class="phone-wrap ${extraClass}">
      <div class="${bezelClass}">
        <div class="phone-btn-left-1"></div>
        <div class="phone-btn-left-2"></div>
        <div class="phone-btn-right"></div>
        <div class="phone-screen" style="background:${screenBg}">
          <div class="ios-status" style="color:${statusInk}">
            <span class="ios-time">9:41</span>
            <div class="dynamic-island"></div>
            <div class="ios-icons">
              <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor">
                <rect x="0" y="7" width="2.5" height="4" rx="0.8"/>
                <rect x="4" y="5" width="2.5" height="6" rx="0.8"/>
                <rect x="8" y="2.5" width="2.5" height="8.5" rx="0.8"/>
                <rect x="12" y="0" width="2.5" height="11" rx="0.8"/>
              </svg>
              <svg width="22" height="11" viewBox="0 0 22 11" fill="none">
                <rect x="0.7" y="0.7" width="18" height="9.6" rx="2.6" stroke="currentColor" stroke-width="1.2" opacity="0.65"/>
                <rect x="2.4" y="2.4" width="13.5" height="6.2" rx="1.2" fill="currentColor"/>
                <rect x="19.6" y="3.5" width="1.8" height="4" rx="0.8" fill="currentColor" opacity="0.6"/>
              </svg>
            </div>
          </div>
          <div class="screen-img-wrap">
            <img class="screen-img primary" src="${imgSrc}" alt="" />
            ${secondImgSrc ? `<img id="${id}-alt" class="screen-img secondary" src="${secondImgSrc}" alt="" />` : ''}
          </div>
          <div class="ios-home-bar" style="background:${homeBarBg}"></div>
        </div>
        <div class="phone-glare"></div>
      </div>
    </div>
  `;
}

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
    overflow: hidden;
    background: #090A0F;
    font-family: 'Ubuntu Sans', 'Liberation Sans', -apple-system, BlinkMacSystemFont, sans-serif;
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }

  #stage {
    position: relative;
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
    overflow: hidden;
    background: #090A0F;
  }

  /* Subtle Architectural Grids */
  .grid-dark {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(to right, rgba(255,255,255,0.036) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(255,255,255,0.036) 1px, transparent 1px);
    background-size: 80px 80px;
    pointer-events: none;
  }
  .grid-light {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(to right, rgba(15,23,42,0.048) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(15,23,42,0.048) 1px, transparent 1px);
    background-size: 80px 80px;
    pointer-events: none;
  }

  .scene {
    position: absolute;
    inset: 0;
    opacity: 0;
    pointer-events: none;
    will-change: transform, opacity;
  }

  /* Ambient Orbs */
  .orb {
    position: absolute;
    border-radius: 50%;
    filter: blur(110px);
    pointer-events: none;
  }

  /* Shared Typography */
  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 8px 16px;
    border-radius: 999px;
    font-family: 'Ubuntu Sans Mono', monospace;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  .eyebrow-dark {
    background: rgba(16, 185, 129, 0.1);
    border: 1px solid rgba(16, 185, 129, 0.28);
    color: #34D399;
  }
  .eyebrow-light {
    background: rgba(16, 185, 129, 0.1);
    border: 1px solid rgba(5, 150, 105, 0.24);
    color: #059669;
  }
  .live-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #10B981;
    box-shadow: 0 0 12px #10B981;
  }

  .line-mask {
    overflow: hidden;
    display: block;
  }
  .line-inner {
    display: block;
    will-change: transform, opacity;
  }

  /* Titanium iPhone 16 Pro Mockup */
  .phone-wrap {
    position: relative;
    perspective: 1600px;
    transform-style: preserve-3d;
  }
  .phone-bezel {
    position: relative;
    width: 378px;
    height: 816px;
    border-radius: 56px;
    padding: 13px;
    transform-style: preserve-3d;
  }
  .phone-bezel-dark {
    background: linear-gradient(145deg, #4b5162 0%, #1d2029 28%, #14171f 65%, #373c4a 100%);
    box-shadow:
      0 42px 90px rgba(0, 0, 0, 0.72),
      0 12px 30px rgba(0, 0, 0, 0.55),
      inset 0 1.5px 1px rgba(255, 255, 255, 0.28),
      inset 0 -1.5px 2px rgba(0, 0, 0, 0.6);
  }
  .phone-bezel-light {
    background: linear-gradient(145deg, #e2e8f0 0%, #94a3b8 30%, #64748b 70%, #cbd5e1 100%);
    box-shadow:
      0 36px 84px rgba(15, 23, 42, 0.22),
      0 10px 26px rgba(15, 23, 42, 0.12),
      inset 0 1.5px 1.5px rgba(255, 255, 255, 0.85),
      inset 0 -1.5px 2px rgba(15, 23, 42, 0.3);
  }
  .phone-btn-left-1 {
    position: absolute; left: -3px; top: 158px; width: 3px; height: 46px;
    border-radius: 2px 0 0 2px; background: rgba(148,163,184,0.55);
  }
  .phone-btn-left-2 {
    position: absolute; left: -3px; top: 220px; width: 3px; height: 46px;
    border-radius: 2px 0 0 2px; background: rgba(148,163,184,0.55);
  }
  .phone-btn-right {
    position: absolute; right: -3px; top: 190px; width: 3px; height: 74px;
    border-radius: 0 2px 2px 0; background: rgba(148,163,184,0.55);
  }
  .phone-screen {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 44px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: inset 0 0 0 1.5px rgba(0,0,0,0.45);
  }
  .ios-status {
    height: 36px;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
    position: relative;
    z-index: 4;
  }
  .ios-time {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .dynamic-island {
    position: absolute;
    left: 50%;
    top: 8px;
    transform: translateX(-50%);
    width: 92px;
    height: 22px;
    border-radius: 999px;
    background: #050608;
    box-shadow: inset 0 0 0 1px rgba(255,255,255,0.06);
  }
  .ios-icons {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .screen-img-wrap {
    position: relative;
    flex: 1;
    width: 100%;
    overflow: hidden;
  }
  .screen-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
  }
  .screen-img.secondary {
    clip-path: inset(0 0 0 100%);
  }
  .ios-home-bar {
    position: absolute;
    bottom: 7px;
    left: 50%;
    transform: translateX(-50%);
    width: 112px;
    height: 4px;
    border-radius: 999px;
    z-index: 5;
  }
  .phone-glare {
    position: absolute;
    inset: 13px;
    border-radius: 44px;
    background: linear-gradient(135deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.02) 32%, transparent 55%);
    pointer-events: none;
    z-index: 6;
  }

  /* ==================== SCENE 1 ==================== */
  #scene1 {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: #090A0F;
  }
  #s1-logo-box {
    position: relative;
    width: 176px;
    height: 176px;
    border-radius: 40px;
    box-shadow:
      0 28px 70px rgba(16, 185, 129, 0.22),
      0 0 0 1px rgba(255, 255, 255, 0.12);
    overflow: hidden;
    margin-bottom: 34px;
  }
  #s1-sheen {
    position: absolute;
    inset: -40%;
    background: linear-gradient(115deg, transparent 35%, rgba(255,255,255,0.28) 50%, transparent 65%);
    transform: translateX(-140%);
  }
  #s1-wordmark {
    font-size: 92px;
    font-weight: 800;
    color: #FFFFFF;
    letter-spacing: 0.16em;
    padding-left: 0.16em;
    line-height: 1;
  }
  #s1-divider {
    width: 240px;
    height: 2px;
    background: linear-gradient(90deg, transparent, #10B981, transparent);
    margin: 26px 0;
    transform-origin: center;
  }
  #s1-sub {
    font-size: 32px;
    font-weight: 500;
    color: #94A3B8;
    letter-spacing: -0.015em;
  }
  #s1-sub strong {
    color: #FFFFFF;
    font-weight: 600;
  }
  #s1-sub span.em {
    color: #34D399;
    font-weight: 600;
  }

  /* ==================== SCENE 2 ==================== */
  #scene2 {
    background: #090A0F;
  }
  #s2-left {
    position: absolute;
    left: 136px;
    top: 50%;
    transform: translateY(-50%);
    width: 820px;
  }
  #s2-title {
    margin-top: 28px;
    font-size: 76px;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: -0.035em;
    color: #FFFFFF;
  }
  .text-emerald-grad {
    background: linear-gradient(135deg, #34D399 0%, #10B981 55%, #059669 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  #s2-copy {
    margin-top: 26px;
    font-size: 24px;
    line-height: 1.5;
    color: #94A3B8;
    max-width: 650px;
    font-weight: 400;
  }
  #s2-pills {
    margin-top: 40px;
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
  }
  .stat-pill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 15px 24px;
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.045);
    border: 1px solid rgba(255, 255, 255, 0.11);
    backdrop-filter: blur(12px);
    color: #F8FAFC;
    font-size: 19px;
    font-weight: 600;
    letter-spacing: -0.01em;
    box-shadow: 0 12px 30px rgba(0,0,0,0.3);
  }
  .pill-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }

  #s2-right {
    position: absolute;
    right: 210px;
    top: 50%;
    transform: translateY(-50%);
  }
  #s2-float-card {
    position: absolute;
    left: -220px;
    bottom: 130px;
    padding: 18px 24px;
    border-radius: 20px;
    background: rgba(15, 19, 28, 0.88);
    border: 1px solid rgba(16, 185, 129, 0.36);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65), 0 0 32px rgba(16, 185, 129, 0.14);
    backdrop-filter: blur(16px);
    z-index: 12;
  }
  .float-label {
    font-family: 'Ubuntu Sans Mono', monospace;
    font-size: 12px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #34D399;
    margin-bottom: 6px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .float-val {
    font-family: 'Ubuntu Sans Mono', monospace;
    font-size: 26px;
    font-weight: 700;
    color: #FFFFFF;
    letter-spacing: -0.02em;
  }
  .float-sub {
    font-family: 'Ubuntu Sans Mono', monospace;
    font-size: 13px;
    color: #94A3B8;
    margin-top: 4px;
  }

  /* ==================== SCENE 3 (LIGHT ALABASTER) ==================== */
  #scene3 {
    background: #F8FAFC;
    clip-path: circle(0% at 50% 50%);
  }
  #s3-left {
    position: absolute;
    left: 220px;
    top: 50%;
    transform: translateY(-50%);
  }
  #s3-badge {
    position: absolute;
    right: -195px;
    top: 96px;
    padding: 15px 22px;
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.94);
    border: 1px solid rgba(15, 23, 42, 0.09);
    box-shadow: 0 22px 48px rgba(15, 23, 42, 0.14);
    display: flex;
    align-items: center;
    gap: 12px;
    z-index: 12;
    white-space: nowrap;
  }
  #s3-badge-text {
    font-size: 17px;
    font-weight: 700;
    color: #090A0F;
    letter-spacing: -0.01em;
  }
  #s3-badge-sub {
    font-family: 'Ubuntu Sans Mono', monospace;
    font-size: 12px;
    font-weight: 600;
    color: #059669;
    letter-spacing: 0.06em;
  }
  #s3-right {
    position: absolute;
    left: 880px;
    top: 50%;
    transform: translateY(-50%);
    width: 890px;
  }
  #s3-title {
    margin-top: 26px;
    font-size: 76px;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: -0.035em;
    color: #090A0F;
  }
  #s3-copy {
    margin-top: 24px;
    font-size: 24px;
    line-height: 1.5;
    color: #475569;
    max-width: 680px;
  }
  #s3-banks {
    margin-top: 38px;
    display: flex;
    gap: 12px;
    flex-wrap: nowrap;
    max-width: 860px;
  }
  .bank-pill {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 12px 18px;
    border-radius: 14px;
    background: #FFFFFF;
    border: 1px solid rgba(15, 23, 42, 0.09);
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
    font-size: 17px;
    font-weight: 700;
    color: #0F172A;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }
  .bank-swatch {
    width: 12px;
    height: 12px;
    border-radius: 4px;
  }

  /* ==================== SCENE 4 (MULTI-THEME FAN) ==================== */
  #scene4 {
    background: #090A0F;
  }
  #s4-header {
    position: absolute;
    top: 66px;
    left: 0;
    right: 0;
    text-align: center;
    z-index: 20;
  }
  #s4-title {
    margin-top: 18px;
    font-size: 62px;
    font-weight: 800;
    letter-spacing: -0.035em;
    color: #FFFFFF;
    line-height: 1.08;
  }
  #s4-fan {
    position: absolute;
    top: 248px;
    left: 0;
    right: 0;
    height: 820px;
    display: flex;
    align-items: flex-start;
    justify-content: center;
  }
  .fan-slot {
    position: absolute;
    top: 18px;
    left: 50%;
    display: flex;
    flex-direction: column;
    align-items: center;
    transform-origin: center center;
  }
  .fan-slot .phone-bezel {
    width: 312px;
    height: 672px;
    border-radius: 46px;
    padding: 10px;
  }
  .fan-slot .phone-screen {
    border-radius: 37px;
  }
  .fan-slot .phone-glare {
    inset: 10px;
    border-radius: 37px;
  }
  .fan-slot .ios-status {
    height: 30px;
    padding: 0 18px;
  }
  .fan-slot .dynamic-island {
    width: 76px;
    height: 18px;
    top: 6px;
  }
  .fan-label {
    margin-top: 18px;
    padding: 8px 16px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(10px);
    color: #E2E8F0;
    font-family: 'Ubuntu Sans Mono', monospace;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.06em;
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  /* ==================== SCENE 5 (OUTRO) ==================== */
  #scene5 {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: #090A0F;
  }
  #s5-lockup {
    display: flex;
    align-items: center;
    gap: 32px;
    margin-bottom: 34px;
  }
  #s5-logo {
    width: 124px;
    height: 124px;
    border-radius: 30px;
    overflow: hidden;
    box-shadow: 0 22px 60px rgba(16, 185, 129, 0.24), 0 0 0 1px rgba(255,255,255,0.12);
  }
  #s5-wordmark {
    font-size: 96px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: #FFFFFF;
    line-height: 1;
  }
  #s5-tagline {
    font-size: 40px;
    font-weight: 600;
    color: #E2E8F0;
    letter-spacing: -0.02em;
    margin-bottom: 42px;
  }
  #s5-tagline span {
    color: #34D399;
  }
  #s5-cta {
    display: inline-flex;
    align-items: center;
    gap: 16px;
    padding: 18px 34px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.12);
    border: 1px solid rgba(52, 211, 153, 0.42);
    box-shadow: 0 16px 46px rgba(16, 185, 129, 0.18);
    color: #FFFFFF;
    font-size: 21px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  #s5-footer-note {
    position: absolute;
    bottom: 56px;
    font-family: 'Ubuntu Sans Mono', monospace;
    font-size: 14px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: rgba(148, 163, 184, 0.65);
  }
</style>
</head>
<body>
<div id="stage">

  <!-- ==================== SCENE 1: BRAND REVEAL ==================== -->
  <section id="scene1" class="scene">
    <div id="s1-grid" class="grid-dark"></div>
    <div id="s1-orb" class="orb" style="width:680px;height:680px;left:50%;top:50%;transform:translate(-50%,-50%);background:radial-gradient(circle, rgba(16,185,129,0.28) 0%, rgba(16,185,129,0) 70%);"></div>
    <div id="s1-content" style="position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;">
      <div id="s1-logo-box">
        <svg viewBox="0 0 512 512" width="176" height="176" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect width="512" height="512" rx="112" fill="#090A0F"/>
          <path id="s1-k-white" d="M138 128H196V242L302 128H378L206 312V384H138V128Z" fill="#FFFFFF"/>
          <path id="s1-k-emerald" d="M242 308L278 270L382 384H306L242 308Z" fill="#10B981"/>
        </svg>
        <div id="s1-sheen"></div>
      </div>
      <div class="line-mask"><div id="s1-wordmark" class="line-inner">KUDI</div></div>
      <div id="s1-divider"></div>
      <div class="line-mask">
        <div id="s1-sub" class="line-inner"><strong>Hold Dollars.</strong> <span class="em">Spend Naira Instantly.</span></div>
      </div>
    </div>
  </section>

  <!-- ==================== SCENE 2: UNIFIED FLOAT BALANCE ==================== -->
  <section id="scene2" class="scene">
    <div class="grid-dark"></div>
    <div id="s2-orb" class="orb" style="width:760px;height:760px;right:60px;top:140px;background:radial-gradient(circle, rgba(16,185,129,0.24) 0%, rgba(16,185,129,0) 70%);"></div>

    <div id="s2-left">
      <div id="s2-eyebrow" class="eyebrow eyebrow-dark">
        <span class="live-dot"></span>
        Unified Multi-Chain Float
      </div>
      <h1 id="s2-title">
        <span class="line-mask"><span id="s2-l1" class="line-inner">Your Global</span></span>
        <span class="line-mask"><span id="s2-l2" class="line-inner">Balance, Ready</span></span>
        <span class="line-mask"><span id="s2-l3" class="line-inner text-emerald-grad">in Naira.</span></span>
      </h1>
      <p id="s2-copy">Hold stablecoins across chains with live NGN valuation — always liquid, always ready for instant local payouts.</p>
      <div id="s2-pills">
        <div id="s2-p1" class="stat-pill"><span class="pill-dot" style="background:#14F195;box-shadow:0 0 10px #14F195;"></span>Solana USDC</div>
        <div id="s2-p2" class="stat-pill"><span class="pill-dot" style="background:#818CF8;box-shadow:0 0 10px #818CF8;"></span>Monad AUSD</div>
        <div id="s2-p3" class="stat-pill"><span class="pill-dot" style="background:#10B981;box-shadow:0 0 10px #10B981;"></span>Live NGN Float</div>
      </div>
    </div>

    <div id="s2-right">
      ${phoneMarkup({ id: 's2-phone', imgSrc: IMAGES.darkHome, isLight: false })}
      <div id="s2-float-card">
        <div class="float-label"><span class="live-dot"></span>Real-Time Float</div>
        <div class="float-val">&#8358;1,966,812.75</div>
        <div class="float-sub">1 USDC = &#8358;1,585.50 NGN</div>
      </div>
    </div>
  </section>

  <!-- ==================== SCENE 3: INSTANT BANK PAYOUTS (LIGHT WIPE) ==================== -->
  <section id="scene3" class="scene">
    <div class="grid-light"></div>
    <div class="orb" style="width:760px;height:760px;left:120px;top:120px;background:radial-gradient(circle, rgba(16,185,129,0.16) 0%, rgba(16,185,129,0) 70%);"></div>

    <div id="s3-left">
      ${phoneMarkup({
        id: 's3-phone',
        imgSrc: IMAGES.lightBankPicker,
        secondImgSrc: IMAGES.darkBankPicker,
        isLight: true,
      })}
      <div id="s3-badge">
        <span class="live-dot" style="width:10px;height:10px;"></span>
        <div>
          <div id="s3-badge-text">41+ Nigerian Banks</div>
          <div id="s3-badge-sub">INSTANT NIP SETTLEMENT</div>
        </div>
      </div>
    </div>

    <div id="s3-right">
      <div id="s3-eyebrow" class="eyebrow eyebrow-light">
        <span class="live-dot"></span>
        Direct Nigerian Bank Rails
      </div>
      <h1 id="s3-title">
        <span class="line-mask"><span id="s3-l1" class="line-inner">Pay Any Nigerian</span></span>
        <span class="line-mask"><span id="s3-l2" class="line-inner">Bank <span style="color:#059669;">in Seconds.</span></span></span>
      </h1>
      <p id="s3-copy">Pick a bank, confirm the recipient name automatically, and settle Naira straight to commercial banks and MFBs.</p>
      <div id="s3-banks">
        <div id="s3-b1" class="bank-pill"><span class="bank-swatch" style="background:#EA580C;"></span>GTBank</div>
        <div id="s3-b2" class="bank-pill"><span class="bank-swatch" style="background:#10B981;"></span>OPay</div>
        <div id="s3-b3" class="bank-pill"><span class="bank-swatch" style="background:#7C3AED;"></span>PalmPay</div>
        <div id="s3-b4" class="bank-pill"><span class="bank-swatch" style="background:#2563EB;"></span>Moniepoint</div>
        <div id="s3-b5" class="bank-pill"><span class="bank-swatch" style="background:#DC2626;"></span>Zenith</div>
      </div>
    </div>
  </section>

  <!-- ==================== SCENE 4: MULTI-THEME & LIVE FX ==================== -->
  <section id="scene4" class="scene">
    <div class="grid-dark"></div>
    <div class="orb" style="width:640px;height:640px;left:120px;bottom:-80px;background:radial-gradient(circle, rgba(16,185,129,0.22) 0%, rgba(16,185,129,0) 70%);"></div>
    <div class="orb" style="width:640px;height:640px;right:120px;bottom:-80px;background:radial-gradient(circle, rgba(99,102,241,0.20) 0%, rgba(99,102,241,0) 70%);"></div>
    <div class="orb" style="width:520px;height:520px;left:50%;top:320px;transform:translateX(-50%);background:radial-gradient(circle, rgba(244,63,94,0.14) 0%, rgba(244,63,94,0) 70%);"></div>

    <div id="s4-header">
      <div id="s4-eyebrow" class="eyebrow eyebrow-dark">
        <span class="live-dot"></span>
        Multi-Theme Personalization &amp; Live FX
      </div>
      <h1 id="s4-title">
        Live FX Rates. <span class="text-emerald-grad">Your Theme.</span> Zero Friction.
      </h1>
    </div>

    <div id="s4-fan">
      <div id="s4-slot-0" class="fan-slot" style="z-index:1;">
        ${phoneMarkup({ id: 's4-p0', imgSrc: IMAGES.darkRates, isLight: false })}
        <div class="fan-label"><span class="pill-dot" style="background:#38BDF8;"></span>Live FX Engine</div>
      </div>
      <div id="s4-slot-1" class="fan-slot" style="z-index:2;">
        ${phoneMarkup({ id: 's4-p1', imgSrc: IMAGES.lightHome, isLight: true })}
        <div class="fan-label"><span class="pill-dot" style="background:#F8FAFC;"></span>Alabaster Light</div>
      </div>
      <div id="s4-slot-2" class="fan-slot" style="z-index:5;">
        ${phoneMarkup({ id: 's4-p2', imgSrc: IMAGES.emeraldDark, isLight: false })}
        <div class="fan-label" style="border-color:rgba(16,185,129,0.45);color:#34D399;"><span class="pill-dot" style="background:#10B981;"></span>Emerald Dark</div>
      </div>
      <div id="s4-slot-3" class="fan-slot" style="z-index:3;">
        ${phoneMarkup({ id: 's4-p3', imgSrc: IMAGES.indigoLight, isLight: true })}
        <div class="fan-label"><span class="pill-dot" style="background:#6366F1;"></span>Indigo Light</div>
      </div>
      <div id="s4-slot-4" class="fan-slot" style="z-index:1;">
        ${phoneMarkup({ id: 's4-p4', imgSrc: IMAGES.roseDark, isLight: false })}
        <div class="fan-label"><span class="pill-dot" style="background:#F43F5E;"></span>Rose Dark</div>
      </div>
    </div>
  </section>

  <!-- ==================== SCENE 5: OUTRO & CTA ==================== -->
  <section id="scene5" class="scene">
    <div class="grid-dark"></div>
    <div id="s5-orb" class="orb" style="width:820px;height:820px;left:50%;top:50%;transform:translate(-50%,-50%);background:radial-gradient(circle, rgba(16,185,129,0.24) 0%, rgba(16,185,129,0) 70%);"></div>

    <div id="s5-lockup">
      <div id="s5-logo">
        <svg viewBox="0 0 512 512" width="124" height="124" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect width="512" height="512" rx="112" fill="#090A0F"/>
          <path d="M138 128H196V242L302 128H378L206 312V384H138V128Z" fill="#FFFFFF"/>
          <path d="M242 308L278 270L382 384H306L242 308Z" fill="#10B981"/>
        </svg>
      </div>
      <div id="s5-wordmark">KUDI</div>
    </div>

    <div id="s5-tagline">Borderless Money, <span>Built for Nigeria.</span></div>

    <div id="s5-cta">
      <svg width="20" height="24" viewBox="0 0 20 24" fill="currentColor" opacity="0.92">
        <path d="M16.52 12.69c-.03-2.97 2.42-4.4 2.53-4.47-1.38-2.02-3.53-2.29-4.29-2.32-1.82-.19-3.56 1.07-4.49 1.07-.93 0-2.36-1.05-3.88-1.02-1.99.03-3.83 1.16-4.86 2.95-2.08 3.61-.53 8.95 1.49 11.88.99 1.43 2.17 3.04 3.72 2.98 1.49-.06 2.06-.96 3.86-.96 1.8 0 2.31.96 3.88.93 1.6-.03 2.61-1.46 3.59-2.89 1.14-1.66 1.6-3.27 1.63-3.35-.04-.02-3.15-1.21-3.18-4.8zM13.56 4.02c.82-.99 1.38-2.37 1.23-3.75-1.19.05-2.63.79-3.48 1.78-.76.88-1.43 2.29-1.25 3.64 1.32.1 2.68-.67 3.5-1.67z"/>
      </svg>
      <span>Available on iOS &amp; Android</span>
      <svg width="22" height="20" viewBox="0 0 24 22" fill="currentColor" opacity="0.92">
        <path d="M17.523 6.26l1.77-3.066a.5.5 0 00-.866-.5l-1.808 3.13A10.95 10.95 0 0012 4.88c-1.65 0-3.21.34-4.619.944L5.573 2.694a.5.5 0 10-.866.5l1.77 3.066C3.527 7.89 1.5 10.96 1.5 14.5h21c0-3.54-2.027-6.61-4.977-8.24zM7.5 11.5a1 1 0 110-2 1 1 0 010 2zm9 0a1 1 0 110-2 1 1 0 010 2z"/>
      </svg>
    </div>

    <div id="s5-footer-note">SOLANA USDC &bull; MONAD AUSD &bull; INSTANT NGN NIP RAILS</div>
  </section>

</div>

<script>
  const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
  const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
  const lerp = (a, b, p) => a + (b - a) * p;
  const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
  const easeOutQuint = (x) => 1 - Math.pow(1 - x, 5);
  const easeOutExpo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
  const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const easeInOutQuart = (x) => (x < 0.5 ? 8 * Math.pow(x, 4) : 1 - Math.pow(-2 * x + 2, 4) / 2);

  // Analytical underdamped spring (t in seconds since start)
  function spring(dt, wn = 11.5, zeta = 0.72) {
    if (dt <= 0) return 0;
    const wd = wn * Math.sqrt(Math.max(0.001, 1 - zeta * zeta));
    const decay = Math.exp(-zeta * wn * dt);
    const val = 1 - decay * (Math.cos(wd * dt) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * dt));
    return dt > 1.6 ? 1 : val;
  }

  const $ = (id) => document.getElementById(id);

  window.renderFrame = function (t) {
    // ==================== SCENE 1 (0.0s - 2.8s) ====================
    const s1 = $('scene1');
    const s1In = easeOutCubic(seg(t, 0.0, 0.45));
    const s1Out = easeInOutCubic(seg(t, 2.45, 2.85));
    const s1Op = t < 2.9 ? s1In * (1 - s1Out) : 0;
    s1.style.opacity = s1Op.toFixed(4);

    if (s1Op > 0.001) {
      $('s1-grid').style.opacity = (0.85 * easeOutCubic(seg(t, 0.0, 0.75))).toFixed(4);
      const orbScale = 0.7 + 0.35 * easeOutCubic(seg(t, 0.0, 1.4)) + 0.04 * Math.sin(t * 2.4);
      $('s1-orb').style.transform = \`translate(-50%, -50%) scale(\${orbScale.toFixed(4)})\`;

      const logoSpr = spring(t - 0.18, 12, 0.68);
      const logoY = lerp(38, 0, logoSpr);
      const logoS = lerp(0.68, 1.0, logoSpr);
      $('s1-logo-box').style.transform = \`translateY(\${logoY.toFixed(2)}px) scale(\${logoS.toFixed(4)})\`;
      $('s1-logo-box').style.opacity = clamp(seg(t, 0.15, 0.45)).toFixed(4);

      // Emerald diagonal wipe on K bridge
      const emWipe = easeOutExpo(seg(t, 0.42, 1.05));
      $('s1-k-emerald').style.clipPath = \`inset(0 \${((1 - emWipe) * 100).toFixed(2)}% 0 0)\`;
      $('s1-k-emerald').style.opacity = clamp(seg(t, 0.38, 0.58)).toFixed(4);

      // Sheen sweep
      const sheenP = easeInOutCubic(seg(t, 0.65, 1.35));
      $('s1-sheen').style.transform = \`translateX(\${lerp(-140, 170, sheenP).toFixed(2)}%)\`;

      // Wordmark
      const wmP = easeOutQuint(seg(t, 0.62, 1.35));
      $('s1-wordmark').style.transform = \`translateY(\${lerp(96, 0, wmP).toFixed(2)}px)\`;
      $('s1-wordmark').style.letterSpacing = \`\${lerp(0.32, 0.16, wmP).toFixed(4)}em\`;
      $('s1-wordmark').style.opacity = clamp(seg(t, 0.62, 0.95)).toFixed(4);

      // Divider
      const divP = easeOutExpo(seg(t, 0.88, 1.45));
      $('s1-divider').style.transform = \`scaleX(\${divP.toFixed(4)})\`;
      $('s1-divider').style.opacity = divP.toFixed(4);

      // Subtitle
      const subP = easeOutQuint(seg(t, 0.98, 1.55));
      $('s1-sub').style.transform = \`translateY(\${lerp(44, 0, subP).toFixed(2)}px)\`;
      $('s1-sub').style.opacity = subP.toFixed(4);

      // Smooth exit lift
      const exitScale = lerp(1.0, 0.94, s1Out);
      const exitY = lerp(0, -34, s1Out);
      $('s1-content').style.transform = \`translateY(\${exitY.toFixed(2)}px) scale(\${exitScale.toFixed(4)})\`;
    }

    // ==================== SCENE 2 (2.8s - 6.2s) ====================
    const s2 = $('scene2');
    const s2In = easeOutCubic(seg(t, 2.65, 3.05));
    const s2Out = easeInOutCubic(seg(t, 6.25, 6.75));
    const s2Op = t >= 2.6 && t <= 6.8 ? s2In * (1 - s2Out) : 0;
    s2.style.opacity = s2Op.toFixed(4);

    if (s2Op > 0.001) {
      const ebP = easeOutQuint(seg(t, 2.75, 3.25));
      $('s2-eyebrow').style.opacity = ebP.toFixed(4);
      $('s2-eyebrow').style.transform = \`translateY(\${lerp(20, 0, ebP).toFixed(2)}px)\`;

      ['s2-l1', 's2-l2', 's2-l3'].forEach((id, i) => {
        const p = easeOutQuint(seg(t, 2.88 + i * 0.11, 3.55 + i * 0.11));
        $(id).style.transform = \`translateY(\${lerp(92, 0, p).toFixed(2)}px)\`;
        $(id).style.opacity = p.toFixed(4);
      });

      const copyP = easeOutQuint(seg(t, 3.3, 3.9));
      $('s2-copy').style.opacity = copyP.toFixed(4);
      $('s2-copy').style.transform = \`translateY(\${lerp(26, 0, copyP).toFixed(2)}px)\`;

      ['s2-p1', 's2-p2', 's2-p3'].forEach((id, i) => {
        const p = spring(t - (3.48 + i * 0.12), 11, 0.74);
        $(id).style.opacity = clamp(seg(t, 3.45 + i * 0.12, 3.72 + i * 0.12)).toFixed(4);
        $(id).style.transform = \`translateY(\${lerp(28, 0, p).toFixed(2)}px) scale(\${lerp(0.92, 1, p).toFixed(4)})\`;
      });

      // Phone glide & 3D parallax tilt
      const phSpr = spring(t - 2.82, 9.5, 0.76);
      const drift = clamp((t - 2.8) / 3.4);
      const phY = lerp(130, 0, phSpr) + Math.sin(drift * Math.PI) * -8;
      const rotY = lerp(-15, -5, easeOutCubic(drift));
      const rotX = lerp(6, 1.5, easeOutCubic(drift));
      $('s2-phone').querySelector('.phone-bezel').style.transform =
        \`translateY(\${phY.toFixed(2)}px) rotateY(\${rotY.toFixed(2)}deg) rotateX(\${rotX.toFixed(2)}deg)\`;
      $('s2-phone').style.opacity = clamp(seg(t, 2.75, 3.15)).toFixed(4);

      // Floating KPI chip
      const fcSpr = spring(t - 3.65, 10.5, 0.72);
      const fcY = lerp(34, 0, fcSpr) + Math.sin(drift * Math.PI * 1.5) * -5;
      $('s2-float-card').style.opacity = clamp(seg(t, 3.62, 3.95)).toFixed(4);
      $('s2-float-card').style.transform = \`translateY(\${fcY.toFixed(2)}px) scale(\${lerp(0.9, 1, fcSpr).toFixed(4)})\`;
    }

    // ==================== SCENE 3 (6.2s - 9.8s, ALABASTER LIGHT WIPE) ====================
    const s3 = $('scene3');
    const s3Wipe = easeInOutQuart(seg(t, 6.15, 6.85));
    const s3Out = easeInOutCubic(seg(t, 9.65, 10.1));
    const s3Active = t >= 6.15 && t <= 10.15;
    if (s3Active) {
      s3.style.opacity = (1 - s3Out).toFixed(4);
      const rad = lerp(0, 125, s3Wipe);
      s3.style.clipPath = \`circle(\${rad.toFixed(2)}% at 72% 50%)\`;

      // Phone enter + 3D parallax
      const pSpr = spring(t - 6.38, 9.5, 0.76);
      const drift3 = clamp((t - 6.4) / 3.4);
      const py = lerp(120, 0, pSpr) + Math.sin(drift3 * Math.PI) * -6;
      const ry = lerp(14, 5, easeOutCubic(drift3));
      const rx = lerp(5, 1.5, easeOutCubic(drift3));
      $('s3-phone').querySelector('.phone-bezel').style.transform =
        \`translateY(\${py.toFixed(2)}px) rotateY(\${ry.toFixed(2)}deg) rotateX(\${rx.toFixed(2)}deg)\`;
      $('s3-phone').style.opacity = clamp(seg(t, 6.32, 6.72)).toFixed(4);

      // Subtle light -> dark bank picker wipe inside phone at 8.4s - 9.15s
      const altP = easeInOutCubic(seg(t, 8.45, 9.15));
      const altImg = $('s3-phone-alt');
      if (altImg) {
        altImg.style.clipPath = \`inset(0 0 0 \${((1 - altP) * 100).toFixed(2)}%)\`;
      }

      // Floating badge
      const bSpr = spring(t - 6.95, 11, 0.72);
      $('s3-badge').style.opacity = clamp(seg(t, 6.9, 7.22)).toFixed(4);
      $('s3-badge').style.transform = \`translateY(\${lerp(28, 0, bSpr).toFixed(2)}px) scale(\${lerp(0.9, 1, bSpr).toFixed(4)})\`;

      // Right copy
      const eb3 = easeOutQuint(seg(t, 6.5, 7.0));
      $('s3-eyebrow').style.opacity = eb3.toFixed(4);
      $('s3-eyebrow').style.transform = \`translateY(\${lerp(18, 0, eb3).toFixed(2)}px)\`;

      ['s3-l1', 's3-l2'].forEach((id, i) => {
        const p = easeOutQuint(seg(t, 6.6 + i * 0.12, 7.28 + i * 0.12));
        $(id).style.transform = \`translateY(\${lerp(92, 0, p).toFixed(2)}px)\`;
        $(id).style.opacity = p.toFixed(4);
      });

      const c3 = easeOutQuint(seg(t, 6.95, 7.55));
      $('s3-copy').style.opacity = c3.toFixed(4);
      $('s3-copy').style.transform = \`translateY(\${lerp(24, 0, c3).toFixed(2)}px)\`;

      ['s3-b1', 's3-b2', 's3-b3', 's3-b4', 's3-b5'].forEach((id, i) => {
        const p = spring(t - (7.12 + i * 0.09), 11.5, 0.72);
        $(id).style.opacity = clamp(seg(t, 7.08 + i * 0.09, 7.35 + i * 0.09)).toFixed(4);
        $(id).style.transform = \`translateY(\${lerp(26, 0, p).toFixed(2)}px) scale(\${lerp(0.9, 1, p).toFixed(4)})\`;
      });
    } else {
      s3.style.opacity = '0';
    }

    // ==================== SCENE 4 (9.8s - 13.2s, MULTI-THEME FAN) ====================
    const s4 = $('scene4');
    const s4In = easeInOutCubic(seg(t, 9.7, 10.15));
    const s4Out = easeInOutCubic(seg(t, 13.0, 13.45));
    const s4Op = t >= 9.65 && t <= 13.5 ? s4In * (1 - s4Out) : 0;
    s4.style.opacity = s4Op.toFixed(4);

    if (s4Op > 0.001) {
      const hP = easeOutQuint(seg(t, 9.85, 10.55));
      $('s4-header').style.opacity = hP.toFixed(4);
      $('s4-header').style.transform = \`translateY(\${lerp(32, 0, hP).toFixed(2)}px)\`;

      const drift4 = clamp((t - 9.8) / 3.4);
      const fanConfigs = [
        { x: -670, y: 54, rot: -7.5, scale: 0.88, delay: 0.24 },
        { x: -345, y: 20, rot: -3.5, scale: 0.94, delay: 0.12 },
        { x: 0,    y: -14, rot: 0,    scale: 1.03, delay: 0.00 },
        { x: 345,  y: 20, rot: 3.5,  scale: 0.94, delay: 0.12 },
        { x: 670,  y: 54, rot: 7.5,  scale: 0.88, delay: 0.24 },
      ];

      fanConfigs.forEach((cfg, idx) => {
        const slot = $('s4-slot-' + idx);
        const spr = spring(t - (9.95 + cfg.delay), 9.5, 0.74);
        const op = clamp(seg(t, 9.92 + cfg.delay, 10.28 + cfg.delay));
        const glideX = lerp(-26, 26, easeInOutCubic(drift4));
        const spread = lerp(0.55, 1.0, easeOutCubic(seg(t, 9.95, 10.95)));
        const x = cfg.x * spread + glideX;
        const y = lerp(220, cfg.y, spr) + Math.sin((drift4 * Math.PI) + idx * 0.6) * -6;
        const exitY = lerp(0, 80, s4Out);
        slot.style.opacity = op.toFixed(4);
        slot.style.transform =
          \`translateX(calc(-50% + \${x.toFixed(2)}px)) translateY(\${(y + exitY).toFixed(2)}px) rotate(\${cfg.rot}deg) scale(\${cfg.scale})\`;
      });
    }

    // ==================== SCENE 5 (13.2s - 16.0s, OUTRO & CTA) ====================
    const s5 = $('scene5');
    const s5In = easeInOutCubic(seg(t, 13.15, 13.6));
    const s5Op = t >= 13.1 ? s5In : 0;
    s5.style.opacity = s5Op.toFixed(4);

    if (s5Op > 0.001) {
      const lSpr = spring(t - 13.35, 10.5, 0.74);
      $('s5-lockup').style.opacity = clamp(seg(t, 13.32, 13.68)).toFixed(4);
      $('s5-lockup').style.transform = \`translateY(\${lerp(42, 0, lSpr).toFixed(2)}px) scale(\${lerp(0.88, 1.0, lSpr).toFixed(4)})\`;

      const tagP = easeOutQuint(seg(t, 13.75, 14.35));
      $('s5-tagline').style.opacity = tagP.toFixed(4);
      $('s5-tagline').style.transform = \`translateY(\${lerp(30, 0, tagP).toFixed(2)}px)\`;

      const ctaSpr = spring(t - 14.08, 11, 0.72);
      $('s5-cta').style.opacity = clamp(seg(t, 14.05, 14.42)).toFixed(4);
      $('s5-cta').style.transform = \`translateY(\${lerp(28, 0, ctaSpr).toFixed(2)}px) scale(\${lerp(0.92, 1.0, ctaSpr).toFixed(4)})\`;

      const fnP = easeOutCubic(seg(t, 14.35, 14.85));
      $('s5-footer-note').style.opacity = fnP.toFixed(4);

      const orbS = 0.92 + 0.08 * Math.sin((t - 13.2) * 2.2);
      $('s5-orb').style.transform = \`translate(-50%, -50%) scale(\${orbS.toFixed(4)})\`;
    }
  };
</script>
</body>
</html>`;

async function main() {
  console.log(`[Kudi Motion] Launching Chromium Headless Shell (${WIDTH}x${HEIGHT} @ ${FPS}fps, ${TOTAL_FRAMES} frames)...`);
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu-sandbox'],
  });

  const page = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  });

  await page.setContent(HTML, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);

  // 1. Save 5 high-res PNG keyframe previews
  for (const { file, t } of PREVIEW_TIMES) {
    await page.evaluate((ts) => window.renderFrame(ts), t);
    const outPath = path.join(OUT_DIR, file);
    await page.screenshot({ path: outPath, type: 'png' });
    console.log(`[Kudi Motion] Saved preview ${file} (t=${t.toFixed(1)}s)`);
  }

  // 2. Stream all 480 frames directly to ffmpeg-linux (VP8 WebM, high-bitrate)
  console.log(`[Kudi Motion] Rendering & encoding ${TOTAL_FRAMES} frames -> ${OUTPUT_WEBM}...`);
  const ffmpeg = spawn(
    FFMPEG_PATH,
    [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-r', String(FPS),
      '-i', 'pipe:0',
      '-c:v', 'libvpx',
      '-b:v', '10M',
      '-crf', '8',
      '-quality', 'good',
      '-cpu-used', '2',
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

    if ((i + 1) % 60 === 0 || i === TOTAL_FRAMES - 1) {
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`[Kudi Motion] Frame ${i + 1}/${TOTAL_FRAMES} (t=${t.toFixed(2)}s) — ${elapsed}s elapsed`);
    }
  }

  ffmpeg.stdin.end();
  await ffmpegExit;
  await browser.close();

  const stat = fs.statSync(OUTPUT_WEBM);
  console.log(`[Kudi Motion] DONE! ${OUTPUT_WEBM} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error('[Kudi Motion] ERROR:', err);
  process.exit(1);
});
