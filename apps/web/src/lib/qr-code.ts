/**
 * Lightweight, zero-dependency ISO/IEC 18004 QR Code matrix generator.
 * Supports UTF-8 Byte mode at Error Correction Level M (Versions 1–14, up to 362 bytes).
 */

export interface QrMatrix {
  version: number;
  size: number;
  /** Row-major boolean grid: true = dark module, false = light module */
  modules: boolean[];
}

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly: number[] = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return Uint8Array.from(poly);
}

function rsComputeRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecLen - 1] = gfMul(gen[ecLen], factor);
  }
  return rem;
}

// ISO/IEC 18004 Table 9 — Error Correction Level M, Versions 1..14
// [ecCodewordsPerBlock, group1Blocks, group1DataCodewords, group2Blocks, group2DataCodewords]
const EC_TABLE_M: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 0, 0, 0, 0], // placeholder index 0
  [10, 1, 16, 0, 0], // V1
  [16, 1, 28, 0, 0], // V2
  [26, 1, 44, 0, 0], // V3
  [18, 2, 32, 0, 0], // V4
  [24, 2, 43, 0, 0], // V5
  [16, 4, 27, 0, 0], // V6
  [18, 4, 31, 0, 0], // V7
  [22, 2, 38, 2, 39], // V8
  [22, 3, 36, 2, 37], // V9
  [26, 4, 43, 1, 44], // V10
  [30, 1, 50, 4, 51], // V11
  [22, 6, 36, 2, 37], // V12
  [22, 8, 37, 1, 38], // V13
  [24, 4, 40, 5, 41], // V14
];

// ISO/IEC 18004 Annex E Table E.1 — Alignment pattern center coordinates
const ALIGNMENT_CENTERS: ReadonlyArray<readonly number[]> = [
  [],
  [], // V1
  [6, 18], // V2
  [6, 22], // V3
  [6, 26], // V4
  [6, 30], // V5
  [6, 34], // V6
  [6, 22, 38], // V7
  [6, 24, 42], // V8
  [6, 26, 46], // V9
  [6, 28, 50], // V10
  [6, 30, 54], // V11
  [6, 32, 58], // V12
  [6, 34, 62], // V13
  [6, 26, 46, 66], // V14
];

function totalDataCodewords(version: number): number {
  const [, g1Count, g1Data, g2Count, g2Data] = EC_TABLE_M[version];
  return g1Count * g1Data + g2Count * g2Data;
}

function selectVersion(byteLength: number): number {
  for (let v = 1; v < EC_TABLE_M.length; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const totalBits = 4 + countBits + byteLength * 8;
    if (totalBits <= totalDataCodewords(v) * 8) {
      return v;
    }
  }
  return -1;
}

function encodeDataCodewords(bytes: Uint8Array, version: number): Uint8Array {
  const capacityBytes = totalDataCodewords(version);
  const capacityBits = capacityBytes * 8;
  const bits: number[] = [];

  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  // Character count indicator
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  // Data bytes
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminatorLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const out = new Uint8Array(capacityBytes);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i + j];
    }
    out[idx++] = b;
  }

  // Pad codewords alternating 0xEC and 0x11
  let padToggle = 0;
  while (idx < capacityBytes) {
    out[idx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }

  return out;
}

function interleaveBlocks(dataCodewords: Uint8Array, version: number): Uint8Array {
  const [ecLen, g1Count, g1Data, g2Count, g2Data] = EC_TABLE_M[version];
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];

  let offset = 0;
  for (let i = 0; i < g1Count; i++) {
    const block = dataCodewords.subarray(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, ecLen));
  }
  for (let i = 0; i < g2Count; i++) {
    const block = dataCodewords.subarray(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, ecLen));
  }

  const totalBlocks = g1Count + g2Count;
  const maxDataLen = Math.max(g1Data, g2Data);
  const result = new Uint8Array(dataCodewords.length + totalBlocks * ecLen);
  let pos = 0;

  for (let col = 0; col < maxDataLen; col++) {
    for (let b = 0; b < totalBlocks; b++) {
      if (col < dataBlocks[b].length) {
        result[pos++] = dataBlocks[b][col];
      }
    }
  }
  for (let col = 0; col < ecLen; col++) {
    for (let b = 0; b < totalBlocks; b++) {
      result[pos++] = ecBlocks[b][col];
    }
  }

  return result;
}

