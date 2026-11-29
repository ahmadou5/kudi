#!/usr/bin/env node
/**
 * KUDI 30-Second Launch Film — Studio Audio Stem Synthesizer
 * Generates a deterministic 30.00s, 48kHz, 16-bit Stereo WAV stem
 * synchronized to the 108 BPM (0.5556s/beat) KUDI launch film storyboard.
 *
 * Output: /home/ahmadou/metropolis/brand-studio/motion-video-v2/kudi-launch-audio-stem.wav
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
const DURATION_SEC = 30.0;
const TOTAL_SAMPLES = Math.round(SAMPLE_RATE * DURATION_SEC); // 1,440,000 samples exact
const BPM = 108;
const BEAT_SEC = 60 / BPM; // 0.5555555555555556 s
const TARGET_PEAK_DBFS = -1.5;
const TARGET_PEAK_LINEAR = Math.pow(10, TARGET_PEAK_DBFS / 20); // ~0.841395
const SILENCE_START_SEC = 29.4;

const OUTPUT_PATH = path.join(__dirname, 'kudi-launch-audio-stem.wav');

// ============================================================================
// 2. DETERMINISTIC PRNG (Mulberry32)
// ============================================================================
function createRng(seed = 0x4b554449) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(0x4b554449); // "KUDI"
const randSigned = () => rng() * 2 - 1;

// ============================================================================
// 3. MUSICAL PITCH & NOTE HELPERS (D Major)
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
// 4. STEREO BUSES & DUCKING ENVELOPE
// ============================================================================
const musicL = new Float64Array(TOTAL_SAMPLES);
const musicR = new Float64Array(TOTAL_SAMPLES);
const musicVerbL = new Float64Array(TOTAL_SAMPLES);
const musicVerbR = new Float64Array(TOTAL_SAMPLES);

const sfxL = new Float64Array(TOTAL_SAMPLES);
const sfxR = new Float64Array(TOTAL_SAMPLES);
const sfxVerbL = new Float64Array(TOTAL_SAMPLES);
const sfxVerbR = new Float64Array(TOTAL_SAMPLES);

// Stores desired ducking in dB (0 = no duck, negative values = reduction)
const duckDbTarget = new Float64Array(TOTAL_SAMPLES);

function registerDuck(startSec, durationSec, depthDb = -5.0) {
  const i0 = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const i1 = Math.min(TOTAL_SAMPLES, Math.ceil((startSec + durationSec) * SAMPLE_RATE));
  for (let i = i0; i < i1; i++) {
    if (depthDb < duckDbTarget[i]) {
      duckDbTarget[i] = depthDb;
    }
  }
}

function panGains(pan) {
  // Equal-power panning: pan in [-1, 1]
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
// 5. DSP FILTERS & REVERB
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
 * Silky stereo algorithmic reverb (4 damped comb filters + 2 allpass per channel)
 */
function applyStereoReverb(inL, inR, { decay = 0.76, damp = 0.42 } = {}) {
  const outL = new Float64Array(inL.length);
  const outR = new Float64Array(inR.length);

  // Prime-ish delay lengths at 48kHz (~28ms to ~44ms), offset slightly L vs R
  const combDelaysL = [1357, 1543, 1789, 2027];
  const combDelaysR = [1381, 1571, 1811, 2053];
  const apDelaysL = [241, 557];
  const apDelaysR = [263, 577];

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
        const v = sig + bufOut * 0.5;
        ap.buf[ap.idx] = v;
        sig = bufOut - v * 0.5;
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
// 6. MUSIC BED SYNTHESIS INSTRUMENTS (108 BPM, D Major)
// ============================================================================

/** Soft muted modern fintech kick */
function synthKick(startSec, gain = 0.42) {
  const dur = 0.32;
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const clickLp = new Biquad();
  clickLp.setLowpass(750, 0.707);
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 46 + 88 * Math.exp(-t / 0.022);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.0025)) * Math.exp(-t / 0.095);
    const body = Math.sin(phase) * env;
    const click = clickLp.process(randSigned()) * Math.exp(-t / 0.004) * 0.14;
    const s = Math.tanh((body + click) * 1.25) * gain;
    addSample(musicL, musicR, startIdx + i, s, s);
  }
}

