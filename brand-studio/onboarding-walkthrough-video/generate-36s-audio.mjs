#!/usr/bin/env node
/**
 * KUDI Account Creation Onboarding Walkthrough (36.00s) — Studio Audio Stem (v2)
 * Brand-new modern Lagos-fintech / Afro-minimal composition & DSP engine:
 *   - Key: F Major / D Minor (Fmaj9 -> Dm9 -> Bbmaj9 -> C13)
 *   - Tempo: 112 BPM with humanized Afrobeats/Amapiano micro-swing & velocity
 *   - Multi-instrument: Fender Rhodes EP (FM tine + stereo tremolo), Woody Marimba/Kalimba,
 *     Deep Log-Drum / Sub-Bass Bounce, Brushed Shaker, Muted Woody Rimshot, Warm Kick
 *   - Bespoke UI Foley: Wooden-glass marimba clicks, velvety air-swishes, Fmaj9 harp blooms
 *   - Studio Space: Short warm stereo room reverb (~18% wet), -4.5 dB sidechain ducking,
 *     tanh mastering limiter, -1.50 dBFS peak, exact digital silence 35.30s–36.00s
 *
 * Output: /home/ahmadou/metropolis/brand-studio/onboarding-walkthrough-video/kudi-onboarding-36s-audio.wav
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// 1. MASTER TIMING & FORMAT CONSTANTS
// ============================================================================
const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const BIT_DEPTH = 16;
const DURATION_SEC = 36.0;
const TOTAL_SAMPLES = Math.round(SAMPLE_RATE * DURATION_SEC); // 1,728,000 samples exact
const BPM = 112;
const BEAT_SEC = 60 / BPM;             // 0.5357142857s
const STEP16_SEC = BEAT_SEC / 4;       // 0.1339285714s
const SWING_SEC = 0.014;               // Subtle Afro-minimal 16th swing
const TARGET_PEAK_DBFS = -1.5;
const TARGET_PEAK_LINEAR = Math.pow(10, TARGET_PEAK_DBFS / 20); // ~0.841395
const SILENCE_START_SEC = 35.3;

const OUTPUT_PATH = path.join(__dirname, 'kudi-onboarding-36s-audio.wav');

// ============================================================================
// 2. DETERMINISTIC PRNG (Mulberry32)
// ============================================================================
function createRng(seed = 0x4c41474f) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(0x4c41474f); // "LAGO"
const randSigned = () => rng() * 2 - 1;

// ============================================================================
// 3. MUSICAL PITCH & NOTE HELPERS (F Major / D Minor)
// ============================================================================
const NOTE_SEMITONES = {
  C: -9, 'C#': -8, Db: -8,
  D: -7, 'D#': -6, Eb: -6,
  E: -5,
  F: -4, 'F#': -3, Gb: -3,
  G: -2, 'G#': -1, Ab: -1,
  A: 0,  'A#': 1,  Bb: 1,
  B: 2,
};

function noteFreq(name) {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Invalid note: ${name}`);
  const semis = NOTE_SEMITONES[m[1]] + (parseInt(m[2], 10) - 4) * 12;
  return 440 * Math.pow(2, semis / 12);
}

// ============================================================================
// 4. STEREO BUSES & SIDECHAIN DUCKING (-4.5 dB)
// ============================================================================
const musicL = new Float64Array(TOTAL_SAMPLES);
const musicR = new Float64Array(TOTAL_SAMPLES);
const musicRoomL = new Float64Array(TOTAL_SAMPLES);
const musicRoomR = new Float64Array(TOTAL_SAMPLES);

const foleyL = new Float64Array(TOTAL_SAMPLES);
const foleyR = new Float64Array(TOTAL_SAMPLES);
const foleyRoomL = new Float64Array(TOTAL_SAMPLES);
const foleyRoomR = new Float64Array(TOTAL_SAMPLES);

const duckDbTarget = new Float64Array(TOTAL_SAMPLES);

function registerDuck(startSec, durationSec, depthDb = -4.5) {
  const i0 = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const i1 = Math.min(TOTAL_SAMPLES, Math.ceil((startSec + durationSec) * SAMPLE_RATE));
  for (let i = i0; i < i1; i++) {
    if (depthDb < duckDbTarget[i]) {
      duckDbTarget[i] = depthDb;
    }
  }
}

function panGains(pan) {
  const clamped = Math.max(-1, Math.min(1, pan));
  const angle = (clamped + 1) * 0.25 * Math.PI;
  return [Math.cos(angle), Math.sin(angle)];
}

function addSample(busL, busR, idx, valL, valR) {
  if (idx >= 0 && idx < TOTAL_SAMPLES) {
    busL[idx] += valL;
    busR[idx] += valR;
  }
}

// ============================================================================
// 5. DSP FILTERS & SHORT WARM ROOM STEREO REVERB
// ============================================================================
class Biquad {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.x1 = 0; this.x2 = 0;
    this.y1 = 0; this.y2 = 0;
  }

  setLowpass(freq, q = 0.707) {
    const f = Math.max(20, Math.min(SAMPLE_RATE * 0.45, freq));
    const w0 = (2 * Math.PI * f) / SAMPLE_RATE;
    const cosW = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cosW) / 2) / a0;
    this.b1 = (1 - cosW) / a0;
    this.b2 = ((1 - cosW) / 2) / a0;
    this.a1 = (-2 * cosW) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setHighpass(freq, q = 0.707) {
    const f = Math.max(20, Math.min(SAMPLE_RATE * 0.45, freq));
    const w0 = (2 * Math.PI * f) / SAMPLE_RATE;
    const cosW = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 + cosW) / 2) / a0;
    this.b1 = -(1 + cosW) / a0;
    this.b2 = ((1 + cosW) / 2) / a0;
    this.a1 = (-2 * cosW) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setBandpass(freq, q = 1.0) {
    const f = Math.max(20, Math.min(SAMPLE_RATE * 0.45, freq));
    const w0 = (2 * Math.PI * f) / SAMPLE_RATE;
    const cosW = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * cosW) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2
            - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/**
 * Clean short warm studio room reverb (4 damped comb filters + 2 allpass diffusers)
 */
