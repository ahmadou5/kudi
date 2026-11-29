#!/usr/bin/env node
/**
 * KUDI Campaign Suite — 3 Distinct 108 BPM Studio Stereo WAV Stems
 * Calm, confident, precise Lagos-fintech / Afro-minimal sound design:
 *   - Film 01 (Brand Hero, 45.000s):       Eb Major (Ebmaj9 -> Cm9 -> Abmaj9 -> Bb13)
 *   - Film 02 (Two Ways to Send, 45.000s): C Major  (Cmaj9  -> Am9 -> Fmaj9  -> G13)
 *   - Film 03 (Inside KUDI, 35.000s):      G Major  (Gmaj9  -> Em9 -> Cmaj9  -> D13)
 *
 * All stems: 48,000 Hz, 16-bit signed PCM Stereo, -1.50 dBFS peak, 0 clipped samples,
 * -4.5 dB automatic sidechain ducking under UI foley, short warm stereo room reverb,
 * and exact digital silence on the final 1.200s of each film.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const BIT_DEPTH = 16;
const BPM = 108;
const BEAT_SEC = 60 / BPM;        // 0.5555555556s
const STEP16_SEC = BEAT_SEC / 4;  // 0.1388888889s
const SWING_SEC = 0.013;
const TARGET_PEAK_DBFS = -1.5;
const TARGET_PEAK_LINEAR = Math.pow(10, TARGET_PEAK_DBFS / 20);

// ============================================================================
// DETERMINISTIC PRNG & NOTE HELPERS
// ============================================================================
function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

function panGains(pan) {
  const clamped = Math.max(-1, Math.min(1, pan));
  const angle = (clamped + 1) * 0.25 * Math.PI;
  return [Math.cos(angle), Math.sin(angle)];
}

// ============================================================================
// DSP: BIQUAD & SHORT WARM STUDIO ROOM REVERB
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

function applyWarmRoomReverb(inL, inR, { decay = 0.65, damp = 0.50 } = {}) {
  const outL = new Float64Array(inL.length);
  const outR = new Float64Array(inR.length);
  const combDelaysL = [863, 1039, 1249, 1451];
  const combDelaysR = [887, 1063, 1277, 1483];
  const apDelaysL = [193, 419];
  const apDelaysR = [211, 443];

  function processChannel(input, output, combDelays, apDelays) {
    const combs = combDelays.map((len) => ({ buf: new Float64Array(len), idx: 0, lp: 0 }));
    const aps = apDelays.map((len) => ({ buf: new Float64Array(len), idx: 0 }));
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
// STUDIO ENGINE SESSION CLASS (Per-Film Isolated Buses, PRNG & Instruments)
// ============================================================================
class StudioSession {
  constructor({ durationSec, silenceStartSec, seed }) {
    this.durationSec = durationSec;
    this.silenceStartSec = silenceStartSec;
    this.totalSamples = Math.round(SAMPLE_RATE * durationSec);
    this.rng = createRng(seed);

    this.musicL = new Float64Array(this.totalSamples);
    this.musicR = new Float64Array(this.totalSamples);
    this.musicRoomL = new Float64Array(this.totalSamples);
    this.musicRoomR = new Float64Array(this.totalSamples);

    this.foleyL = new Float64Array(this.totalSamples);
    this.foleyR = new Float64Array(this.totalSamples);
    this.foleyRoomL = new Float64Array(this.totalSamples);
    this.foleyRoomR = new Float64Array(this.totalSamples);

    this.duckDbTarget = new Float64Array(this.totalSamples);
  }

  randSigned() {
    return this.rng() * 2 - 1;
  }

  addSample(busL, busR, idx, vL, vR) {
    if (idx >= 0 && idx < this.totalSamples) {
      busL[idx] += vL;
      busR[idx] += vR;
    }
  }

  registerDuck(startSec, durationSec, depthDb = -4.5) {
    const i0 = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
    const i1 = Math.min(this.totalSamples, Math.ceil((startSec + durationSec) * SAMPLE_RATE));
    for (let i = i0; i < i1; i++) {
      if (depthDb < this.duckDbTarget[i]) this.duckDbTarget[i] = depthDb;
    }
  }

  // --- INSTRUMENTS ---
  rhodesChord(startSec, noteNames, durSec, {
    gain = 0.082,
    brightness = 1.0,
    tremoloDepth = 0.14,
    tremFreq = 3.2,
    roomSend = 0.34,
    strumSec = 0.016,
    targetBus = 'music',
  } = {}) {
    const bL = targetBus === 'foley' ? this.foleyL : this.musicL;
    const bR = targetBus === 'foley' ? this.foleyR : this.musicR;
    const rL = targetBus === 'foley' ? this.foleyRoomL : this.musicRoomL;
    const rR = targetBus === 'foley' ? this.foleyRoomR : this.musicRoomR;

    noteNames.forEach((name, idx) => {
      const f = noteFreq(name);
      const t0 = startSec + idx * strumSec + this.randSigned() * 0.002;
      const n = Math.floor(durSec * SAMPLE_RATE);
      const startIdx = Math.floor(t0 * SAMPLE_RATE);
      const pan = -0.34 + (idx / Math.max(1, noteNames.length - 1)) * 0.68;
      const [pL, pR] = panGains(pan);

      const lpL = new Biquad();
      const lpR = new Biquad();
      const cutoff = Math.min(4600, (1700 + idx * 230) * brightness);
      lpL.setLowpass(cutoff, 0.707);
      lpR.setLowpass(cutoff, 0.707);

      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const atk = 1 - Math.exp(-t / 0.0045);
        const bodyEnv = Math.exp(-t / (durSec * 0.65));
        const tineEnv = Math.exp(-t / 0.045);
        const rel = t > durSec - 0.14 ? Math.max(0, (durSec - t) / 0.14) : 1;

        const mod = Math.sin(2 * Math.PI * f * 7.0 * t) * (0.32 * brightness * tineEnv);
        const vL = Math.sin(2 * Math.PI * f * 0.9992 * t + mod) * 0.78
                 + Math.sin(2 * Math.PI * f * 2.0 * t) * 0.16 * Math.exp(-t / 0.32)
                 + Math.sin(2 * Math.PI * f * 3.0 * t) * 0.05 * tineEnv;
        const vR = Math.sin(2 * Math.PI * f * 1.0008 * t + mod + 0.05) * 0.78
                 + Math.sin(2 * Math.PI * f * 2.001 * t + 0.1) * 0.16 * Math.exp(-t / 0.32)
                 + Math.sin(2 * Math.PI * f * 3.0 * t + 0.1) * 0.05 * tineEnv;

        const tremL = 1 - tremoloDepth * 0.5 * (1 + Math.sin(2 * Math.PI * tremFreq * (t0 + t)));
        const tremR = 1 - tremoloDepth * 0.5 * (1 - Math.sin(2 * Math.PI * tremFreq * (t0 + t)));

        const env = atk * bodyEnv * rel * gain;
        const sL = lpL.process(vL) * env * tremL * pL;
        const sR = lpR.process(vR) * env * tremR * pR;

        this.addSample(bL, bR, startIdx + i, sL, sR);
        this.addSample(rL, rR, startIdx + i, sL * roomSend, sR * roomSend);
      }
    });
  }

  kalimbaPluck(startSec, noteName, {
    gain = 0.135,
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
    strikeBp.setBandpass(Math.min(7400, f * 3.1), 2.4);

    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const atk = 1 - Math.exp(-t / 0.0016);
      const bodyEnv = Math.exp(-t / 0.19);
      const barEnv = Math.exp(-t / 0.022);
      const strikeEnv = Math.exp(-t / 0.0032);

      const fund = Math.sin(2 * Math.PI * f * t) * bodyEnv * 0.78;
      const h2 = Math.sin(2 * Math.PI * f * 2.0 * t + 0.2) * Math.exp(-t / 0.095) * 0.15;
      const bar = Math.sin(2 * Math.PI * f * 3.98 * t) * barEnv * 0.14 * woodiness;
      const strike = strikeBp.process(this.randSigned()) * strikeEnv * 0.22 * woodiness;

      const sig = atk * (fund + h2 + bar + strike) * gain;
      this.addSample(this.musicL, this.musicR, startIdx + i, sig * gL, sig * gR);
      this.addSample(this.musicRoomL, this.musicRoomR, startIdx + i, sig * gL * roomSend, sig * gR * roomSend);
    }
  }

  logDrum(startSec, noteName, durSec, { gain = 0.22, punch = 1.0 } = {}) {
    const f = noteFreq(noteName);
    const n = Math.floor(durSec * SAMPLE_RATE);
    const startIdx = Math.floor(startSec * SAMPLE_RATE);
    const knockBp = new Biquad();
    knockBp.setBandpass(210, 2.0);
    let phase = 0;

    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const freq = f * (1 + 1.3 * punch * Math.exp(-t / 0.022));
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;

      const atk = 1 - Math.exp(-t / 0.0022);
      const decay = Math.exp(-t / Math.max(0.20, durSec * 0.78));
      const rel = t > durSec - 0.045 ? Math.max(0, (durSec - t) / 0.045) : 1;

      const core = Math.sin(phase);
      const h2 = Math.sin(phase * 2.0) * 0.17 * Math.exp(-t / 0.16);
      const knock = knockBp.process(this.randSigned()) * Math.exp(-t / 0.007) * 0.22 * punch;

      const sig = Math.tanh((core + h2 + knock) * 1.3) * atk * decay * rel * gain;
      this.addSample(this.musicL, this.musicR, startIdx + i, sig, sig);
    }
  }

  warmKick(startSec, gain = 0.34) {
    const dur = 0.28;
    const n = Math.floor(dur * SAMPLE_RATE);
    const startIdx = Math.floor(startSec * SAMPLE_RATE);
    const beaterLp = new Biquad();
    beaterLp.setLowpass(500, 0.707);
    let phase = 0;

    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const freq = 45 + 60 * Math.exp(-t / 0.024);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = (1 - Math.exp(-t / 0.003)) * Math.exp(-t / 0.095);
      const beater = beaterLp.process(this.randSigned()) * Math.exp(-t / 0.005) * 0.11;
      const sig = Math.tanh((Math.sin(phase) * env + beater) * 1.18) * gain;
      this.addSample(this.musicL, this.musicR, startIdx + i, sig, sig);
    }
  }

  brushedShaker(startSec, { gain = 0.048, pan = 0.0, accent = false } = {}) {
    const dur = accent ? 0.095 : 0.066;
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
      const raw = this.randSigned();
      const sig = (bp1.process(raw) * 0.45 + bp2.process(raw) * 0.55) * rise * fall * gain;
      this.addSample(this.musicL, this.musicR, startIdx + i, sig * gL, sig * gR);
      this.addSample(this.musicRoomL, this.musicRoomR, startIdx + i, sig * gL * 0.14, sig * gR * 0.14);
    }
  }

  woodyRimshot(startSec, { gain = 0.095, pan = 0.22 } = {}) {
    const dur = 0.085;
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
      const stick = clickBp.process(this.randSigned()) * Math.exp(-t / 0.0022) * 0.42;
      const sig = (ping * env + stick) * gain;
      this.addSample(this.musicL, this.musicR, startIdx + i, sig * gL, sig * gR);
      this.addSample(this.musicRoomL, this.musicRoomR, startIdx + i, sig * gL * 0.24, sig * gR * 0.24);
    }
  }

  // --- FOLEY & TRANSITIONS ---
  airSwish(startSec, {
    duration = 0.48,
    fStart = 190,
    fPeak = 1320,
    fEnd = 230,
    peakPos = 0.45,
    gain = 0.30,
    panStart = -0.42,
    panEnd = 0.42,
    whisperNote = 'Eb4',
    duck = true,
  } = {}) {
    const n = Math.floor(duration * SAMPLE_RATE);
    const startIdx = Math.floor(startSec * SAMPLE_RATE);
    const bpLow = new Biquad();
    const bpAir = new Biquad();
    const lp = new Biquad();
    lp.setLowpass(2800, 0.707);

    if (duck) this.registerDuck(Math.max(0, startSec - 0.015), duration + 0.06, -4.5);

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
      const noise = this.randSigned();
      const air = lp.process(bpLow.process(noise) * 0.58 + bpAir.process(noise) * 0.42);
      wPhase += (2 * Math.PI * wFreq * (0.97 + 0.06 * u)) / SAMPLE_RATE;
      const sig = (air + Math.sin(wPhase) * 0.09) * env * gain;
      const [gL, gR] = panGains(panStart + (panEnd - panStart) * u);

      this.addSample(this.foleyL, this.foleyR, startIdx + i, sig * gL, sig * gR);
      this.addSample(this.foleyRoomL, this.foleyRoomR, startIdx + i, sig * gL * 0.26, sig * gR * 0.26);
    }
  }

  marimbaClick(startSec, noteName, {
    gain = 0.31,
    decay = 0.034,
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

    if (duck) this.registerDuck(Math.max(0, startSec - 0.01), 0.15, -4.5);

    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const instF = f * (1 + 0.16 * Math.exp(-t / 0.0028));
      phase += (2 * Math.PI * instF) / SAMPLE_RATE;
      const env = (1 - Math.exp(-t / 0.0007)) * Math.exp(-t / decay);
      const body = Math.sin(phase) * env * 0.72;
      const glass = Math.sin(phase * 2.756) * Math.exp(-t / (decay * 0.38)) * 0.22;
      const wood = woodBp.process(this.randSigned()) * Math.exp(-t / 0.0025) * 0.26;
      const sig = (body + glass + wood) * gain;

      this.addSample(this.foleyL, this.foleyR, startIdx + i, sig * gL, sig * gR);
      this.addSample(this.foleyRoomL, this.foleyRoomR, startIdx + i, sig * gL * roomSend, sig * gR * roomSend);
    }
  }

  harpBloom(startSec, noteNames, {
    stepSec = 0.052,
    gain = 0.21,
    decay = 0.95,
    dur = 2.5,
    duck = true,
    roomSend = 0.60,
  } = {}) {
    if (duck) this.registerDuck(Math.max(0, startSec - 0.015), noteNames.length * stepSec + 0.45, -4.5);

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
        const tailFade = t > dur - 0.15 ? Math.max(0, (dur - t) / 0.15) : 1;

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
        const pluck = pluckBp.process(this.randSigned()) * Math.exp(-t / 0.005) * 0.12;
        const outL = (sL + pluck) * noteGain * gL;
        const outR = (sR + pluck) * noteGain * gR;

        this.addSample(this.foleyL, this.foleyR, startIdx + i, outL, outR);
        this.addSample(this.foleyRoomL, this.foleyRoomR, startIdx + i, outL * roomSend, outR * roomSend);
      }
    });
  }

  harmonicSwell(startSec, endSec, noteNames, { gain = 0.17 } = {}) {
    const dur = endSec - startSec;
    const n = Math.floor(dur * SAMPLE_RATE);
    const startIdx = Math.floor(startSec * SAMPLE_RATE);
    const bp = new Biquad();
    const freqs = noteNames.map(noteFreq);
    const phL = new Float64Array(freqs.length);
    const phR = new Float64Array(freqs.length);

    for (let i = 0; i < n; i++) {
      const u = i / n;
      const env = Math.sin(u * Math.PI) * Math.pow(u, 0.75);
      if ((i & 7) === 0) bp.setBandpass(280 + 1850 * u, 1.4);
      const air = bp.process(this.randSigned()) * env * 0.38;
      let hL = 0;
      let hR = 0;
      for (let k = 0; k < freqs.length; k++) {
        phL[k] += (2 * Math.PI * freqs[k] * 0.9988) / SAMPLE_RATE;
        phR[k] += (2 * Math.PI * freqs[k] * 1.0012) / SAMPLE_RATE;
        hL += Math.sin(phL[k]) * (0.9 / freqs.length);
        hR += Math.sin(phR[k]) * (0.9 / freqs.length);
      }
      const sL = (air + hL * env * 0.85) * gain;
      const sR = (air + hR * env * 0.85) * gain;
      this.addSample(this.foleyL, this.foleyR, startIdx + i, sL, sR);
      this.addSample(this.foleyRoomL, this.foleyRoomR, startIdx + i, sL * 0.50, sR * 0.50);
    }
  }

  fadeMusicOut(fadeStartSec, fadeEndSec) {
    const f0 = Math.floor(fadeStartSec * SAMPLE_RATE);
    const f1 = Math.floor(fadeEndSec * SAMPLE_RATE);
    for (let i = f0; i < this.totalSamples; i++) {
      const g = i < f1 ? 0.5 * (1 + Math.cos(Math.PI * ((i - f0) / (f1 - f0)))) : 0;
      this.musicL[i] *= g;
      this.musicR[i] *= g;
      this.musicRoomL[i] *= g;
      this.musicRoomR[i] *= g;
    }
  }

  masterAndWrite(outputPath) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    // Smooth -4.5 dB sidechain ducking
    const duckGain = new Float64Array(this.totalSamples);
    const attackCoeff = Math.exp(-1 / (0.010 * SAMPLE_RATE));
    const releaseCoeff = Math.exp(-1 / (0.165 * SAMPLE_RATE));
    let currentDb = 0.0;
    for (let i = 0; i < this.totalSamples; i++) {
      const target = this.duckDbTarget[i];
      currentDb = target < currentDb
        ? attackCoeff * currentDb + (1 - attackCoeff) * target
        : releaseCoeff * currentDb + (1 - releaseCoeff) * target;
      duckGain[i] = Math.pow(10, currentDb / 20);
    }

    const [mRoomL, mRoomR] = applyWarmRoomReverb(this.musicRoomL, this.musicRoomR, { decay: 0.62, damp: 0.52 });
    const [fRoomL, fRoomR] = applyWarmRoomReverb(this.foleyRoomL, this.foleyRoomR, { decay: 0.72, damp: 0.44 });

    const masterL = new Float64Array(this.totalSamples);
    const masterR = new Float64Array(this.totalSamples);
    const dcL = new Biquad();
    const dcR = new Biquad();
    dcL.setHighpass(24, 0.707);
    dcR.setHighpass(24, 0.707);

    const silenceStartIdx = Math.floor(this.silenceStartSec * SAMPLE_RATE);
    const fadeStartIdx = Math.floor((this.silenceStartSec - 1.35) * SAMPLE_RATE);

    for (let i = 0; i < this.totalSamples; i++) {
      const d = duckGain[i];
      let l = (this.musicL[i] + mRoomL[i] * 0.22) * d + this.foleyL[i] + fRoomL[i] * 0.34;
      let r = (this.musicR[i] + mRoomR[i] * 0.22) * d + this.foleyR[i] + fRoomR[i] * 0.34;
      l = dcL.process(l);
      r = dcR.process(r);

      if (i >= silenceStartIdx) {
        l = 0; r = 0;
      } else if (i >= fadeStartIdx) {
        const u = (i - fadeStartIdx) / (silenceStartIdx - fadeStartIdx);
        const fade = 0.5 * (1 + Math.cos(Math.PI * u));
        l *= fade; r *= fade;
      }

      masterL[i] = Math.tanh(l * 1.15);
      masterR[i] = Math.tanh(r * 1.15);
    }

    let rawPeak = 0;
    for (let i = 0; i < this.totalSamples; i++) {
      const a = Math.max(Math.abs(masterL[i]), Math.abs(masterR[i]));
      if (a > rawPeak) rawPeak = a;
    }
    const normGain = rawPeak > 0 ? TARGET_PEAK_LINEAR / rawPeak : 1.0;

    let finalPeak = 0;
    let sumSq = 0;
    for (let i = 0; i < this.totalSamples; i++) {
      masterL[i] *= normGain;
      masterR[i] *= normGain;
      finalPeak = Math.max(finalPeak, Math.abs(masterL[i]), Math.abs(masterR[i]));
      sumSq += masterL[i] * masterL[i] + masterR[i] * masterR[i];
    }

    const dataBytes = this.totalSamples * CHANNELS * (BIT_DEPTH / 8);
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
    for (let i = 0; i < this.totalSamples; i++) {
      const dL = i < silenceStartIdx ? (this.rng() - this.rng()) * 0.5 : 0;
      const dR = i < silenceStartIdx ? (this.rng() - this.rng()) * 0.5 : 0;
      const sL = Math.max(-32768, Math.min(32767, Math.round(masterL[i] * 32767 + dL)));
      const sR = Math.max(-32768, Math.min(32767, Math.round(masterR[i] * 32767 + dR)));
      buffer.writeInt16LE(sL, offset);
      buffer.writeInt16LE(sR, offset + 2);
      offset += 4;
    }

    fs.writeFileSync(outputPath, buffer);
    return {
      outputPath,
      bytes: buffer.length,
      durationSec: Number((this.totalSamples / SAMPLE_RATE).toFixed(4)),
      peakDbFS: Number((20 * Math.log10(finalPeak)).toFixed(3)),
      rmsDbFS: Number((20 * Math.log10(Math.sqrt(sumSq / (2 * this.totalSamples)))).toFixed(3)),
    };
  }
}

// ============================================================================
// FILM 01 — BRAND HERO (45.000s · Eb Major: Ebmaj9 -> Cm9 -> Abmaj9 -> Bb13)
// ============================================================================
function renderFilm01() {
  const s = new StudioSession({ durationSec: 45.0, silenceStartSec: 43.8, seed: 0x4b554431 });
  const chords = [
    { bass: 'Eb2', voicing: ['Eb3', 'G3', 'Bb3', 'D4', 'F4'] },   // Ebmaj9
    { bass: 'C2',  voicing: ['C3', 'Eb3', 'G3', 'Bb3', 'D4'] },   // Cm9
    { bass: 'Ab1', voicing: ['Ab2', 'C3', 'Eb3', 'G3', 'Bb3'] },  // Abmaj9
    { bass: 'Bb1', voicing: ['Bb2', 'D3', 'Ab3', 'C4', 'G4'] },   // Bb13
  ];
  const motifs = {
    hook:    [{ step: 0, n: 'Bb4' }, { step: 6, n: 'G4' }, { step: 12, n: 'F4' }],
    montage: [{ step: 0, n: 'G4' }, { step: 3, n: 'Bb4' }, { step: 6, n: 'C5' }, { step: 10, n: 'Bb4' }, { step: 14, n: 'F4' }],
    hero:    [{ step: 0, n: 'Bb4' }, { step: 3, n: 'C5' }, { step: 6, n: 'Eb5' }, { step: 9, n: 'C5' }, { step: 12, n: 'Bb4' }, { step: 14, n: 'G4' }],
    themes:  [{ step: 0, n: 'G4' }, { step: 6, n: 'Bb4' }, { step: 12, n: 'F4' }],
  };

  const grooveStart = 5.0;
  const grooveEnd = 37.0;
  const totalBars = Math.ceil((grooveEnd - grooveStart) / (4 * BEAT_SEC));

  for (let bar = 0; bar < totalBars; bar++) {
    const barStart = grooveStart + bar * 4 * BEAT_SEC;
    if (barStart >= grooveEnd - 0.1) break;
    const chord = chords[bar % 4];
    const mid = barStart + 2 * BEAT_SEC;

    const isHook    = mid < 10.0;
    const isMontage = mid >= 10.0 && mid < 20.0;
    const isHero    = mid >= 20.0 && mid < 30.0;
    const isThemes  = mid >= 30.0;

    s.rhodesChord(barStart, chord.voicing, 4 * BEAT_SEC * 0.94, {
      gain: isHero ? 0.088 : 0.078,
      brightness: isHero ? 1.15 : isMontage ? 1.02 : 0.90,
      tremoloDepth: isHero ? 0.18 : 0.12,
      tremFreq: 2.9,
      roomSend: 0.36,
    });

    for (let step = 0; step < 16; step++) {
      const t = barStart + step * STEP16_SEC + (step % 2 === 1 ? SWING_SEC : 0) + s.randSigned() * 0.0025;
      if (t >= grooveEnd - 0.12) break;
      const vel = 0.92 + s.rng() * 0.16;

      if (!isThemes || t < 35.6) {
        const acc = step === 2 || step === 6 || step === 10 || step === 14;
        s.brushedShaker(t, { gain: (acc ? 0.050 : 0.024) * (isThemes ? 0.7 : 1.0) * vel, pan: step % 2 === 0 ? -0.24 : 0.24, accent: acc });
      }
      if (!isThemes && (step === 0 || step === 8 || (!isHook && (step === 4 || step === 12)))) {
        s.warmKick(t, (step === 0 ? 0.34 : step === 8 ? 0.30 : 0.22) * vel);
      }
      if ((isMontage || isHero) && (step === 3 || step === 6 || step === 11)) {
        s.woodyRimshot(t, { gain: (step === 3 ? 0.092 : 0.068) * vel, pan: step < 8 ? 0.22 : -0.20 });
      }
      if (t < 35.8) {
        if (step === 0) s.logDrum(t, chord.bass, 0.56, { gain: 0.22, punch: isHook ? 0.55 : 0.95 });
        else if (!isHook && step === 6) s.logDrum(t, chord.bass, 0.38, { gain: 0.18, punch: 1.05 });
        else if (isHero && step === 10) s.logDrum(t, bar % 2 === 0 ? 'Bb2' : 'G2', 0.28, { gain: 0.13, punch: 1.15 });
        else if (!isThemes && step === 14) s.logDrum(t, chord.bass, 0.26, { gain: 0.16, punch: 0.90 });
      }
    }

    const motif = isHook ? motifs.hook : isMontage ? motifs.montage : isHero ? motifs.hero : motifs.themes;
    motif.forEach((m, idx) => {
      const t = barStart + m.step * STEP16_SEC + (m.step % 2 === 1 ? SWING_SEC : 0);
      if (t >= 36.2) return;
      s.kalimbaPluck(t, m.n, { gain: (isHero ? 0.14 : 0.12) * (0.92 + s.rng() * 0.16), pan: idx % 2 === 0 ? -0.28 : 0.28, roomSend: 0.36 });
    });
  }
  s.fadeMusicOut(35.8, 37.0);

  // Exact Film 01 Cues
  s.airSwish(0.20, { duration: 0.46, fStart: 170, fPeak: 820, fEnd: 210, gain: 0.28, panStart: -0.35, panEnd: 0.25, whisperNote: 'Eb4', duck: false });
  s.marimbaClick(0.70, 'Eb5', { gain: 0.30, decay: 0.032, pan: -0.22, duck: false });
  s.marimbaClick(0.90, 'G5',  { gain: 0.32, decay: 0.034, pan: 0.0,   duck: false });
  s.marimbaClick(1.10, 'Bb5', { gain: 0.34, decay: 0.036, pan: 0.22,  duck: false });
  s.harpBloom(1.50, ['Eb4', 'G4', 'Bb4', 'D5', 'F5'], { stepSec: 0.072, gain: 0.21, decay: 0.80, dur: 2.3, duck: false });

  s.airSwish(4.88,  { duration: 0.48, fStart: 190, fPeak: 1260, fEnd: 240, gain: 0.30, panStart: -0.45, panEnd: 0.40, whisperNote: 'Bb4' });
  s.airSwish(9.88,  { duration: 0.46, fStart: 200, fPeak: 1420, fEnd: 250, gain: 0.30, panStart: 0.44,  panEnd: -0.44, whisperNote: 'G4' });
  s.airSwish(13.18, { duration: 0.46, fStart: 200, fPeak: 1460, fEnd: 250, gain: 0.30, panStart: -0.44, panEnd: 0.44, whisperNote: 'Ab4' });
  s.airSwish(16.48, { duration: 0.46, fStart: 200, fPeak: 1500, fEnd: 250, gain: 0.30, panStart: 0.44,  panEnd: -0.44, whisperNote: 'Bb4' });

  s.harmonicSwell(19.60, 21.80, ['Eb4', 'G4', 'Bb4', 'D5'], { gain: 0.18 });
  s.marimbaClick(24.50, 'Bb5', { gain: 0.35, decay: 0.034, pan: 0.0 });
  s.marimbaClick(26.80, 'Eb6', { gain: 0.22, decay: 0.026, pan: -0.10 });
  s.harpBloom(26.80, ['Eb4', 'G4', 'Bb4', 'D5', 'F5', 'G5', 'Bb5'], { stepSec: 0.046, gain: 0.23, decay: 0.96, dur: 2.5 });

  s.marimbaClick(30.00, 'G5',  { gain: 0.29, decay: 0.032, pan: -0.22 });
  s.marimbaClick(32.30, 'Bb5', { gain: 0.30, decay: 0.033, pan: 0.0 });
  s.marimbaClick(34.60, 'C6',  { gain: 0.31, decay: 0.035, pan: 0.22 });

  // 37.0s Outro Ebmaj9 Resolve Sting -> silence 43.8-45.0s
  s.rhodesChord(37.00, ['Eb3', 'G3', 'Bb3', 'D4', 'F4'], 5.8, { gain: 0.068, brightness: 0.92, tremoloDepth: 0.12, roomSend: 0.45, strumSec: 0.026, targetBus: 'foley' });
  s.harpBloom(37.00, ['Eb3', 'Bb3', 'D4', 'F4', 'G4', 'Bb4', 'D5', 'Eb5'], { stepSec: 0.072, gain: 0.22, decay: 1.55, dur: 5.8, duck: false, roomSend: 0.65 });

  return s.masterAndWrite(path.join(__dirname, 'film-01-brand-hero/kudi-film01-brand-hero.wav'));
}

// ============================================================================
// FILM 02 — TWO WAYS TO SEND (45.000s · C Major: Cmaj9 -> Am9 -> Fmaj9 -> G13)
// ============================================================================
function renderFilm02() {
  const s = new StudioSession({ durationSec: 45.0, silenceStartSec: 43.8, seed: 0x4b554432 });
  const chords = [
    { bass: 'C2', voicing: ['C3', 'E3', 'G3', 'B3', 'D4'] },  // Cmaj9
    { bass: 'A1', voicing: ['A2', 'C3', 'E3', 'G3', 'B3'] },  // Am9
    { bass: 'F1', voicing: ['F2', 'A2', 'C3', 'E3', 'G3'] },  // Fmaj9
    { bass: 'G1', voicing: ['G2', 'B2', 'F3', 'A3', 'E4'] },  // G13
  ];
  const cryptoMotif = [
    { step: 0, n: 'E5' }, { step: 2, n: 'G5' }, { step: 5, n: 'A5' },
    { step: 8, n: 'G5' }, { step: 11, n: 'E5' }, { step: 14, n: 'D5' },
  ];
  const fiatMotif = [
    { step: 0, n: 'C5' }, { step: 6, n: 'E5' }, { step: 10, n: 'D5' }, { step: 14, n: 'A4' },
  ];

  const grooveStart = 3.0;
  const grooveEnd = 40.0;
  const totalBars = Math.ceil((grooveEnd - grooveStart) / (4 * BEAT_SEC));

  for (let bar = 0; bar < totalBars; bar++) {
    const barStart = grooveStart + bar * 4 * BEAT_SEC;
    if (barStart >= grooveEnd - 0.1) break;
    const chord = chords[bar % 4];
    const mid = barStart + 2 * BEAT_SEC;
    const isCryptoAct = mid < 22.0; // Act 1: crisp marimba + light shaker; Act 2: deeper Rhodes + log-drum pocket

    // Rhodes: airy/light in Act 1, deeper & fuller in Act 2
    s.rhodesChord(barStart, chord.voicing, 4 * BEAT_SEC * 0.92, {
      gain: isCryptoAct ? 0.064 : 0.092,
      brightness: isCryptoAct ? 1.12 : 0.94,
      tremoloDepth: isCryptoAct ? 0.10 : 0.18,
      tremFreq: 3.4,
      roomSend: 0.34,
    });
    if (!isCryptoAct && barStart + 10 * STEP16_SEC < 38.6) {
      s.rhodesChord(barStart + 10 * STEP16_SEC + SWING_SEC * 0.5, chord.voicing.slice(1), 0.44, {
        gain: 0.044, brightness: 0.96, tremoloDepth: 0.10, roomSend: 0.36, strumSec: 0.010,
      });
    }

    for (let step = 0; step < 16; step++) {
      const t = barStart + step * STEP16_SEC + (step % 2 === 1 ? SWING_SEC : 0) + s.randSigned() * 0.0025;
      if (t >= grooveEnd - 0.12) break;
      const vel = 0.92 + s.rng() * 0.16;

      // Soft brushed shaker throughout
      const acc = step === 2 || step === 6 || step === 10 || step === 14;
      s.brushedShaker(t, { gain: (acc ? 0.052 : 0.025) * vel, pan: step % 2 === 0 ? -0.22 : 0.22, accent: acc });

      if (isCryptoAct) {
        // Act 1 (Send Crypto): lighter kick on 0 & 8, crisp woody rimshot
        if (step === 0 || step === 8) s.warmKick(t, 0.26 * vel);
        if (step === 3 || step === 6 || step === 11 || step === 14) {
          s.woodyRimshot(t, { gain: (step === 3 || step === 11 ? 0.095 : 0.062) * vel, pan: step < 8 ? 0.24 : -0.22 });
        }
        if (step === 0) s.logDrum(t, chord.bass, 0.45, { gain: 0.16, punch: 0.55 });
      } else {
        // Act 2 (Send Fiat): deeper warm kick + rich Amapiano log-drum pocket
        if (step === 0 || step === 4 || step === 8 || step === 12) {
          s.warmKick(t, (step === 0 ? 0.36 : step === 8 ? 0.32 : 0.24) * vel);
        }
        if (step === 3 || step === 11) {
          s.woodyRimshot(t, { gain: 0.088 * vel, pan: step === 3 ? 0.20 : -0.20 });
        }
        if (t < 38.6) {
          if (step === 0) s.logDrum(t, chord.bass, 0.54, { gain: 0.25, punch: 1.05 });
          else if (step === 6) s.logDrum(t, chord.bass, 0.38, { gain: 0.21, punch: 1.20 });
          else if (step === 10) s.logDrum(t, bar % 2 === 0 ? 'G2' : 'E2', 0.30, { gain: 0.15, punch: 1.25 });
          else if (step === 14) s.logDrum(t, chord.bass, 0.28, { gain: 0.19, punch: 0.95 });
        }
      }
    }

    const motif = isCryptoAct ? cryptoMotif : fiatMotif;
    motif.forEach((m, idx) => {
      const t = barStart + m.step * STEP16_SEC + (m.step % 2 === 1 ? SWING_SEC : 0);
      if (t >= 39.0) return;
      s.kalimbaPluck(t, m.n, {
        gain: (isCryptoAct ? 0.148 : 0.118) * (0.92 + s.rng() * 0.16),
        pan: idx % 2 === 0 ? -0.30 : 0.30,
        roomSend: 0.35,
        woodiness: isCryptoAct ? 1.15 : 0.92,
      });
    });
  }
  s.fadeMusicOut(38.8, 40.0);

  // Exact Film 02 Cues
  s.airSwish(0.20, { duration: 0.44, fStart: 180, fPeak: 900, fEnd: 220, gain: 0.28, panStart: -0.35, panEnd: 0.25, whisperNote: 'C5', duck: false });
  s.harpBloom(1.00, ['C5', 'E5', 'G5', 'B5', 'D6'], { stepSec: 0.062, gain: 0.20, decay: 0.72, dur: 1.9, duck: false });

  s.airSwish(2.88, { duration: 0.44, fStart: 200, fPeak: 1380, fEnd: 260, gain: 0.28, panStart: -0.40, panEnd: 0.40, whisperNote: 'G4' });
  s.harpBloom(11.50, ['G5', 'C6'], { stepSec: 0.065, gain: 0.19, decay: 0.58, dur: 1.5 });
  s.marimbaClick(15.50, 'A5', { gain: 0.34, decay: 0.030, pan: 0.0 });
  s.marimbaClick(18.50, 'C6', { gain: 0.22, decay: 0.026, pan: -0.10 });
  s.harpBloom(18.50, ['C5', 'E5', 'G5', 'B5', 'D6', 'E6'], { stepSec: 0.044, gain: 0.22, decay: 0.88, dur: 2.3 });

  // 22.0s Warm low-pass match-cut swish into Send Fiat
  s.airSwish(21.86, { duration: 0.54, fStart: 160, fPeak: 960, fEnd: 190, gain: 0.34, panStart: 0.48, panEnd: -0.48, whisperNote: 'C4' });
  s.marimbaClick(29.50, 'G5', { gain: 0.34, decay: 0.034, pan: 0.0 });
  s.harpBloom(32.50, ['E5', 'G5', 'B5'], { stepSec: 0.052, gain: 0.19, decay: 0.60, dur: 1.5 });
  s.harpBloom(35.00, ['G5', 'C6'], { stepSec: 0.060, gain: 0.19, decay: 0.56, dur: 1.4 });
  s.marimbaClick(37.20, 'A5', { gain: 0.32, decay: 0.028, pan: -0.08 });
  s.harpBloom(37.28, ['C4', 'E4', 'G4', 'B4', 'D5', 'G5'], { stepSec: 0.044, gain: 0.23, decay: 0.92, dur: 2.3 });

  // 40.0s Outro Cmaj9 Sting -> silence 43.8-45.0s
  s.rhodesChord(40.00, ['C3', 'E3', 'G3', 'B3', 'D4'], 3.5, { gain: 0.068, brightness: 0.94, tremoloDepth: 0.14, roomSend: 0.45, strumSec: 0.024, targetBus: 'foley' });
  s.harpBloom(40.00, ['C4', 'G4', 'B4', 'D5', 'E5', 'G5', 'C6'], { stepSec: 0.062, gain: 0.22, decay: 1.15, dur: 3.5, duck: false, roomSend: 0.64 });

  return s.masterAndWrite(path.join(__dirname, 'film-02-two-ways-to-send/kudi-film02-two-ways-to-send.wav'));
}

// ============================================================================
// FILM 03 — INSIDE KUDI (35.000s · G Major: Gmaj9 -> Em9 -> Cmaj9 -> D13)
// ============================================================================
function renderFilm03() {
  const s = new StudioSession({ durationSec: 35.0, silenceStartSec: 33.8, seed: 0x4b554433 });
  const chords = [
    { bass: 'G2', voicing: ['G3', 'B3', 'D4', 'F#4', 'A4'] },  // Gmaj9
    { bass: 'E2', voicing: ['E3', 'G3', 'B3', 'D4', 'F#4'] },  // Em9
    { bass: 'C2', voicing: ['C3', 'E3', 'G3', 'B3', 'D4'] },   // Cmaj9
    { bass: 'D2', voicing: ['D3', 'F#3', 'C4', 'E4', 'B4'] },  // D13
  ];
  const ratesMotif = [
    { step: 0, n: 'D5' }, { step: 8, n: 'B4' },
  ];
  const chainsMotif = [
    { step: 0, n: 'B4' }, { step: 3, n: 'D5' }, { step: 6, n: 'E5' },
    { step: 9, n: 'G5' }, { step: 11, n: 'E5' }, { step: 14, n: 'D5' },
  ];
  const themeMotif = [
    { step: 0, n: 'D5' }, { step: 6, n: 'G5' }, { step: 10, n: 'E5' }, { step: 14, n: 'B4' },
  ];
  const securityMotif = [
    { step: 0, n: 'B4' }, { step: 8, n: 'A4' },
  ];

  const grooveStart = 3.0;
  const grooveEnd = 31.0;
  const totalBars = Math.ceil((grooveEnd - grooveStart) / (4 * BEAT_SEC));

  for (let bar = 0; bar < totalBars; bar++) {
    const barStart = grooveStart + bar * 4 * BEAT_SEC;
    if (barStart >= grooveEnd - 0.1) break;
    const chord = chords[bar % 4];
    const mid = barStart + 2 * BEAT_SEC;

    const isRates    = mid < 10.0;
    const isChains   = mid >= 10.0 && mid < 17.0;
    const isAppear   = mid >= 17.0 && mid < 26.0;
    const isSecurity = mid >= 26.0;

    s.rhodesChord(barStart, chord.voicing, 4 * BEAT_SEC * 0.95, {
      gain: isSecurity ? 0.072 : 0.082,
      brightness: isChains ? 1.14 : isAppear ? 1.06 : 0.90,
      tremoloDepth: isAppear ? 0.17 : 0.12,
      tremFreq: 2.8,
      roomSend: 0.38,
    });

    for (let step = 0; step < 16; step++) {
      const t = barStart + step * STEP16_SEC + (step % 2 === 1 ? SWING_SEC : 0) + s.randSigned() * 0.0025;
      if (t >= grooveEnd - 0.12) break;
      const vel = 0.92 + s.rng() * 0.16;

      // Calm brushed shaker across the whole tour
      const acc = step === 2 || step === 6 || step === 10 || step === 14;
      s.brushedShaker(t, { gain: (acc ? 0.046 : 0.022) * (isSecurity ? 0.65 : 1.0) * vel, pan: step % 2 === 0 ? -0.24 : 0.24, accent: acc });

      if ((isChains || isAppear) && (step === 0 || step === 8)) {
        s.warmKick(t, (step === 0 ? 0.30 : 0.25) * vel);
      }
      if (isChains && (step === 3 || step === 6 || step === 11)) {
        s.woodyRimshot(t, { gain: 0.078 * vel, pan: step < 8 ? 0.22 : -0.20 });
      }
      if (t < 29.8) {
        if (step === 0) s.logDrum(t, chord.bass, 0.55, { gain: isSecurity ? 0.15 : 0.20, punch: isChains ? 0.95 : 0.55 });
        else if ((isChains || isAppear) && step === 6) s.logDrum(t, chord.bass, 0.36, { gain: 0.16, punch: 0.95 });
        else if (isChains && step === 14) s.logDrum(t, chord.bass, 0.28, { gain: 0.14, punch: 0.85 });
      }
    }

    const motif = isRates ? ratesMotif : isChains ? chainsMotif : isAppear ? themeMotif : securityMotif;
    motif.forEach((m, idx) => {
      const t = barStart + m.step * STEP16_SEC + (m.step % 2 === 1 ? SWING_SEC : 0);
      if (t >= 30.2) return;
      s.kalimbaPluck(t, m.n, {
        gain: (isChains ? 0.145 : isAppear ? 0.128 : 0.105) * (0.92 + s.rng() * 0.16),
        pan: idx % 2 === 0 ? -0.28 : 0.28,
        roomSend: 0.38,
      });
    });
  }
  s.fadeMusicOut(29.8, 31.0);

  // Exact Film 03 Cues
  s.airSwish(0.20, { duration: 0.44, fStart: 180, fPeak: 880, fEnd: 220, gain: 0.27, panStart: -0.35, panEnd: 0.25, whisperNote: 'G4', duck: false });
  s.harpBloom(1.00, ['G4', 'B4', 'D5', 'F#5', 'A5'], { stepSec: 0.062, gain: 0.20, decay: 0.72, dur: 1.9, duck: false });

  s.airSwish(2.88,  { duration: 0.44, fStart: 190, fPeak: 1200, fEnd: 240, gain: 0.26, panStart: -0.38, panEnd: 0.38, whisperNote: 'D5' });
  s.airSwish(9.88,  { duration: 0.48, fStart: 200, fPeak: 1460, fEnd: 260, gain: 0.29, panStart: 0.42,  panEnd: -0.42, whisperNote: 'G5' });
  s.airSwish(16.88, { duration: 0.50, fStart: 190, fPeak: 1380, fEnd: 240, gain: 0.28, panStart: -0.44, panEnd: 0.44, whisperNote: 'B4' });

  // 19.8s (Emerald Dark) & 22.8s (Indigo Light) soft theme chimes
  s.marimbaClick(19.80, 'B5', { gain: 0.24, decay: 0.032, pan: -0.14 });
  s.harpBloom(19.82, ['B5', 'D6'], { stepSec: 0.058, gain: 0.20, decay: 0.65, dur: 1.6 });

  s.marimbaClick(22.80, 'D6', { gain: 0.24, decay: 0.032, pan: 0.14 });
  s.harpBloom(22.82, ['D6', 'F#6', 'G6'], { stepSec: 0.055, gain: 0.20, decay: 0.70, dur: 1.7 });

  s.airSwish(25.88, { duration: 0.48, fStart: 180, fPeak: 1120, fEnd: 210, gain: 0.26, panStart: 0.40, panEnd: -0.40, whisperNote: 'E4' });

  // 31.0s Outro Gmaj9 Sting -> silence 33.8-35.0s
  s.rhodesChord(31.00, ['G3', 'B3', 'D4', 'F#4', 'A4'], 2.6, { gain: 0.068, brightness: 0.92, tremoloDepth: 0.12, roomSend: 0.45, strumSec: 0.022, targetBus: 'foley' });
  s.harpBloom(31.00, ['G4', 'D5', 'F#5', 'A5', 'B5', 'D6'], { stepSec: 0.056, gain: 0.22, decay: 0.92, dur: 2.6, duck: false, roomSend: 0.62 });

  return s.masterAndWrite(path.join(__dirname, 'film-03-inside-kudi/kudi-film03-inside-kudi.wav'));
}

// ============================================================================
// RUN ALL 3 FILMS
// ============================================================================
const t0 = Date.now();
const results = [renderFilm01(), renderFilm02(), renderFilm03()];
console.log(JSON.stringify({ totalRenderMs: Date.now() - t0, films: results }, null, 2));