/** Crisp subtle hi-hat / shaker tick */
function synthHat(startSec, gain = 0.075, decay = 0.024, pan = 0.0) {
  const dur = decay * 6;
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const hp = new Biquad();
  hp.setHighpass(7800, 0.9);
  const lp = new Biquad();
  lp.setLowpass(13500, 0.707);
  const [gL, gR] = panGains(pan);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.0012)) * Math.exp(-t / decay);
    const noise = lp.process(hp.process(randSigned()));
    const s = noise * env * gain;
    addSample(musicL, musicR, startIdx + i, s * gL, s * gR);
  }
}

/** Warm marimba / Rhodes pentatonic pluck */
function synthMarimbaRhodes(startSec, freq, gain = 0.16, dur = 0.65, pan = 0.0, verbSend = 0.28) {
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const [gL, gR] = panGains(pan);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const atk = 1 - Math.exp(-t / 0.003);
    const bodyEnv = Math.exp(-t / 0.24);
    const h2Env = Math.exp(-t / 0.14);
    const malletEnv = Math.exp(-t / 0.018);

    // Subtle stereo chorus warmth
    const sL = atk * (
      Math.sin(2 * Math.PI * freq * t) * bodyEnv * 0.76 +
      Math.sin(2 * Math.PI * freq * 2.0 * t + 0.1) * h2Env * 0.19 +
      Math.sin(2 * Math.PI * freq * 4.0 * t) * malletEnv * 0.09
    );
    const sR = atk * (
      Math.sin(2 * Math.PI * (freq * 1.0012) * t + 0.04) * bodyEnv * 0.76 +
      Math.sin(2 * Math.PI * (freq * 2.001) * t + 0.15) * h2Env * 0.19 +
      Math.sin(2 * Math.PI * freq * 4.0 * t) * malletEnv * 0.09
    );

    const outL = sL * gain * gL;
    const outR = sR * gain * gR;
    addSample(musicL, musicR, startIdx + i, outL, outR);
    addSample(musicVerbL, musicVerbR, startIdx + i, outL * verbSend, outR * verbSend);
  }
}

/** Smooth sine + warm filtered triangle sub-bass note */
function synthSubBass(startSec, freq, dur, gain = 0.24) {
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const lp = new Biquad();
  lp.setLowpass(240, 0.707);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const atk = Math.min(1, t / 0.016);
    const rel = t > dur - 0.065 ? Math.max(0, (dur - t) / 0.065) : 1;
    const env = atk * rel * (0.82 + 0.18 * Math.exp(-t / 0.25));

    // Triangle wave for warm low harmonics
    const p = (freq * t) % 1;
    const tri = 4 * Math.abs(p - 0.5) - 1;
    const sine = Math.sin(2 * Math.PI * freq * t);
    // Subtle 2nd harmonic for laptop/phone speaker clarity
    const h2 = Math.sin(2 * Math.PI * freq * 2 * t) * 0.16;

    const sig = (sine * 0.76 + lp.process(tri) * 0.24 + h2) * env * gain;
    addSample(musicL, musicR, startIdx + i, sig, sig);
  }
}

/** Soft warm Dmaj9 background pad for harmonic glue */
function renderWarmPad(startSec, endSec, gain = 0.055) {
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const endIdx = Math.floor(endSec * SAMPLE_RATE);
  const totalN = endIdx - startIdx;
  const freqs = [noteFreq('D3'), noteFreq('F#3'), noteFreq('A3'), noteFreq('E4')];
  const lpL = new Biquad();
  const lpR = new Biquad();
  lpL.setLowpass(620, 0.707);
  lpR.setLowpass(620, 0.707);

  for (let i = 0; i < totalN; i++) {
    const t = i / SAMPLE_RATE;
    const fadeIn = Math.min(1, t / 1.4);
    const fadeOut = Math.min(1, (totalN - i) / (1.2 * SAMPLE_RATE));
    const breath = 0.88 + 0.12 * Math.sin(2 * Math.PI * 0.22 * t);
    const env = fadeIn * fadeOut * breath;

    let vL = 0;
    let vR = 0;
    for (let k = 0; k < freqs.length; k++) {
      const f = freqs[k];
      const detune = (k % 2 === 0 ? 1 : -1) * 0.0022;
      vL += Math.sin(2 * Math.PI * f * (1 + detune) * t) * 0.25;
      vR += Math.sin(2 * Math.PI * f * (1 - detune) * t + 0.5) * 0.25;
    }
    addSample(
      musicL,
      musicR,
      startIdx + i,
      lpL.process(vL) * env * gain,
      lpR.process(vR) * env * gain
    );
  }
}