function applyWarmRoomReverb(inL, inR, { decay = 0.66, damp = 0.50 } = {}) {
  const outL = new Float64Array(inL.length);
  const outR = new Float64Array(inR.length);

  // Intimate studio room delay lengths (~18ms to ~31ms at 48kHz), decorrelated L/R
  const combDelaysL = [863, 1039, 1249, 1451];
  const combDelaysR = [887, 1063, 1277, 1483];
  const apDelaysL = [193, 419];
  const apDelaysR = [211, 443];

  function processChannel(input, output, combDelays, apDelays) {
    const combs = combDelays.map((len) => ({
      buf: new Float64Array(len),
      idx: 0,
      lp: 0,
    }));
    const aps = apDelays.map((len) => ({
      buf: new Float64Array(len),
      idx: 0,
    }));
    const invDamp = 1 - damp;

    for (let i = 0; i < input.length; i++) {
      const x = input[i];
      let sum = 0;
      for (let c = 0; c < combs.length; c++) {
        const comb = combs[c];
        const y = comb.buf[comb.idx];
        comb.lp = y * invDamp + comb.lp * damp;
        comb.buf[comb.idx] = x + comb.lp * decay;
        comb.idx = (comb.idx + 1) % comb.buf.length;
        sum += y;
      }
      let sig = sum * 0.25;
      for (let a = 0; a < aps.length; a++) {
        const ap = aps[a];
        const bufOut = ap.buf[ap.idx];
        const v = sig + bufOut * 0.48;
        ap.buf[ap.idx] = v;
        sig = bufOut - v * 0.48;
        ap.idx = (ap.idx + 1) % ap.buf.length;
      }
      output[i] = sig;
    }
  }

  processChannel(inL, outL, combDelaysL, apDelaysL);
  processChannel(inR, outR, combDelaysR, apDelaysR);
  return [outL, outR];
}

// ============================================================================
// 6. AFRO-MINIMAL / LAGOS-FINTECH MULTI-INSTRUMENT ENGINES
// ============================================================================

/**
 * 1) Warm Electric Piano (Fender Rhodes style)
 * FM tine attack (14x modulator) + warm fundamental + subtle stereo chorus/tremolo
 */
function synthRhodesChord(startSec, noteNames, durSec, {
  gain = 0.088,
  brightness = 1.0,
  tremoloDepth = 0.16,
  roomSend = 0.32,
  strumSec = 0.016,
  targetBus = 'music',
} = {}) {
  const bL = targetBus === 'foley' ? foleyL : musicL;
  const bR = targetBus === 'foley' ? foleyR : musicR;
  const rL = targetBus === 'foley' ? foleyRoomL : musicRoomL;
  const rR = targetBus === 'foley' ? foleyRoomR : musicRoomR;

  noteNames.forEach((name, idx) => {
    const f = noteFreq(name);
    const t0 = startSec + idx * strumSec + randSigned() * 0.002;
    const n = Math.floor(durSec * SAMPLE_RATE);
    const startIdx = Math.floor(t0 * SAMPLE_RATE);
    const pan = -0.34 + (idx / Math.max(1, noteNames.length - 1)) * 0.68;
    const [pL, pR] = panGains(pan);

    const lpL = new Biquad();
    const lpR = new Biquad();
    const cutoff = Math.min(4800, (1750 + idx * 240) * brightness);
    lpL.setLowpass(cutoff, 0.707);
    lpR.setLowpass(cutoff, 0.707);

    const tineRatio = 7.0; // Warm Rhodes metallic bell tine harmonic
    const tremFreq = 3.5;

    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const atk = 1 - Math.exp(-t / 0.0045);
      const bodyEnv = Math.exp(-t / (durSec * 0.62));
      const tineEnv = Math.exp(-t / 0.048);
      const rel = t > durSec - 0.12 ? Math.max(0, (durSec - t) / 0.12) : 1;

      const modIndex = 0.34 * brightness * tineEnv;
      const mod = Math.sin(2 * Math.PI * f * tineRatio * t) * modIndex;

      // Gentle stereo chorus detune
      const voiceL = Math.sin(2 * Math.PI * f * 0.9992 * t + mod) * 0.78
                   + Math.sin(2 * Math.PI * f * 2.0 * t) * 0.16 * Math.exp(-t / 0.32)
                   + Math.sin(2 * Math.PI * f * 3.0 * t) * 0.05 * tineEnv;
      const voiceR = Math.sin(2 * Math.PI * f * 1.0008 * t + mod + 0.05) * 0.78
                   + Math.sin(2 * Math.PI * f * 2.001 * t + 0.1) * 0.16 * Math.exp(-t / 0.32)
                   + Math.sin(2 * Math.PI * f * 3.0 * t + 0.1) * 0.05 * tineEnv;

      // Opposite-phase vintage suitcase stereo tremolo
      const tremL = 1 - tremoloDepth * 0.5 * (1 + Math.sin(2 * Math.PI * tremFreq * (t0 + t)));
      const tremR = 1 - tremoloDepth * 0.5 * (1 - Math.sin(2 * Math.PI * tremFreq * (t0 + t)));

      const env = atk * bodyEnv * rel * gain;
      const sL = lpL.process(voiceL) * env * tremL * pL;
      const sR = lpR.process(voiceR) * env * tremR * pR;

      addSample(bL, bR, startIdx + i, sL, sR);
      addSample(rL, rR, startIdx + i, sL * roomSend, sR * roomSend);
    }
  });
}

/**
 * 2) Woody Marimba / Kalimba Melodic Pluck
 * Resonant woody strike + rosewood 3.98x overtone + warm kalimba tine shimmer
 */
