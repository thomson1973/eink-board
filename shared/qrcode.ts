import type { DeviceSpec, FreeformQrEcLevel, FreeformQrSize } from './types.js';

/**
 * 零外部依賴、純向量、像素對齊 ISO/IEC 18004 QR Code 編碼引擎（Byte 模式，Version 1–10，EC L/M/Q）
 * 專為 300 PPI E-Ink 顯示器設計：每個深色模組皆對齊至裝置整數實體像素，確保手機相機秒速識別。
 */

interface QrBlockGroup {
  count: number;
  dataCodewords: number;
}

interface QrVersionEcSpec {
  ecPerBlock: number;
  groups: readonly QrBlockGroup[];
}

interface QrVersionTableEntry {
  version: number;
  alignmentCoords: readonly number[];
  ec: Record<FreeformQrEcLevel, QrVersionEcSpec>;
}

const QR_VERSION_TABLE: readonly QrVersionTableEntry[] = [
  {
    version: 1,
    alignmentCoords: [],
    ec: {
      L: { ecPerBlock: 7, groups: [{ count: 1, dataCodewords: 19 }] },
      M: { ecPerBlock: 10, groups: [{ count: 1, dataCodewords: 16 }] },
      Q: { ecPerBlock: 13, groups: [{ count: 1, dataCodewords: 13 }] },
    },
  },
  {
    version: 2,
    alignmentCoords: [6, 18],
    ec: {
      L: { ecPerBlock: 10, groups: [{ count: 1, dataCodewords: 34 }] },
      M: { ecPerBlock: 16, groups: [{ count: 1, dataCodewords: 28 }] },
      Q: { ecPerBlock: 22, groups: [{ count: 1, dataCodewords: 22 }] },
    },
  },
  {
    version: 3,
    alignmentCoords: [6, 22],
    ec: {
      L: { ecPerBlock: 15, groups: [{ count: 1, dataCodewords: 55 }] },
      M: { ecPerBlock: 26, groups: [{ count: 1, dataCodewords: 44 }] },
      Q: { ecPerBlock: 18, groups: [{ count: 2, dataCodewords: 17 }] },
    },
  },
  {
    version: 4,
    alignmentCoords: [6, 26],
    ec: {
      L: { ecPerBlock: 20, groups: [{ count: 1, dataCodewords: 80 }] },
      M: { ecPerBlock: 18, groups: [{ count: 2, dataCodewords: 32 }] },
      Q: { ecPerBlock: 26, groups: [{ count: 2, dataCodewords: 24 }] },
    },
  },
  {
    version: 5,
    alignmentCoords: [6, 30],
    ec: {
      L: { ecPerBlock: 26, groups: [{ count: 1, dataCodewords: 108 }] },
      M: { ecPerBlock: 24, groups: [{ count: 2, dataCodewords: 43 }] },
      Q: {
        ecPerBlock: 18,
        groups: [
          { count: 2, dataCodewords: 15 },
          { count: 2, dataCodewords: 16 },
        ],
      },
    },
  },
  {
    version: 6,
    alignmentCoords: [6, 34],
    ec: {
      L: { ecPerBlock: 18, groups: [{ count: 2, dataCodewords: 68 }] },
      M: { ecPerBlock: 16, groups: [{ count: 4, dataCodewords: 27 }] },
      Q: { ecPerBlock: 24, groups: [{ count: 4, dataCodewords: 19 }] },
    },
  },
  {
    version: 7,
    alignmentCoords: [6, 22, 38],
    ec: {
      L: { ecPerBlock: 20, groups: [{ count: 2, dataCodewords: 78 }] },
      M: { ecPerBlock: 18, groups: [{ count: 4, dataCodewords: 31 }] },
      Q: {
        ecPerBlock: 18,
        groups: [
          { count: 2, dataCodewords: 14 },
          { count: 4, dataCodewords: 15 },
        ],
      },
    },
  },
  {
    version: 8,
    alignmentCoords: [6, 24, 42],
    ec: {
      L: { ecPerBlock: 24, groups: [{ count: 2, dataCodewords: 97 }] },
      M: {
        ecPerBlock: 22,
        groups: [
          { count: 2, dataCodewords: 38 },
          { count: 2, dataCodewords: 39 },
        ],
      },
      Q: {
        ecPerBlock: 22,
        groups: [
          { count: 4, dataCodewords: 18 },
          { count: 2, dataCodewords: 19 },
        ],
      },
    },
  },
  {
    version: 9,
    alignmentCoords: [6, 26, 46],
    ec: {
      L: { ecPerBlock: 30, groups: [{ count: 2, dataCodewords: 116 }] },
      M: {
        ecPerBlock: 22,
        groups: [
          { count: 3, dataCodewords: 36 },
          { count: 2, dataCodewords: 37 },
        ],
      },
      Q: {
        ecPerBlock: 20,
        groups: [
          { count: 4, dataCodewords: 16 },
          { count: 4, dataCodewords: 17 },
        ],
      },
    },
  },
  {
    version: 10,
    alignmentCoords: [6, 28, 50],
    ec: {
      L: {
        ecPerBlock: 18,
        groups: [
          { count: 2, dataCodewords: 68 },
          { count: 2, dataCodewords: 69 },
        ],
      },
      M: {
        ecPerBlock: 26,
        groups: [
          { count: 4, dataCodewords: 43 },
          { count: 1, dataCodewords: 44 },
        ],
      },
      Q: {
        ecPerBlock: 24,
        groups: [
          { count: 6, dataCodewords: 19 },
          { count: 2, dataCodewords: 20 },
        ],
      },
    },
  },
];