// ============================================================================
// 7. BUILD THE 108 BPM MUSIC BED (3.00s – 26.50s)
// ============================================================================
function buildMusicBed() {
  const grooveStart = 3.0;
  const grooveFadeStart = 25.4;
  const grooveEnd = 26.5;

  // Warm pad bed
  renderWarmPad(grooveStart, grooveEnd, 0.052);

  // Bass progression per bar (4 beats = 2.222s): D2 -> B1 -> G2 -> A1
  const bassProgression = ['D2', 'B1', 'G2', 'A1'];
  // D Major pentatonic arpeggio palette: D4, E4, F#4, A4, B4, D5
  const arpPatterns = [
    ['D4', 'F#4', 'A4', null, 'B4', 'A4', 'F#4', 'E4'],
    ['D4', 'A4', 'B4', 'D5', null, 'A4', 'F#4', 'E4'],
    ['E4', 'F#4', 'A4', null, 'D5', 'B4', 'A4', 'F#4'],
    ['D4', 'F#4', 'A4', 'B4', 'D5', null, 'A4', 'F#4'],
  ];

  const totalBeats = Math.ceil((grooveEnd - grooveStart) / BEAT_SEC);

  for (let b = 0; b < totalBeats; b++) {
    const beatTime = grooveStart + b * BEAT_SEC;
    if (beatTime >= grooveEnd - 0.15) break;

    const barIdx = Math.floor(b / 4);
    const beatInBar = b % 4;
    const isOutroFade = beatTime >= grooveFadeStart;
    const sectionGain = isOutroFade
      ? Math.max(0, 1 - (beatTime - grooveFadeStart) / (grooveEnd - grooveFadeStart))
      : 1.0;

    // 1. Soft muted kick on beats 1 & 3 (stop kicks after 25.2s for clean outro resolution)
    if ((beatInBar === 0 || beatInBar === 2) && beatTime < 25.25) {
      const kickAccent = beatInBar === 0 ? 0.40 : 0.34;
      synthKick(beatTime, kickAccent * sectionGain);
    }

    // 2. Crisp hi-hat / shaker ticks on off-beats + soft ghost 16th
    if (beatTime + 0.5 * BEAT_SEC < 25.6) {
      const hatPan = b % 2 === 0 ? -0.18 : 0.18;
      synthHat(beatTime + 0.5 * BEAT_SEC, 0.068 * sectionGain, 0.022, hatPan);
    }
    if (beatTime + 0.75 * BEAT_SEC < 25.3 && beatInBar % 2 === 1) {
      synthHat(beatTime + 0.75 * BEAT_SEC, 0.032 * sectionGain, 0.013, -0.12);
    }

    // 3. Marimba / Rhodes pentatonic arpeggio (8th-note grid)
    const pat = arpPatterns[barIdx % arpPatterns.length];
    for (let sub = 0; sub < 2; sub++) {
      const stepIdx = beatInBar * 2 + sub;
      const noteName = pat[stepIdx];
      const noteTime = beatTime + sub * 0.5 * BEAT_SEC;
      if (noteName && noteTime < 25.85) {
        const freq = noteFreq(noteName);
        // Gentle pan spread across pitch range
        const pan = Math.max(-0.38, Math.min(0.38, ((freq - 420) / 220) * 0.35));
        const vel = (sub === 0 ? 0.145 : 0.11) * sectionGain;
        synthMarimbaRhodes(noteTime, freq, vel, 0.62, pan, 0.30);
      }
    }

    // 4. Smooth sub-bass groove (bar root on beat 1, syncopated pulse on 2.5 and 4)
    const bassNote = bassProgression[barIdx % bassProgression.length];
    const bassFreq = noteFreq(bassNote);
    if (beatInBar === 0 && beatTime < 25.4) {
      synthSubBass(beatTime, bassFreq, BEAT_SEC * 1.45, 0.23 * sectionGain);
    } else if (beatInBar === 1 && beatTime + 0.5 * BEAT_SEC < 25.4) {
      synthSubBass(beatTime + 0.5 * BEAT_SEC, bassFreq, BEAT_SEC * 1.35, 0.19 * sectionGain);
    } else if (beatInBar === 3 && beatTime < 25.4) {
      // Gentle passing fifth/octave lead-in on beat 4
      const leadFreq = barIdx % 2 === 1 ? noteFreq('A1') : bassFreq;
      synthSubBass(beatTime, leadFreq, BEAT_SEC * 0.85, 0.17 * sectionGain);
    }
  }

  // Smooth fade-out envelope on music bus from 25.5s -> 26.5s so zero tail lingers into the outro sting
  const f0 = Math.floor(25.5 * SAMPLE_RATE);
  const f1 = Math.floor(26.5 * SAMPLE_RATE);
  for (let i = f0; i < TOTAL_SAMPLES; i++) {
    const g = i < f1 ? 0.5 * (1 + Math.cos(Math.PI * ((i - f0) / (f1 - f0)))) : 0;
    musicL[i] *= g;
    musicR[i] *= g;
    musicVerbL[i] *= g;
    musicVerbR[i] *= g;
  }
}