function synthKalimbaPluck(startSec, noteName, {
  gain = 0.145,
  dur = 0.52,
  pan = 0.0,
  roomSend = 0.34,
  woodiness = 1.0,
} = {}) {
  const f = noteFreq(noteName);
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const [gL, gR] = panGains(pan);
  const strikeBp = new Biquad();
  strikeBp.setBandpass(Math.min(7500, f * 3.1), 2.4);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const atk = 1 - Math.exp(-t / 0.0016);
    const bodyEnv = Math.exp(-t / 0.19);
    const barEnv = Math.exp(-t / 0.022);
    const strikeEnv = Math.exp(-t / 0.0032);

    const fund = Math.sin(2 * Math.PI * f * t) * bodyEnv * 0.78;
    const h2 = Math.sin(2 * Math.PI * f * 2.0 * t + 0.2) * Math.exp(-t / 0.095) * 0.15;
    // Rosewood marimba / thumb-piano metallic-wood 3.98x overtone
    const bar = Math.sin(2 * Math.PI * f * 3.98 * t) * barEnv * 0.14 * woodiness;
    const strike = strikeBp.process(randSigned()) * strikeEnv * 0.22 * woodiness;

    const sig = atk * (fund + h2 + bar + strike) * gain;
    addSample(musicL, musicR, startIdx + i, sig * gL, sig * gR);
    addSample(musicRoomL, musicRoomR, startIdx + i, sig * gL * roomSend, sig * gR * roomSend);
  }
}

/**
 * 3) Deep Log-Drum / Sub-Bass Bounce (Amapiano Signature)
 * Tight pitch-drop sine punch + woody knock + warm 2nd-harmonic saturation
 */
function synthLogDrum(startSec, noteName, durSec, { gain = 0.24, punch = 1.0 } = {}) {
  const f = noteFreq(noteName);
  const n = Math.floor(durSec * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const knockBp = new Biquad();
  knockBp.setBandpass(210, 2.0);
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const freq = f * (1 + 1.35 * punch * Math.exp(-t / 0.022));
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;

    const atk = 1 - Math.exp(-t / 0.0022);
    const decay = Math.exp(-t / Math.max(0.18, durSec * 0.75));
    const rel = t > durSec - 0.045 ? Math.max(0, (durSec - t) / 0.045) : 1;

    const core = Math.sin(phase);
    const h2 = Math.sin(phase * 2.0) * 0.18 * Math.exp(-t / 0.16);
    const knock = knockBp.process(randSigned()) * Math.exp(-t / 0.007) * 0.24 * punch;

    // Warm 2nd-harmonic soft saturation
    const saturated = Math.tanh((core + h2 + knock) * 1.35);
    const sig = saturated * atk * decay * rel * gain;
    addSample(musicL, musicR, startIdx + i, sig, sig);
  }
}

/**
 * 4) Organic Percussion: Warm Kick, Brushed Shaker, Muted Woody Rimshot
 */
function synthWarmKick(startSec, gain = 0.36) {
  const dur = 0.28;
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const beaterLp = new Biquad();
  beaterLp.setLowpass(520, 0.707);
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 45 + 64 * Math.exp(-t / 0.024);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.003)) * Math.exp(-t / 0.095);
    const beater = beaterLp.process(randSigned()) * Math.exp(-t / 0.005) * 0.12;
    const sig = Math.tanh((Math.sin(phase) * env + beater) * 1.2) * gain;
    addSample(musicL, musicR, startIdx + i, sig, sig);
  }
}

function synthBrushedShaker(startSec, { gain = 0.052, pan = 0.0, accent = false } = {}) {
  const dur = accent ? 0.095 : 0.068;
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const bp1 = new Biquad();
  const bp2 = new Biquad();
  bp1.setBandpass(4600, 1.4);
  bp2.setBandpass(8900, 1.8);
  const [gL, gR] = panGains(pan);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const rise = Math.min(1, t / (accent ? 0.014 : 0.010));
    const fall = Math.exp(-t / (accent ? 0.032 : 0.020));
    const env = rise * fall;
    const raw = randSigned();
    const sig = (bp1.process(raw) * 0.45 + bp2.process(raw) * 0.55) * env * gain;
    addSample(musicL, musicR, startIdx + i, sig * gL, sig * gR);
    addSample(musicRoomL, musicRoomR, startIdx + i, sig * gL * 0.14, sig * gR * 0.14);
  }
}

function synthWoodyRimshot(startSec, { gain = 0.11, pan = 0.22 } = {}) {
  const dur = 0.09;
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const [gL, gR] = panGains(pan);
  const clickBp = new Biquad();
  clickBp.setBandpass(2800, 2.2);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.0006)) * Math.exp(-t / 0.015);
    const ping = Math.sin(2 * Math.PI * 1160 * t) * 0.65
               + Math.sin(2 * Math.PI * 1840 * t + 0.4) * 0.35;
    const stick = clickBp.process(randSigned()) * Math.exp(-t / 0.0022) * 0.45;
    const sig = (ping * env + stick) * gain;
    addSample(musicL, musicR, startIdx + i, sig * gL, sig * gR);
    addSample(musicRoomL, musicRoomR, startIdx + i, sig * gL * 0.25, sig * gR * 0.25);
  }
}