const EC_FORMAT_BITS: Record<FreeformQrEcLevel, number> = {
  L: 0b01,
  M: 0b00,
  Q: 0b11,
};

// ── GF(256) 運算（多項式 0x11D）─────────────────────────────────────────────
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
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
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

const rsGeneratorCache = new Map<number, Uint8Array>();

function getRsGenerator(degree: number): Uint8Array {
  const cached = rsGeneratorCache.get(degree);
  if (cached) return cached;
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  rsGeneratorCache.set(degree, poly);
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = getRsGenerator(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function totalDataCodewords(spec: QrVersionEcSpec): number {
  let sum = 0;
  for (const g of spec.groups) {
    sum += g.count * g.dataCodewords;
  }
  return sum;
}

function byteCapacityFor(version: number, spec: QrVersionEcSpec): number {
  const totalBits = totalDataCodewords(spec) * 8;
  const headerBits = 4 + (version <= 9 ? 8 : 16);
  return Math.floor((totalBits - headerBits) / 8);
}

export function getMaxQrByteCapacity(ecLevel: FreeformQrEcLevel): number {
  const maxEntry = QR_VERSION_TABLE[QR_VERSION_TABLE.length - 1];
  return byteCapacityFor(maxEntry.version, maxEntry.ec[ecLevel]);
}

function encodeDataCodewords(
  payload: Uint8Array,
  version: number,
  dataCapBytes: number,
): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator = 0100
  pushBits(0b0100, 4);
  pushBits(payload.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < payload.length; i++) {
    pushBits(payload[i], 8);
  }

  const totalBits = dataCapBytes * 8;
  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, totalBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const out = new Uint8Array(dataCapBytes);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j];
    }
    out[i] = b;
  }

  // Alternating pad bytes 0xEC, 0x11
  let padIdx = 0;
  for (let i = byteCount; i < dataCapBytes; i++) {
    out[i] = padIdx % 2 === 0 ? 0xec : 0x11;
    padIdx += 1;
  }
  return out;
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: QrVersionEcSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  let maxDataLen = 0;

  for (const g of spec.groups) {
    for (let i = 0; i < g.count; i++) {
      const slice = dataCodewords.subarray(offset, offset + g.dataCodewords);
      offset += g.dataCodewords;
      dataBlocks.push(slice);
      ecBlocks.push(computeRsRemainder(slice, spec.ecPerBlock));
      if (g.dataCodewords > maxDataLen) maxDataLen = g.dataCodewords;
    }
  }

  const totalLen = dataCodewords.length + ecBlocks.length * spec.ecPerBlock;
  const result = new Uint8Array(totalLen);
  let pos = 0;

  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) {
        result[pos++] = blk[i];
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      result[pos++] = ec[i];
    }
  }
  return result;
}