// ============================================================================
// 8. UI SFX, WHOOSHES, CHIMES & RISER SYNTHESIS
// ============================================================================

/** Filtered whoosh with smooth frequency sweep and stereo movement */
function synthWhoosh(startSec, {
  duration = 0.42,
  fStart = 180,
  fPeak = 1100,
  fEnd = 240,
  peakPos = 0.48,
  q = 1.6,
  gain = 0.34,
  panStart = -0.35,
  panEnd = 0.35,
  subPunch = false,
  tonalHz = 0,
  verbSend = 0.18,
  duck = true,
} = {}) {
  const n = Math.floor(duration * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const bp = new Biquad();
  const lp = new Biquad();
  lp.setLowpass(3200, 0.707);

  if (duck) {
    registerDuck(Math.max(0, startSec - 0.02), duration + 0.06, -5.0);
  }

  let subPhase = 0;
  let tonalPhase = 0;

  for (let i = 0; i < n; i++) {
    const u = i / n; // 0..1
    const t = i / SAMPLE_RATE;

    // Smooth bell envelope peaking at peakPos
    const env = u < peakPos
      ? Math.pow(Math.sin((u / peakPos) * (Math.PI / 2)), 1.5)
      : Math.pow(Math.cos(((u - peakPos) / (1 - peakPos)) * (Math.PI / 2)), 1.8);

    // Smooth frequency sweep
    const freq = u < peakPos
      ? fStart + (fPeak - fStart) * (u / peakPos)
      : fPeak + (fEnd - fPeak) * ((u - peakPos) / (1 - peakPos));

    // Update filter every 8 samples for smooth zipper-free sweep
    if ((i & 7) === 0) {
      bp.setBandpass(freq, q);
    }

    const noise = lp.process(bp.process(randSigned())) * env * gain;

    let extra = 0;
    if (subPunch) {
      const peakT = peakPos * duration;
      const dt = t - peakT;
      if (dt >= 0 && dt < 0.16) {
        const subF = 44 + 62 * Math.exp(-dt / 0.025);
        subPhase += (2 * Math.PI * subF) / SAMPLE_RATE;
        const subEnv = (1 - Math.exp(-dt / 0.003)) * Math.exp(-dt / 0.065);
        extra += Math.sin(subPhase) * subEnv * (gain * 0.72);
      }
    }

    if (tonalHz > 0) {
      const tf = tonalHz * (0.94 + 0.12 * u);
      tonalPhase += (2 * Math.PI * tf) / SAMPLE_RATE;
      extra += Math.sin(tonalPhase) * env * (gain * 0.14);
    }

    const pan = panStart + (panEnd - panStart) * u;
    const [gL, gR] = panGains(pan);
    const sig = noise + extra;

    addSample(sfxL, sfxR, startIdx + i, sig * gL, sig * gR);
    if (verbSend > 0) {
      addSample(sfxVerbL, sfxVerbR, startIdx + i, sig * gL * verbSend, sig * gR * verbSend);
    }
  }
}

/** High-Q damped tactile wooden/glass UI snap-tap */
function synthTactileTap(startSec, {
  freq = 860,
  gain = 0.34,
  decay = 0.024,
  pan = 0.0,
  duck = true,
  duckDepth = -5.0,
  verbSend = 0.08,
} = {}) {
  const dur = Math.max(0.06, decay * 6);
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const [gL, gR] = panGains(pan);
  const clickBp = new Biquad();
  clickBp.setBandpass(freq * 2.6, 2.2);

  if (duck) {
    registerDuck(Math.max(0, startSec - 0.01), 0.14, duckDepth);
  }

  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    // Slight downward pitch chirp gives that organic damped wood/glass pop
    const f = freq * (1 + 0.22 * Math.exp(-t / 0.0032));
    phase += (2 * Math.PI * f) / SAMPLE_RATE;

    const env = (1 - Math.exp(-t / 0.0008)) * Math.exp(-t / decay);
    const tone = Math.sin(phase) * env;
    const h2 = Math.sin(phase * 2.42) * Math.exp(-t / (decay * 0.32)) * 0.24;
    const click = clickBp.process(randSigned()) * Math.exp(-t / 0.0022) * 0.22;

    const s = (tone + h2 + click) * gain;
    addSample(sfxL, sfxR, startIdx + i, s * gL, s * gR);
    if (verbSend > 0) {
      addSample(sfxVerbL, sfxVerbR, startIdx + i, s * gL * verbSend, s * gR * verbSend);
    }
  }
}