// ============================================================================
// 7. BUILD EVOLVING 112 BPM LAGOS-FINTECH ARRANGEMENT (3.50s – 31.50s)
// ============================================================================
function buildAfroMinimalArrangement() {
  const grooveStart = 3.5;
  const grooveFadeStart = 30.5;
  const grooveEnd = 31.5;

  // 4-Bar Progression: Fmaj9 -> Dm9 -> Bbmaj9 -> C13
  const chords = [
    { name: 'Fmaj9',  bass: 'F2',  voicing: ['F3', 'A3', 'C4', 'E4', 'G4'] },
    { name: 'Dm9',    bass: 'D2',  voicing: ['D3', 'F3', 'A3', 'C4', 'E4'] },
    { name: 'Bbmaj9', bass: 'Bb1', voicing: ['Bb2', 'D3', 'F3', 'A3', 'C4'] },
    { name: 'C13',    bass: 'C2',  voicing: ['C3', 'E3', 'Bb3', 'D4', 'A4'] },
  ];

  // Evolving kalimba/marimba motifs in F Major pentatonic (F, G, A, C, D)
  // Step indices (0..15 per bar)
  const kalimbaMotifs = {
    sparse: [
      { step: 0, note: 'C5' }, { step: 6, note: 'A4' }, { step: 12, note: 'G4' },
    ],
    bouncy: [
      { step: 0, note: 'A4' }, { step: 3, note: 'C5' }, { step: 6, note: 'D5' },
      { step: 8, note: 'C5' }, { step: 11, note: 'A4' }, { step: 14, note: 'G4' },
    ],
    lifted: [
      { step: 0, note: 'C5' }, { step: 3, note: 'D5' }, { step: 6, note: 'F5' },
      { step: 9, note: 'D5' }, { step: 11, note: 'C5' }, { step: 14, note: 'A4' },
    ],
    resolve: [
      { step: 0, note: 'A4' }, { step: 6, note: 'C5' }, { step: 10, note: 'G4' },
    ],
  };

  const totalBars = Math.ceil((grooveEnd - grooveStart) / (4 * BEAT_SEC));

  for (let bar = 0; bar < totalBars; bar++) {
    const barStart = grooveStart + bar * 4 * BEAT_SEC;
    if (barStart >= grooveEnd - 0.1) break;

    const chord = chords[bar % 4];
    const barMid = barStart + 2 * BEAT_SEC;

    // Scene-aware arrangement sections
    const isSparse   = barMid < 9.0;                    // Scene 2: Email OTP
    const isBouncy   = barMid >= 9.0 && barMid < 15.5;  // Scene 3: 4-Step Modals
    const isLifted   = barMid >= 15.5 && barMid < 26.0; // Scene 4-5: Deposit & KYC Verified
    const isStripped = barMid >= 26.0;                  // Scene 6: PIN / Lock / Resolve

    const fadeGain = barStart >= grooveFadeStart
      ? Math.max(0, 1 - (barStart - grooveFadeStart) / (grooveEnd - grooveFadeStart))
      : 1.0;

    // 1. Fender Rhodes Chord (beat 1 warm sustain + syncopated Afro-pocket push on step 10)
    const epBright = isLifted ? 1.18 : isBouncy ? 1.04 : 0.92;
    synthRhodesChord(barStart, chord.voicing, 4 * BEAT_SEC * 0.92, {
      gain: (isLifted ? 0.088 : 0.080) * fadeGain,
      brightness: epBright,
      tremoloDepth: isLifted ? 0.20 : 0.14,
      roomSend: 0.34,
    });
    if ((isBouncy || isLifted) && barStart + 10 * STEP16_SEC < 30.6) {
      // Soft Rhodes chord stab on the Afrobeats upbeat
      synthRhodesChord(barStart + 10 * STEP16_SEC + SWING_SEC * 0.5, chord.voicing.slice(1), 0.45, {
        gain: 0.042 * fadeGain,
        brightness: epBright * 1.05,
        tremoloDepth: 0.10,
        roomSend: 0.36,
        strumSec: 0.009,
      });
    }

    // 2. Step-level 16th-note pocket (Kick, Shaker, Woody Rimshot, Log-Drum)
    for (let step = 0; step < 16; step++) {
      const swing = (step % 2 === 1) ? SWING_SEC : 0;
      const microHuman = randSigned() * 0.0028;
      const t = barStart + step * STEP16_SEC + swing + microHuman;
      if (t >= grooveEnd - 0.12) break;

      const stepFade = t >= grooveFadeStart
        ? Math.max(0, 1 - (t - grooveFadeStart) / (grooveEnd - grooveFadeStart))
        : 1.0;
      const velJitter = 0.92 + rng() * 0.16;

      // Brushed Shaker: continuous swung Afro-minimal shaker pocket
      if (!isStripped || t < 29.2) {
        const isAccent = step === 2 || step === 6 || step === 10 || step === 14;
        const shakerGain = (isAccent ? 0.056 : 0.028) * (isStripped ? 0.65 : 1.0) * velJitter * stepFade;
        const shakerPan = (step % 2 === 0 ? -0.24 : 0.24);
        synthBrushedShaker(t, { gain: shakerGain, pan: shakerPan, accent: isAccent });
      }

      // Warm Kick: clean modern four-on-the-floor / Afrobeats pulse (steps 0, 4, 8, 12; pulls back in Scene 6)
      if (!isStripped && (step === 0 || step === 8 || (!isSparse && (step === 4 || step === 12)))) {
        const kickVel = (step === 0 ? 0.35 : step === 8 ? 0.31 : 0.25) * velJitter * stepFade;
        synthWarmKick(t, kickVel);
      }

      // Muted Woody Rimshot: signature Afrobeats 3-3-2 cross-stick pocket (steps 3, 6, 11, 14)
      if (!isStripped && (step === 3 || step === 6 || step === 11 || (!isSparse && step === 14))) {
        const rimVel = (step === 3 || step === 11 ? 0.105 : 0.072) * velJitter * stepFade;
        synthWoodyRimshot(t, { gain: rimVel, pan: step < 8 ? 0.24 : -0.20 });
      }

      // Deep Log-Drum / Sub-Bass Bounce (syncopated Afrobeats/Amapiano rhythm)
      if (t < 30.2) {
        if (step === 0) {
          synthLogDrum(t, chord.bass, 0.52, { gain: 0.23 * stepFade, punch: isSparse ? 0.6 : 1.0 });
        } else if (!isSparse && step === 6) {
          synthLogDrum(t, chord.bass, 0.36, { gain: 0.19 * stepFade, punch: 1.15 });
        } else if ((isBouncy || isLifted) && step === 10) {
          // Subtle octave/fifth Amapiano log-drum bounce
          const bounceNote = bar % 2 === 0 ? 'C3' : 'A2';
          synthLogDrum(t, bounceNote, 0.28, { gain: 0.14 * stepFade, punch: 1.25 });
        } else if (!isStripped && step === 14) {
          synthLogDrum(t, chord.bass, 0.26, { gain: 0.17 * stepFade, punch: 0.95 });
        }
      }
    }

    // 3. Woody Marimba / Kalimba Melodic Plucks
    const motif = isSparse ? kalimbaMotifs.sparse
                : isBouncy ? kalimbaMotifs.bouncy
                : isLifted ? kalimbaMotifs.lifted
                : kalimbaMotifs.resolve;

    motif.forEach((m, idx) => {
      const swing = (m.step % 2 === 1) ? SWING_SEC : 0;
      const t = barStart + m.step * STEP16_SEC + swing + randSigned() * 0.0025;
      if (t >= 30.8) return;
      const stepFade = t >= grooveFadeStart
        ? Math.max(0, 1 - (t - grooveFadeStart) / (grooveEnd - grooveFadeStart))
        : 1.0;
      const pan = (idx % 2 === 0 ? -0.28 : 0.28) + randSigned() * 0.06;
      const vel = (isLifted ? 0.145 : isBouncy ? 0.135 : 0.115) * (0.9 + rng() * 0.2) * stepFade;
      synthKalimbaPluck(t, m.note, {
        gain: vel,
        dur: 0.54,
        pan,
        roomSend: 0.36,
        woodiness: 1.0,
      });
    });
  }

  // Smooth cosine fade-out on music bus 30.50s -> 31.50s
  const f0 = Math.floor(grooveFadeStart * SAMPLE_RATE);
  const f1 = Math.floor(grooveEnd * SAMPLE_RATE);
  for (let i = f0; i < TOTAL_SAMPLES; i++) {
    const g = i < f1 ? 0.5 * (1 + Math.cos(Math.PI * ((i - f0) / (f1 - f0)))) : 0;
    musicL[i] *= g;
    musicR[i] *= g;
    musicRoomL[i] *= g;
    musicRoomR[i] *= g;
  }
}