function computeFormatBits(ecLevel: FreeformQrEcLevel, mask: number): number {
  const data = (EC_FORMAT_BITS[ecLevel] << 3) | (mask & 0x07);
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if ((rem >>> (i + 10)) & 1) {
      rem ^= 0x537 << i;
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 5; i >= 0; i--) {
    if ((rem >>> (i + 12)) & 1) {
      rem ^= 0x1f25 << i;
    }
  }
  return (version << 12) | rem;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function evaluatePenalty(modules: Uint8Array, size: number): number {
  let penalty = 0;
  const at = (r: number, c: number) => modules[r * size + c];

  // Rule 1: 5+ consecutive same-color modules in row/col
  for (let r = 0; r < size; r++) {
    let runColor = at(r, 0);
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const v = at(r, c);
      if (v === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = at(0, c);
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const v = at(r, c);
      if (v === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = at(r, c);
      if (v === at(r, c + 1) && v === at(r + 1, c) && v === at(r + 1, c + 1)) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 pattern with 4 light modules on either side
  const isFinderLike = (vals: number[]): boolean => {
    // 10111010000 or 00001011101
    return (
      (vals[0] === 1 &&
        vals[1] === 0 &&
        vals[2] === 1 &&
        vals[3] === 1 &&
        vals[4] === 1 &&
        vals[5] === 0 &&
        vals[6] === 1 &&
        vals[7] === 0 &&
        vals[8] === 0 &&
        vals[9] === 0 &&
        vals[10] === 0) ||
      (vals[0] === 0 &&
        vals[1] === 0 &&
        vals[2] === 0 &&
        vals[3] === 0 &&
        vals[4] === 1 &&
        vals[5] === 0 &&
        vals[6] === 1 &&
        vals[7] === 1 &&
        vals[8] === 1 &&
        vals[9] === 0 &&
        vals[10] === 1)
    );
  };
  const win = new Array<number>(11);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      for (let k = 0; k < 11; k++) win[k] = at(r, c + k);
      if (isFinderLike(win)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      for (let k = 0; k < 11; k++) win[k] = at(r + k, c);
      if (isFinderLike(win)) penalty += 40;
    }
  }

  // Rule 4: dark ratio balance
  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i];
  const total = modules.length;
  const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

export interface EncodedQrCode {
  version: number;
  ecLevel: FreeformQrEcLevel;
  mask: number;
  /** 邊長模組數（不含四邊留白），如 Version 1 為 21 */
  size: number;
  /** 單邊靜區留白模組數（ISO/IEC 18004 規定為 4） */
  quietModules: number;
  /** 展平之二值矩陣（長度 size * size，1 = 黑、0 = 白） */
  modules: Uint8Array;
  /** 依列合併相鄰深色模組的矩形列表（大幅減少向量元件數並消除細縫） */
  rects: Array<{ x: number; y: number; w: number }>;
}

export function encodeQrCode(content: string, ecLevel: FreeformQrEcLevel = 'M'): EncodedQrCode {
  const payload = new TextEncoder().encode(content);
  const entry = QR_VERSION_TABLE.find(
    (v) => payload.length <= byteCapacityFor(v.version, v.ec[ecLevel]),
  );
  if (!entry) {
    throw new Error(`QR Code 內容超出容量上限（目前 ${payload.length} bytes）`);
  }

  const version = entry.version;
  const size = 17 + 4 * version;
  const ecSpec = entry.ec[ecLevel];
  const dataCodewords = encodeDataCodewords(payload, version, totalDataCodewords(ecSpec));
  const fullCodewords = interleaveBlocks(dataCodewords, ecSpec);

  const base = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    const idx = r * size + c;
    base[idx] = dark ? 1 : 0;
    isFunc[idx] = 1;
  };

  // 1. Finder patterns + separators (top-left, top-right, bottom-left)
  const drawFinder = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // 2. Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setFunc(6, i, dark);
    setFunc(i, 6, dark);
  }

  // 3. Alignment patterns
  const coords = entry.alignmentCoords;
  for (let i = 0; i < coords.length; i++) {
    for (let j = 0; j < coords.length; j++) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === coords.length - 1) ||
        (i === coords.length - 1 && j === 0);
      if (isCorner) continue;
      const cr = coords[i];
      const cc = coords[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // 4. Reserve format information strips + always-dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    if (i < 7) setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // 5. Version information (Version >= 7)
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // 6. Place data & EC bits in upward/downward two-column zig-zag
  let bitIndex = 0;
  const totalBits = fullCodewords.length * 8;
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        const idx = r * size + c;
        if (isFunc[idx]) continue;
        let dark = 0;
        if (bitIndex < totalBits) {
          dark = (fullCodewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1;
          bitIndex += 1;
        }
        base[idx] = dark;
      }
    }
    upward = !upward;
  }

  // 7. Apply format info helper
  const writeFormatInfo = (grid: Uint8Array, mask: number) => {
    const bits = computeFormatBits(ecLevel, mask);
    const getBit = (idx: number) => (bits >>> idx) & 1;

    // Copy 1: horizontal row 8 (cols 0..5, 7, 8) for bits 14..7, then vertical col 8 (rows 7, 5..0) for bits 6..0
    const copy1HorizCols = [0, 1, 2, 3, 4, 5, 7, 8];
    for (let i = 0; i < copy1HorizCols.length; i++) {
      grid[8 * size + copy1HorizCols[i]] = getBit(14 - i);
    }
    const copy1VertRows = [7, 5, 4, 3, 2, 1, 0];
    for (let i = 0; i < copy1VertRows.length; i++) {
      grid[copy1VertRows[i] * size + 8] = getBit(6 - i);
    }

    // Copy 2: bottom-left col 8 (rows size-1..size-7) for bits 14..8, top-right row 8 (cols size-8..size-1) for bits 7..0
    for (let i = 0; i < 7; i++) {
      grid[(size - 1 - i) * size + 8] = getBit(14 - i);
    }
    for (let i = 0; i < 8; i++) {
      grid[8 * size + (size - 8 + i)] = getBit(7 - i);
    }
  };

  // 8. Select lowest-penalty mask among 0..7
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestGrid = base;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Uint8Array(base);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        if (!isFunc[idx] && maskCondition(mask, r, c)) {
          candidate[idx] ^= 1;
        }
      }
    }
    writeFormatInfo(candidate, mask);
    const pen = evaluatePenalty(candidate, size);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  // Merge adjacent dark modules horizontally per row
  const rects: Array<{ x: number; y: number; w: number }> = [];
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (bestGrid[r * size + c] === 1) {
        const start = c;
        while (c < size && bestGrid[r * size + c] === 1) c += 1;
        rects.push({ x: start, y: r, w: c - start });
      } else {
        c += 1;
      }
    }
  }

  return {
    version,
    ecLevel,
    mask: bestMask,
    size,
    quietModules: 4,
    modules: bestGrid,
    rects,
  };
}