/** Optimistic harmonic chime note with gentle stereo shimmer */
function synthChimeNote(startSec, freq, {
  gain = 0.26,
  dur = 1.6,
  decay = 0.55,
  pan = 0.0,
  shimmer = 0.0018,
  verbSend = 0.55,
  duck = true,
} = {}) {
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const [gL, gR] = panGains(pan);

  if (duck) {
    registerDuck(Math.max(0, startSec - 0.015), Math.min(0.45, decay * 0.7), -5.0);
  }

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const atk = 1 - Math.exp(-t / 0.0045);
    const e1 = Math.exp(-t / decay);
    const e2 = Math.exp(-t / (decay * 0.52));
    const e3 = Math.exp(-t / (decay * 0.24));
    const tailFade = t > dur - 0.12 ? Math.max(0, (dur - t) / 0.12) : 1;

    const vL = atk * tailFade * (
      Math.sin(2 * Math.PI * freq * (1 - shimmer) * t) * e1 * 0.70 +
      Math.sin(2 * Math.PI * freq * 2.0 * (1 + shimmer * 0.5) * t + 0.1) * e2 * 0.22 +
      Math.sin(2 * Math.PI * freq * 3.0 * t) * e3 * 0.08
    );
    const vR = atk * tailFade * (
      Math.sin(2 * Math.PI * freq * (1 + shimmer) * t + 0.06) * e1 * 0.70 +
      Math.sin(2 * Math.PI * freq * 2.0 * (1 - shimmer * 0.5) * t + 0.2) * e2 * 0.22 +
      Math.sin(2 * Math.PI * freq * 3.0 * t + 0.1) * e3 * 0.08
    );

    const outL = vL * gain * gL;
    const outR = vR * gain * gR;
    addSample(sfxL, sfxR, startIdx + i, outL, outR);
    addSample(sfxVerbL, sfxVerbR, startIdx + i, outL * verbSend, outR * verbSend);
  }
}