// ============================================================================
// 8. BESPOKE TACTILE UI FOLEY (Wooden-Glass Clicks, Air-Swishes, Harp Blooms)
// ============================================================================

/** Velvety filtered air-swish (silky dual-bandpass noise + soft harmonic whisper) */
function synthAirSwish(startSec, {
  duration = 0.48,
  fStart = 200,
  fPeak = 1350,
  fEnd = 240,
  peakPos = 0.45,
  gain = 0.30,
  panStart = -0.42,
  panEnd = 0.42,
  whisperNote = 'F4',
  duck = true,
} = {}) {
  const n = Math.floor(duration * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const bpLow = new Biquad();
  const bpAir = new Biquad();
  const lp = new Biquad();
  lp.setLowpass(2800, 0.707);

  if (duck) {
    registerDuck(Math.max(0, startSec - 0.015), duration + 0.06, -4.5);
  }

  const wFreq = noteFreq(whisperNote);
  let wPhase = 0;

  for (let i = 0; i < n; i++) {
    const u = i / n;
    const env = u < peakPos
      ? Math.pow(Math.sin((u / peakPos) * (Math.PI / 2)), 1.6)
      : Math.pow(Math.cos(((u - peakPos) / (1 - peakPos)) * (Math.PI / 2)), 1.9);

    const freq = u < peakPos
      ? fStart + (fPeak - fStart) * (u / peakPos)
      : fPeak + (fEnd - fPeak) * ((u - peakPos) / (1 - peakPos));

    if ((i & 7) === 0) {
      bpLow.setBandpass(freq * 0.65, 1.1);
      bpAir.setBandpass(freq * 1.45, 1.5);
    }

    const noise = randSigned();
    const air = lp.process(bpLow.process(noise) * 0.58 + bpAir.process(noise) * 0.42);

    wPhase += (2 * Math.PI * wFreq * (0.97 + 0.06 * u)) / SAMPLE_RATE;
    const whisper = Math.sin(wPhase) * 0.09;

    const sig = (air + whisper) * env * gain;
    const pan = panStart + (panEnd - panStart) * u;
    const [gL, gR] = panGains(pan);

    addSample(foleyL, foleyR, startIdx + i, sig * gL, sig * gR);
    addSample(foleyRoomL, foleyRoomR, startIdx + i, sig * gL * 0.26, sig * gR * 0.26);
  }
}

/** Wooden-glass marimba tactile click (organic, warm, zero generic beep) */
function synthMarimbaClick(startSec, noteName, {
  gain = 0.32,
  decay = 0.036,
  pan = 0.0,
  duck = true,
  roomSend = 0.22,
} = {}) {
  const f = noteFreq(noteName);
  const dur = Math.max(0.10, decay * 6);
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const [gL, gR] = panGains(pan);
  const woodBp = new Biquad();
  woodBp.setBandpass(Math.min(6800, f * 2.8), 2.6);

  if (duck) {
    registerDuck(Math.max(0, startSec - 0.01), 0.15, -4.5);
  }

  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    // Slight wooden pitch bend on impact
    const instF = f * (1 + 0.16 * Math.exp(-t / 0.0028));
    phase += (2 * Math.PI * instF) / SAMPLE_RATE;

    const env = (1 - Math.exp(-t / 0.0007)) * Math.exp(-t / decay);
    const body = Math.sin(phase) * env * 0.72;
    const glass = Math.sin(phase * 2.756) * Math.exp(-t / (decay * 0.38)) * 0.22;
    const wood = woodBp.process(randSigned()) * Math.exp(-t / 0.0025) * 0.26;

    const sig = (body + glass + wood) * gain;
    addSample(foleyL, foleyR, startIdx + i, sig * gL, sig * gR);
    addSample(foleyRoomL, foleyRoomR, startIdx + i, sig * gL * roomSend, sig * gR * roomSend);
  }
}