// ── 實體像素對齊與版面規格計算 ──────────────────────────────────────────────

export type QrErrorCode = 'too-long' | 'too-dense';

export interface QrCodeRenderSpec {
  mode: 'empty' | 'scannable' | 'invalid';
  content: string;
  ecLevel: FreeformQrEcLevel;
  version: number;
  size: number;
  quietModules: number;
  unitPx: number;
  unitPt: number;
  xDimMm: number;
  matrixPt: number;
  quietPt: number;
  boxSizePt: number;
  rects: Array<{ x: number; y: number; w: number }>;
  errorCode?: QrErrorCode;
  errorMessage?: string;
}

const QR_SIZE_RATIO: Record<FreeformQrSize, number> = {
  sm: 0.34,
  md: 0.48,
  lg: 0.64,
};

const MIN_QR_MODULE_MM = 0.25; // >= 3px @ 300ppi，確保手機相機近距快速對焦掃描

export interface BuildQrCodeRenderSpecOptions {
  content: string;
  size: FreeformQrSize;
  ecLevel: FreeformQrEcLevel;
  device: Pick<DeviceSpec, 'width' | 'ppi'>;
  maxWidthPt: number;
}

export function buildQrCodeRenderSpec(options: BuildQrCodeRenderSpecOptions): QrCodeRenderSpec {
  const content = options.content.trim();
  const ecLevel = options.ecLevel;

  if (!content) {
    return {
      mode: 'empty',
      content: '',
      ecLevel,
      version: 0,
      size: 0,
      quietModules: 4,
      unitPx: 0,
      unitPt: 0,
      xDimMm: 0,
      matrixPt: 0,
      quietPt: 0,
      boxSizePt: 0,
      rects: [],
    };
  }

  const byteLen = new TextEncoder().encode(content).length;
  const maxBytes = getMaxQrByteCapacity(ecLevel);
  if (byteLen > maxBytes) {
    return {
      mode: 'invalid',
      content,
      ecLevel,
      version: 0,
      size: 0,
      quietModules: 4,
      unitPx: 0,
      unitPt: 0,
      xDimMm: 0,
      matrixPt: 0,
      quietPt: 0,
      boxSizePt: 0,
      rects: [],
      errorCode: 'too-long',
      errorMessage: `內容過長（${byteLen} bytes，容錯 ${ecLevel} 上限 ${maxBytes} bytes），請縮短文字或改用較低容錯等級 L`,
    };
  }

  const encoded = encodeQrCode(content, ecLevel);
  const ptPerPx = 72 / options.device.ppi;
  const maxWidthPx = Math.floor(options.maxWidthPt / ptPerPx);
  const targetRatio = QR_SIZE_RATIO[options.size] ?? 0.48;
  const targetBoxPx = Math.round(maxWidthPx * targetRatio);
  const totalModules = encoded.size + encoded.quietModules * 2;

  const minUnitPx = Math.max(2, Math.ceil((MIN_QR_MODULE_MM / 25.4) * options.device.ppi));
  const maxFitUnitPx = Math.floor(maxWidthPx / totalModules);

  if (maxFitUnitPx < minUnitPx) {
    return {
      mode: 'invalid',
      content,
      ecLevel,
      version: encoded.version,
      size: encoded.size,
      quietModules: encoded.quietModules,
      unitPx: 0,
      unitPt: 0,
      xDimMm: 0,
      matrixPt: 0,
      quietPt: 0,
      boxSizePt: 0,
      rects: [],
      errorCode: 'too-dense',
      errorMessage: 'QR Code 模組過密、在目前螢幕尺寸下不易掃描，請縮短內容',
    };
  }

  const desiredUnitPx = Math.max(minUnitPx, Math.round(targetBoxPx / totalModules));
  const unitPx = Math.min(desiredUnitPx, maxFitUnitPx);
  const unitPt = unitPx * ptPerPx;
  const xDimMm = Number(((unitPx / options.device.ppi) * 25.4).toFixed(3));
  const matrixPt = encoded.size * unitPt;
  const quietPt = encoded.quietModules * unitPt;
  const boxSizePt = totalModules * unitPt;

  return {
    mode: 'scannable',
    content,
    ecLevel,
    version: encoded.version,
    size: encoded.size,
    quietModules: encoded.quietModules,
    unitPx,
    unitPt,
    xDimMm,
    matrixPt,
    quietPt,
    boxSizePt,
    rects: encoded.rects,
  };
}