/** Subtle harmonic riser building into the outro (23.50s – 25.50s) */
function synthHarmonicRiser(startSec, endSec, gain = 0.22) {
  const dur = endSec - startSec;
  const n = Math.floor(dur * SAMPLE_RATE);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const bp = new Biquad();
  const baseFreqs = [noteFreq('D4'), noteFreq('A4'), noteFreq('D5'), noteFreq('F#5')];
  const phasesL = new Float64Array(baseFreqs.length);
  const phasesR = new Float64Array(baseFreqs.length);

  for (let i = 0; i < n; i++) {
    const u = i / n; // 0..1
    const env = Math.pow(u, 2.0) * (u > 0.92 ? (1 - u) / 0.08 : 1);

    if ((i & 7) === 0) {
      bp.setBandpass(280 + 2600 * Math.pow(u, 1.7), 1.8);
    }

    const air = bp.process(randSigned()) * env * 0.55;
    let hL = 0;
    let hR = 0;
    const pitchLift = 1 + 0.025 * Math.pow(u, 2.4); // subtle tension lift

    for (let k = 0; k < baseFreqs.length; k++) {
      const f = baseFreqs[k] * pitchLift;
      phasesL[k] += (2 * Math.PI * f * (1 - 0.002)) / SAMPLE_RATE;
      phasesR[k] += (2 * Math.PI * f * (1 + 0.002)) / SAMPLE_RATE;
      hL += Math.sin(phasesL[k]) * 0.22;
      hR += Math.sin(phasesR[k]) * 0.22;
    }

    const sL = (air + hL * env * 0.75) * gain;
    const sR = (air + hR * env * 0.75) * gain;
    addSample(sfxL, sfxR, startIdx + i, sL, sR);
    addSample(sfxVerbL, sfxVerbR, startIdx + i, sL * 0.55, sR * 0.55);
  }
}