/** Lush warm harp-arpeggio bloom (nylon-harp plucked strings + room shimmer) */
function synthHarpBloom(startSec, noteNames, {
  stepSec = 0.052,
  gain = 0.22,
  decay = 0.95,
  dur = 2.4,
  duck = true,
  roomSend = 0.62,
} = {}) {
  if (duck) {
    registerDuck(Math.max(0, startSec - 0.015), noteNames.length * stepSec + 0.45, -4.5);
  }

  noteNames.forEach((name, idx) => {
    const f = noteFreq(name);
    const t0 = startSec + idx * stepSec;
    const n = Math.floor(dur * SAMPLE_RATE);
    const startIdx = Math.floor(t0 * SAMPLE_RATE);
    const pan = -0.36 + (idx / Math.max(1, noteNames.length - 1)) * 0.72;
    const [gL, gR] = panGains(pan);
    const pluckBp = new Biquad();
    pluckBp.setBandpass(Math.min(7200, f * 3.0), 1.8);

    const noteGain = gain * (0.86 + 0.22 * (idx / Math.max(1, noteNames.length - 1)));

    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const atk = 1 - Math.exp(-t / 0.0032);
      const e1 = Math.exp(-t / decay);
      const e2 = Math.exp(-t / (decay * 0.48));
      const e3 = Math.exp(-t / (decay * 0.22));
      const tailFade = t > dur - 0.14 ? Math.max(0, (dur - t) / 0.14) : 1;

      const sL = atk * tailFade * (
        Math.sin(2 * Math.PI * f * 0.9990 * t) * e1 * 0.68 +
        Math.sin(2 * Math.PI * f * 2.0 * t + 0.08) * e2 * 0.22 +
        Math.sin(2 * Math.PI * f * 3.0 * t) * e3 * 0.08
      );
      const sR = atk * tailFade * (
        Math.sin(2 * Math.PI * f * 1.0010 * t + 0.05) * e1 * 0.68 +
        Math.sin(2 * Math.PI * f * 2.001 * t + 0.14) * e2 * 0.22 +
        Math.sin(2 * Math.PI * f * 3.0 * t + 0.06) * e3 * 0.08
      );
      const pluck = pluckBp.process(randSigned()) * Math.exp(-t / 0.005) * 0.12;

      const outL = (sL + pluck) * noteGain * gL;
      const outR = (sR + pluck) * noteGain * gR;
      addSample(foleyL, foleyR, startIdx + i, outL, outR);
      addSample(foleyRoomL, foleyRoomR, startIdx + i, outL * roomSend, outR * roomSend);
    }
  });
}

/** Subtle Fmaj9 harmonic air riser into the outro (29.80s – 31.30s) */
function synthHarmonicRiser(startSec, endSec, gain = 0.19) {
  const dur = endSec - startSec;
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const bp = new Biquad();
  const baseFreqs = [noteFreq('F4'), noteFreq('A4'), noteFreq('C5'), noteFreq('E5'), noteFreq('G5')];
  const phasesL = new Float64Array(baseFreqs.length);
  const phasesR = new Float64Array(baseFreqs.length);

  for (let i = 0; i < n; i++) {
    const u = i / n;
    const env = Math.pow(u, 2.0) * (u > 0.90 ? (1 - u) / 0.10 : 1);

    if ((i & 7) === 0) {
      bp.setBandpass(260 + 2300 * Math.pow(u, 1.6), 1.5);
    }
    const air = bp.process(randSigned()) * env * 0.48;
    let hL = 0;
    let hR = 0;
    const lift = 1 + 0.018 * Math.pow(u, 2.2);

    for (let k = 0; k < baseFreqs.length; k++) {
      const f = baseFreqs[k] * lift;
      phasesL[k] += (2 * Math.PI * f * 0.9985) / SAMPLE_RATE;
      phasesR[k] += (2 * Math.PI * f * 1.0015) / SAMPLE_RATE;
      hL += Math.sin(phasesL[k]) * 0.18;
      hR += Math.sin(phasesR[k]) * 0.18;
    }

    const sL = (air + hL * env * 0.72) * gain;
    const sR = (air + hR * env * 0.72) * gain;
    addSample(foleyL, foleyR, startIdx + i, sL, sR);
    addSample(foleyRoomL, foleyRoomR, startIdx + i, sL * 0.48, sR * 0.48);
  }
}