function computeFormatBits(maskPattern: number): number {
  // Error correction Level M format indicator bits = 0b00
  const data = (0b00 << 3) | (maskPattern & 0x7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function maskCondition(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function drawFormatBits(modules: boolean[], size: number, maskPattern: number): void {
  const bits = computeFormatBits(maskPattern);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;

  // Top-left copy
  for (let i = 0; i <= 5; i++) modules[8 * size + i] = bit(14 - i);
  modules[8 * size + 7] = bit(8);
  modules[8 * size + 8] = bit(7);
  modules[7 * size + 8] = bit(6);
  for (let i = 0; i <= 5; i++) modules[(5 - i) * size + 8] = bit(5 - i);

  // Split bottom-left & top-right copy
  for (let i = 0; i < 7; i++) {
    modules[(size - 1 - i) * size + 8] = bit(14 - i);
  }
  modules[(size - 8) * size + 8] = true; // Mandatory dark module
  for (let i = 0; i < 8; i++) {
    modules[8 * size + (size - 8 + i)] = bit(7 - i);
  }
}

function calculatePenalty(modules: boolean[], size: number): number {
  let penalty = 0;

  // Rule 1: 5+ consecutive same-colored modules in row or column
  for (let r = 0; r < size; r++) {
    let runColor = modules[r * size];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const color = modules[r * size + c];
      if (color === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = color;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const color = modules[r * size + c];
      if (color === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = color;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 same-colored blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c];
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const isPatternA = (get: (i: number) => boolean, start: number) =>
    get(start) &&
    !get(start + 1) &&
    get(start + 2) &&
    get(start + 3) &&
    get(start + 4) &&
    !get(start + 5) &&
    get(start + 6) &&
    !get(start + 7) &&
    !get(start + 8) &&
    !get(start + 9) &&
    !get(start + 10);

  const isPatternB = (get: (i: number) => boolean, start: number) =>
    !get(start) &&
    !get(start + 1) &&
    !get(start + 2) &&
    !get(start + 3) &&
    get(start + 4) &&
    !get(start + 5) &&
    get(start + 6) &&
    get(start + 7) &&
    get(start + 8) &&
    !get(start + 9) &&
    get(start + 10);

  for (let r = 0; r < size; r++) {
    const getRow = (c: number) => modules[r * size + c];
    for (let c = 0; c <= size - 11; c++) {
      if (isPatternA(getRow, c) || isPatternB(getRow, c)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    const getCol = (r: number) => modules[r * size + c];
    for (let r = 0; r <= size - 11; r++) {
      if (isPatternA(getCol, r) || isPatternB(getCol, r)) penalty += 40;
    }
  }

  // Rule 4: Balance of dark modules vs 50%
  let darkCount = 0;
  for (let i = 0; i < modules.length; i++) {
    if (modules[i]) darkCount++;
  }
  const pct = (darkCount * 100) / (size * size);
  const prev5 = Math.floor(pct / 5) * 5;
  const next5 = prev5 + 5;
  const k = Math.min(Math.abs(prev5 - 50) / 5, Math.abs(next5 - 50) / 5);
  penalty += Math.floor(k) * 10;

  return penalty;
}

/**
 * Generates a scannable ISO/IEC 18004 QR Code matrix for a UTF-8 string.
 * Returns null if the input is empty or exceeds Version 14 Level-M capacity (362 bytes).
 */
export function generateQrMatrix(text: string): QrMatrix | null {
  if (!text) return null;
  const bytes = new TextEncoder().encode(text);
  const version = selectVersion(bytes.length);
  if (version < 1) return null;

  const size = 17 + version * 4;
  const baseModules = new Array<boolean>(size * size).fill(false);
  const isFunction = new Array<boolean>(size * size).fill(false);

  const setFn = (row: number, col: number, dark: boolean) => {
    if (row < 0 || row >= size || col < 0 || col >= size) return;
    baseModules[row * size + col] = dark;
    isFunction[row * size + col] = true;
  };

  // 1. Finder patterns (7x7) + 1-module light separator
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFn(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // 2. Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setFn(6, i, dark);
    setFn(i, 6, dark);
  }

  // 3. Alignment patterns
  const centers = ALIGNMENT_CENTERS[version];
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const cr = centers[i];
      const cc = centers[j];
      // Skip corners overlapping the 3 finder patterns
      const overlapsTL = cr <= 8 && cc <= 8;
      const overlapsTR = cr <= 8 && cc >= size - 9;
      const overlapsBL = cr >= size - 9 && cc <= 8;
      if (overlapsTL || overlapsTR || overlapsBL) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFn(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // 4. Reserve format information modules + dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunction[8 * size + i]) setFn(8, i, false);
    if (!isFunction[i * size + 8]) setFn(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    setFn(size - 1 - i, 8, i === 7);
    setFn(8, size - 1 - i, false);
  }

  // 5. Version information (Version >= 7)
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFn(b, a, dark);
      setFn(a, b, dark);
    }
  }

  // 6. Encode codewords and interleave blocks with Reed-Solomon EC
  const dataCodewords = encodeDataCodewords(bytes, version);
  const allCodewords = interleaveBlocks(dataCodewords, version);

  // 7. Place data + EC bits in standard two-column upward/downward zigzag
  let bitIdx = 0;
  const totalBits = allCodewords.length * 8;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Skip vertical timing column
    for (let vert = 0; vert < size; vert++) {
      const row = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        if (isFunction[row * size + col]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((allCodewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        baseModules[row * size + col] = dark;
      }
    }
    upward = !upward;
  }

  // 8. Evaluate all 8 mask patterns and select the lowest-penalty candidate
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules: boolean[] = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.slice();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r * size + c] && maskCondition(mask, r, c)) {
          candidate[r * size + c] = !candidate[r * size + c];
        }
      }
    }
    drawFormatBits(candidate, size, mask);
    const penalty = calculatePenalty(candidate, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestModules = candidate;
    }
  }

  return {
    version,
    size,
    modules: bestModules,
  };
}