// ============================================================================
// 9. SEQUENCE ALL BEAT-ALIGNED SFX & TRANSITIONS
// ============================================================================
function buildSfxTimeline() {
  // 0.15s: Soft low filtered whoosh as symbol pieces enter
  synthWhoosh(0.15, {
    duration: 0.44,
    fStart: 150,
    fPeak: 540,
    fEnd: 190,
    q: 1.5,
    gain: 0.30,
    panStart: -0.28,
    panEnd: 0.16,
    duck: false,
  });

  // 0.55s, 0.70s, 0.85s: 3 soft tactile geometric snap-taps
  synthTactileTap(0.55, { freq: 690, gain: 0.32, decay: 0.025, pan: -0.18, duck: false });
  synthTactileTap(0.70, { freq: 830, gain: 0.34, decay: 0.025, pan: 0.0, duck: false });
  synthTactileTap(0.85, { freq: 990, gain: 0.36, decay: 0.026, pan: 0.18, duck: false });

  // 1.10s: KUDI Logo Sting — optimistic rising 4-note harmonic chime (D5 -> F#5 -> A5 -> D6)
  const introStingNotes = ['D5', 'F#5', 'A5', 'D6'];
  const introStingPans = [-0.26, -0.09, 0.09, 0.26];
  introStingNotes.forEach((n, idx) => {
    synthChimeNote(1.10 + idx * 0.075, noteFreq(n), {
      gain: 0.22 + idx * 0.02,
      dur: 1.75,
      decay: 0.48 + idx * 0.08,
      pan: introStingPans[idx],
      shimmer: 0.0022,
      verbSend: 0.62,
      duck: false,
    });
  });

  // 3.00s, 4.33s, 5.66s: Punchy low-pass filtered transition whooshes on the 3 kinetic text color cuts
  [
    { t: 3.00, p0: -0.4, p1: 0.35 },
    { t: 4.33, p0: 0.4, p1: -0.35 },
    { t: 5.66, p0: -0.35, p1: 0.4 },
  ].forEach(({ t, p0, p1 }) => {
    synthWhoosh(t - 0.14, {
      duration: 0.36,
      fStart: 180,
      fPeak: 1150,
      fEnd: 240,
      peakPos: 0.42,
      q: 1.4,
      gain: 0.36,
      panStart: p0,
      panEnd: p1,
      subPunch: true,
      verbSend: 0.16,
      duck: true,
    });
  });

  // 7.00s: Smooth upward whoosh for floating phone entrance
  synthWhoosh(6.92, {
    duration: 0.56,
    fStart: 220,
    fPeak: 1750,
    fEnd: 460,
    peakPos: 0.52,
    q: 1.8,
    gain: 0.32,
    panStart: -0.25,
    panEnd: 0.25,
    tonalHz: noteFreq('D5'),
    verbSend: 0.26,
    duck: true,
  });

  // 8.30s – 10.40s: Subtle soft micro-ticks as the USDC/NGN balance counts up
  const tickCount = 21;
  const tickStart = 8.30;
  const tickEnd = 10.40;
  for (let i = 0; i < tickCount; i++) {
    const u = i / (tickCount - 1);
    // Gentle ease-out spacing so ticks decelerate slightly as the number settles
    const easedU = 1 - Math.pow(1 - u, 1.35);
    const t = tickStart + easedU * (tickEnd - tickStart);
    const freq = 1380 + u * 540;
    const pan = (i % 2 === 0 ? -1 : 1) * 0.10;
    synthTactileTap(t, {
      freq,
      gain: 0.10 + 0.03 * Math.sin(u * Math.PI),
      decay: 0.012,
      pan,
      duck: true,
      duckDepth: -2.8,
      verbSend: 0.06,
    });
  }

  // 10.70s: Gentle warm settle chime
  synthChimeNote(10.70, noteFreq('A5'), {
    gain: 0.20,
    dur: 1.3,
    decay: 0.42,
    pan: -0.14,
    verbSend: 0.52,
    duck: true,
  });
  synthChimeNote(10.76, noteFreq('D6'), {
    gain: 0.23,
    dur: 1.5,
    decay: 0.52,
    pan: 0.14,
    verbSend: 0.58,
    duck: true,
  });

  // 13.00s: Flowing transition whoosh into Bank Picker
  synthWhoosh(12.90, {
    duration: 0.52,
    fStart: 260,
    fPeak: 1580,
    fEnd: 320,
    peakPos: 0.46,
    q: 1.65,
    gain: 0.34,
    panStart: -0.52,
    panEnd: 0.52,
    tonalHz: noteFreq('F#4'),
    verbSend: 0.24,
    duck: true,
  });

  // 15.20s: Crisp soft UI tap (selecting GTBank)
  synthTactileTap(15.20, {
    freq: 930,
    gain: 0.38,
    decay: 0.022,
    pan: 0.0,
    duck: true,
    duckDepth: -5.0,
    verbSend: 0.10,
  });

  // 16.40s: Satisfying bright confirmation double-chime (A5 -> D6, instant payout confirmed)
  synthTactileTap(16.40, {
    freq: 1120,
    gain: 0.24,
    decay: 0.016,
    pan: -0.08,
    duck: true,
    duckDepth: -5.0,
    verbSend: 0.12,
  });
  synthChimeNote(16.40, noteFreq('A5'), {
    gain: 0.25,
    dur: 1.4,
    decay: 0.46,
    pan: -0.18,
    shimmer: 0.002,
    verbSend: 0.58,
    duck: true,
  });
  synthChimeNote(16.51, noteFreq('D6'), {
    gain: 0.30,
    dur: 1.8,
    decay: 0.62,
    pan: 0.18,
    shimmer: 0.0024,
    verbSend: 0.66,
    duck: true,
  });

  // 19.00s, 21.00s, 23.00s: Beat-locked low whooshes + soft UI taps for the 3 theme/chain match-cuts
  [
    { t: 19.00, tapFreq: 780, p0: -0.45, p1: 0.45 },
    { t: 21.00, tapFreq: 890, p0: 0.45, p1: -0.45 },
    { t: 23.00, tapFreq: 1020, p0: -0.45, p1: 0.45 },
  ].forEach(({ t, tapFreq, p0, p1 }) => {
    synthWhoosh(t - 0.12, {
      duration: 0.36,
      fStart: 170,
      fPeak: 980,
      fEnd: 220,
      peakPos: 0.42,
      q: 1.45,
      gain: 0.34,
      panStart: p0,
      panEnd: p1,
      subPunch: true,
      verbSend: 0.18,
      duck: true,
    });
    synthTactileTap(t + 0.06, {
      freq: tapFreq,
      gain: 0.30,
      decay: 0.022,
      pan: p1 * 0.35,
      duck: true,
      duckDepth: -5.0,
      verbSend: 0.12,
    });
  });

  // 23.50s – 25.50s: Subtle harmonic riser building into the outro
  synthHarmonicRiser(23.50, 25.55, 0.24);

  // 26.20s: Final warm resolving KUDI logo sting (D5 -> A5 -> D6) with natural fade-out by 29.40s
  // Soft tonic foundation chord bloom underneath
  synthChimeNote(26.20, noteFreq('D3'), {
    gain: 0.14,
    dur: 3.1,
    decay: 1.05,
    pan: 0.0,
    shimmer: 0.0012,
    verbSend: 0.45,
    duck: false,
  });
  synthChimeNote(26.20, noteFreq('D5'), {
    gain: 0.24,
    dur: 3.1,
    decay: 0.92,
    pan: -0.22,
    shimmer: 0.002,
    verbSend: 0.68,
    duck: false,
  });
  synthChimeNote(26.32, noteFreq('A5'), {
    gain: 0.26,
    dur: 3.0,
    decay: 0.98,
    pan: 0.04,
    shimmer: 0.0022,
    verbSend: 0.72,
    duck: false,
  });
  synthChimeNote(26.44, noteFreq('D6'), {
    gain: 0.29,
    dur: 2.9,
    decay: 1.08,
    pan: 0.24,
    shimmer: 0.0025,
    verbSend: 0.76,
    duck: false,
  });
}