// ============================================================================
// 9. SEQUENCE ALL BESPOKE FOLEY & SCENE TRANSITIONS (36.00s Timeline)
// ============================================================================
function buildFoleyTimeline() {
  // 0.20s: Velvety air-swish as Flowing Arcs enter
  synthAirSwish(0.20, {
    duration: 0.46,
    fStart: 180,
    fPeak: 820,
    fEnd: 220,
    gain: 0.28,
    panStart: -0.35,
    panEnd: 0.25,
    whisperNote: 'F4',
    duck: false,
  });

  // 0.65s, 0.85s, 1.05s: 3 ascending wooden-glass arc clicks (F5 -> A5 -> C6)
  synthMarimbaClick(0.65, 'F5', { gain: 0.30, decay: 0.032, pan: -0.22, duck: false });
  synthMarimbaClick(0.85, 'A5', { gain: 0.32, decay: 0.034, pan: 0.0,   duck: false });
  synthMarimbaClick(1.05, 'C6', { gain: 0.34, decay: 0.036, pan: 0.22,  duck: false });

  // 1.35s: Fresh Fmaj9 kalimba/harp rising KUDI Logo Sting (F4 -> A4 -> C5 -> E5 -> G5)
  synthHarpBloom(1.35, ['F4', 'A4', 'C5', 'E5', 'G5'], {
    stepSec: 0.068,
    gain: 0.21,
    decay: 0.72,
    dur: 2.0,
    duck: false,
    roomSend: 0.56,
  });

  // 3.50s: Scene 2 (Email OTP) velvety transition swish
  synthAirSwish(3.38, {
    duration: 0.46,
    fStart: 200,
    fPeak: 1320,
    fEnd: 250,
    gain: 0.31,
    panStart: -0.45,
    panEnd: 0.40,
    whisperNote: 'C5',
    duck: true,
  });

  // 5.80s: Wooden-glass marimba click ("Send Verification Code") + warm OTP chime (6.10s)
  synthMarimbaClick(5.80, 'G5', { gain: 0.33, decay: 0.034, pan: 0.0, duck: true });
  synthHarpBloom(6.10, ['A5', 'C6'], {
    stepSec: 0.065,
    gain: 0.19,
    decay: 0.55,
    dur: 1.4,
    duck: true,
    roomSend: 0.48,
  });

  // 9.00s: Scene 3 (4-Step Profile Onboarding Modals) velvety transition swish
  synthAirSwish(8.88, {
    duration: 0.50,
    fStart: 210,
    fPeak: 1480,
    fEnd: 260,
    gain: 0.31,
    panStart: 0.46,
    panEnd: -0.42,
    whisperNote: 'A4',
    duck: true,
  });

  // 10.60s, 12.20s, 13.80s (+ 14.85s 4/4 settle): Ascending F-pentatonic marimba clicks (F5 -> G5 -> A5 -> C6)
  synthMarimbaClick(10.60, 'F5', { gain: 0.33, decay: 0.034, pan: -0.24, duck: true });
  synthMarimbaClick(12.20, 'G5', { gain: 0.34, decay: 0.035, pan: -0.06, duck: true });
  synthMarimbaClick(13.80, 'A5', { gain: 0.35, decay: 0.036, pan: 0.12,  duck: true });
  synthMarimbaClick(14.85, 'C6', { gain: 0.32, decay: 0.042, pan: 0.26,  duck: true, roomSend: 0.34 });

  // 15.50s: Scene 4 (New Dashboard + Deposit Sheet) velvety transition swish
  synthAirSwish(15.38, {
    duration: 0.50,
    fStart: 220,
    fPeak: 1560,
    fEnd: 280,
    gain: 0.31,
    panStart: -0.46,
    panEnd: 0.46,
    whisperNote: 'F5',
    duck: true,
  });

  // 17.40s: Wooden-glass click ("Deposit") + warm settle harp accent (17.70s)
  synthMarimbaClick(17.40, 'A5', { gain: 0.34, decay: 0.034, pan: 0.0, duck: true });
  synthHarpBloom(17.70, ['C5', 'E5', 'G5', 'C6'], {
    stepSec: 0.052,
    gain: 0.19,
    decay: 0.62,
    dur: 1.6,
    duck: true,
    roomSend: 0.52,
  });

  // 20.50s: Scene 5 (KYC Verification -> Tier 2 NUBAN) velvety transition swish
  synthAirSwish(20.38, {
    duration: 0.52,
    fStart: 220,
    fPeak: 1500,
    fEnd: 270,
    gain: 0.31,
    panStart: 0.48,
    panEnd: -0.48,
    whisperNote: 'D5',
    duck: true,
  });

  // 22.80s: Lush warm Fmaj9 chord harp-arpeggio bloom on KYC Verified!
  synthMarimbaClick(22.80, 'C6', { gain: 0.24, decay: 0.028, pan: -0.10, duck: true });
  synthHarpBloom(22.80, ['F4', 'A4', 'C5', 'E5', 'G5', 'A5', 'C6'], {
    stepSec: 0.044,
    gain: 0.23,
    decay: 0.92,
    dur: 2.3,
    duck: true,
    roomSend: 0.62,
  });

  // 26.00s: Scene 6 (Create PIN -> Lock -> User Profile) velvety transition swish
  synthAirSwish(25.88, {
    duration: 0.50,
    fStart: 200,
    fPeak: 1380,
    fEnd: 240,
    gain: 0.30,
    panStart: -0.46,
    panEnd: 0.46,
    whisperNote: 'A4',
    duck: true,
  });

  // 27.80s, 29.60s: Wooden-glass marimba clicks on PIN / Lock / Profile beats
  synthMarimbaClick(27.80, 'G5', { gain: 0.30, decay: 0.032, pan: -0.16, duck: true });
  synthMarimbaClick(29.60, 'A5', { gain: 0.31, decay: 0.034, pan: 0.16,  duck: true });

  // 29.80s – 31.30s: Subtle Fmaj9 harmonic riser into outro
  synthHarmonicRiser(29.80, 31.32, 0.20);

  // 31.80s: Final lush warm Fmaj9 harp-arpeggio bloom + warm Rhodes sustain
  synthRhodesChord(31.80, ['F3', 'A3', 'C4', 'E4', 'G4'], 3.4, {
    gain: 0.068,
    brightness: 0.95,
    tremoloDepth: 0.14,
    roomSend: 0.45,
    strumSec: 0.024,
    targetBus: 'foley',
  });
  synthHarpBloom(31.80, ['F3', 'C4', 'E4', 'G4', 'A4', 'C5', 'E5', 'F5'], {
    stepSec: 0.064,
    gain: 0.22,
    decay: 1.25,
    dur: 3.4,
    duck: false,
    roomSend: 0.65,
  });
}

// ============================================================================
// 10. MIXING, -4.5 dB SIDECHAIN DUCKING, WARM ROOM & MASTERING
// ============================================================================
function mixAndMaster() {
  buildAfroMinimalArrangement();
  buildFoleyTimeline();

  // Smooth -4.5 dB sidechain ducking envelope follower (10ms attack, 165ms release)
  const duckGain = new Float64Array(TOTAL_SAMPLES);
  const attackCoeff = Math.exp(-1 / (0.010 * SAMPLE_RATE));
  const releaseCoeff = Math.exp(-1 / (0.165 * SAMPLE_RATE));
  let currentDb = 0.0;

  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const target = duckDbTarget[i];
    if (target < currentDb) {
      currentDb = attackCoeff * currentDb + (1 - attackCoeff) * target;
    } else {
      currentDb = releaseCoeff * currentDb + (1 - releaseCoeff) * target;
    }
    duckGain[i] = Math.pow(10, currentDb / 20);
  }

  // Short warm stereo room reverb (~18% wet return on music, ~28% on harp/foley)
  const [mRoomOutL, mRoomOutR] = applyWarmRoomReverb(musicRoomL, musicRoomR, {
    decay: 0.62,
    damp: 0.52,
  });
  const [fRoomOutL, fRoomOutR] = applyWarmRoomReverb(foleyRoomL, foleyRoomR, {
    decay: 0.72,
    damp: 0.44,
  });

  const masterL = new Float64Array(TOTAL_SAMPLES);
  const masterR = new Float64Array(TOTAL_SAMPLES);

  const dcL = new Biquad();
  const dcR = new Biquad();
  dcL.setHighpass(24, 0.707);
  dcR.setHighpass(24, 0.707);

  // Cosine fade-out finishing strictly at 35.30s -> exact digital silence 35.30s–36.00s
  const fadeStartIdx = Math.floor(34.10 * SAMPLE_RATE);
  const silenceStartIdx = Math.floor(SILENCE_START_SEC * SAMPLE_RATE);

  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const d = duckGain[i];
    let l = (musicL[i] + mRoomOutL[i] * 0.22) * d + foleyL[i] + fRoomOutL[i] * 0.34;
    let r = (musicR[i] + mRoomOutR[i] * 0.22) * d + foleyR[i] + fRoomOutR[i] * 0.34;

    l = dcL.process(l);
    r = dcR.process(r);

    if (i >= silenceStartIdx) {
      l = 0;
      r = 0;
    } else if (i >= fadeStartIdx) {
      const u = (i - fadeStartIdx) / (silenceStartIdx - fadeStartIdx);
      const fade = 0.5 * (1 + Math.cos(Math.PI * u));
      l *= fade;
      r *= fade;
    }

    // Gentle warm analog soft-clip limiter
    masterL[i] = Math.tanh(l * 1.15);
    masterR[i] = Math.tanh(r * 1.15);
  }

  // Exact peak normalization to -1.50 dBFS
  let rawPeak = 0;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const aL = Math.abs(masterL[i]);
    const aR = Math.abs(masterR[i]);
    if (aL > rawPeak) rawPeak = aL;
    if (aR > rawPeak) rawPeak = aR;
  }

  const normGain = rawPeak > 0 ? TARGET_PEAK_LINEAR / rawPeak : 1.0;

  let finalPeak = 0;
  let sumSq = 0;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    masterL[i] *= normGain;
    masterR[i] *= normGain;
    const aL = Math.abs(masterL[i]);
    const aR = Math.abs(masterR[i]);
    if (aL > finalPeak) finalPeak = aL;
    if (aR > finalPeak) finalPeak = aR;
    sumSq += masterL[i] * masterL[i] + masterR[i] * masterR[i];
  }

  const finalPeakDb = 20 * Math.log10(finalPeak);
  const rmsDb = 20 * Math.log10(Math.sqrt(sumSq / (2 * TOTAL_SAMPLES)));

  return { masterL, masterR, finalPeakDb, rmsDb, silenceStartIdx };
}

// ============================================================================
// 11. WRITE 48kHz 16-BIT STEREO WAV FILE
// ============================================================================
function writeWavFile(filePath, left, right, silenceStartIdx) {
  const numSamples = left.length;
  const dataBytes = numSamples * CHANNELS * (BIT_DEPTH / 8);
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);

  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(CHANNELS, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * CHANNELS * (BIT_DEPTH / 8), 28);
  buffer.writeUInt16LE(CHANNELS * (BIT_DEPTH / 8), 32);
  buffer.writeUInt16LE(BIT_DEPTH, 34);

  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  const maxInt = 32767;
  for (let i = 0; i < numSamples; i++) {
    const ditherL = i < silenceStartIdx ? (rng() - rng()) * 0.5 : 0;
    const ditherR = i < silenceStartIdx ? (rng() - rng()) * 0.5 : 0;

    const sL = Math.max(-32768, Math.min(32767, Math.round(left[i] * maxInt + ditherL)));
    const sR = Math.max(-32768, Math.min(32767, Math.round(right[i] * maxInt + ditherR)));

    buffer.writeInt16LE(sL, offset);
    buffer.writeInt16LE(sR, offset + 2);
    offset += 4;
  }

  fs.writeFileSync(filePath, buffer);
  return buffer.length;
}

// ============================================================================
// 12. EXECUTE & SELF-VERIFY
// ============================================================================
const tStart = Date.now();
const { masterL, masterR, finalPeakDb, rmsDb, silenceStartIdx } = mixAndMaster();
const bytesWritten = writeWavFile(OUTPUT_PATH, masterL, masterR, silenceStartIdx);
const elapsedMs = Date.now() - tStart;

console.log(JSON.stringify({
  output: OUTPUT_PATH,
  bytes: bytesWritten,
  sampleRate: SAMPLE_RATE,
  channels: CHANNELS,
  bitDepth: BIT_DEPTH,
  samplesPerChannel: TOTAL_SAMPLES,
  durationSec: Number((TOTAL_SAMPLES / SAMPLE_RATE).toFixed(4)),
  peakDbFS: Number(finalPeakDb.toFixed(3)),
  rmsDbFS: Number(rmsDb.toFixed(3)),
  renderMs: elapsedMs,
}, null, 2));