// ============================================================================
// 10. MIXING, AUTOMATIC SIDECHAIN DUCKING & MASTERING
// ============================================================================
function mixAndMaster() {
  buildMusicBed();
  buildSfxTimeline();

  // Compute smooth sidechain ducking gain curve (attack ~10ms, release ~180ms)
  const duckGain = new Float64Array(TOTAL_SAMPLES);
  const attackCoeff = Math.exp(-1 / (0.010 * SAMPLE_RATE));
  const releaseCoeff = Math.exp(-1 / (0.180 * SAMPLE_RATE));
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

  // Render stereo reverbs
  const [mVerbOutL, mVerbOutR] = applyStereoReverb(musicVerbL, musicVerbR, {
    decay: 0.68,
    damp: 0.48,
  });
  const [sVerbOutL, sVerbOutR] = applyStereoReverb(sfxVerbL, sfxVerbR, {
    decay: 0.78,
    damp: 0.40,
  });

  // Combine buses with sidechain ducking on music + music reverb
  const masterL = new Float64Array(TOTAL_SAMPLES);
  const masterR = new Float64Array(TOTAL_SAMPLES);

  const dcL = new Biquad();
  const dcR = new Biquad();
  dcL.setHighpass(24, 0.707);
  dcR.setHighpass(24, 0.707);

  const fadeStartIdx = Math.floor(28.35 * SAMPLE_RATE);
  const silenceStartIdx = Math.floor(SILENCE_START_SEC * SAMPLE_RATE);

  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const d = duckGain[i];
    let l = (musicL[i] + mVerbOutL[i] * 0.42) * d + sfxL[i] + sVerbOutL[i] * 0.48;
    let r = (musicR[i] + mVerbOutR[i] * 0.42) * d + sfxR[i] + sVerbOutR[i] * 0.48;

    // Gentle DC blocker
    l = dcL.process(l);
    r = dcR.process(r);

    // Natural cosine fade-out finishing strictly at 29.40s -> clean 0.60s silence
    if (i >= silenceStartIdx) {
      l = 0;
      r = 0;
    } else if (i >= fadeStartIdx) {
      const u = (i - fadeStartIdx) / (silenceStartIdx - fadeStartIdx);
      const fade = 0.5 * (1 + Math.cos(Math.PI * u));
      l *= fade;
      r *= fade;
    }

    // Soft-clip / tanh mastering limiter (gentle analog saturation)
    masterL[i] = Math.tanh(l * 1.15);
    masterR[i] = Math.tanh(r * 1.15);
  }

  // Peak measurement & exact normalization to -1.5 dBFS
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

  // RIFF Header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);

  // fmt chunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20);  // AudioFormat = 1 (PCM)
  buffer.writeUInt16LE(CHANNELS, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * CHANNELS * (BIT_DEPTH / 8), 28); // ByteRate
  buffer.writeUInt16LE(CHANNELS * (BIT_DEPTH / 8), 32); // BlockAlign
  buffer.writeUInt16LE(BIT_DEPTH, 34);

  // data chunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  const maxInt = 32767;
  for (let i = 0; i < numSamples; i++) {
    // Keep trailing 0.6s pure digital zero; apply subtle TPDF dither elsewhere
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
