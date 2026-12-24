import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PREVIEW_DEVICES } from '../server/device/kobo-models.js';
import {
  buildQrCodeRenderSpec,
  encodeQrCode,
  getMaxQrByteCapacity,
} from '../shared/qrcode.js';
import type { FreeformQrEcLevel } from '../shared/types.js';

// ── Independent ISO/IEC 18004 verifier / decoder for test mathematical proof ──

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

function verifyRsSyndromesZero(codewordBlock: Uint8Array, ecLen: number): boolean {
  for (let i = 0; i < ecLen; i++) {
    const root = GF_EXP[i];
    let acc = 0;
    for (let j = 0; j < codewordBlock.length; j++) {
      acc = gfMul(acc, root) ^ codewordBlock[j];
    }
    if (acc !== 0) return false;
  }
  return true;
}

const ALIGN_COORDS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

const BLOCK_SPECS: Record<
  number,
  Record<FreeformQrEcLevel, { ec: number; groups: Array<[number, number]> }>
> = {
  1: { L: { ec: 7, groups: [[1, 19]] }, M: { ec: 10, groups: [[1, 16]] }, Q: { ec: 13, groups: [[1, 13]] } },
  2: { L: { ec: 10, groups: [[1, 34]] }, M: { ec: 16, groups: [[1, 28]] }, Q: { ec: 22, groups: [[1, 22]] } },
  3: { L: { ec: 15, groups: [[1, 55]] }, M: { ec: 26, groups: [[1, 44]] }, Q: { ec: 18, groups: [[2, 17]] } },
  4: { L: { ec: 20, groups: [[1, 80]] }, M: { ec: 18, groups: [[2, 32]] }, Q: { ec: 26, groups: [[2, 24]] } },
  5: { L: { ec: 26, groups: [[1, 108]] }, M: { ec: 24, groups: [[2, 43]] }, Q: { ec: 18, groups: [[2, 15], [2, 16]] } },
  6: { L: { ec: 18, groups: [[2, 68]] }, M: { ec: 16, groups: [[4, 27]] }, Q: { ec: 24, groups: [[4, 19]] } },
  7: { L: { ec: 20, groups: [[2, 78]] }, M: { ec: 18, groups: [[4, 31]] }, Q: { ec: 18, groups: [[2, 14], [4, 15]] } },
  8: { L: { ec: 24, groups: [[2, 97]] }, M: { ec: 22, groups: [[2, 38], [2, 39]] }, Q: { ec: 22, groups: [[4, 18], [2, 19]] } },
  9: { L: { ec: 30, groups: [[2, 116]] }, M: { ec: 22, groups: [[3, 36], [2, 37]] }, Q: { ec: 20, groups: [[4, 16], [4, 17]] } },
  10: { L: { ec: 18, groups: [[2, 68], [2, 69]] }, M: { ec: 26, groups: [[4, 43], [1, 44]] }, Q: { ec: 24, groups: [[6, 19], [2, 20]] } },
};

function unmaskCheck(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function decodeByteModeQrMatrix(modules: Uint8Array, size: number): {
  version: number;
  ecLevel: FreeformQrEcLevel;
  mask: number;
  text: string;
} {
  const at = (r: number, c: number) => modules[r * size + c];
  const version = (size - 17) / 4;
  assert.equal(Number.isInteger(version), true);

  // Verify dark module at (size - 8, 8)
  assert.equal(at(size - 8, 8), 1, 'Always-dark module must be 1');

  // Read both copies of format info and assert they are identical
  let fmt1 = 0;
  for (const c of [0, 1, 2, 3, 4, 5, 7, 8]) fmt1 = (fmt1 << 1) | at(8, c);
  for (const r of [7, 5, 4, 3, 2, 1, 0]) fmt1 = (fmt1 << 1) | at(r, 8);

  let fmt2 = 0;
  for (let i = 0; i < 7; i++) fmt2 = (fmt2 << 1) | at(size - 1 - i, 8);
  for (let i = 0; i < 8; i++) fmt2 = (fmt2 << 1) | at(8, size - 8 + i);

  assert.equal(fmt1, fmt2, 'Both format information copies must match');

  const unmaskedFmt = fmt1 ^ 0x5412;
  // Verify BCH(15,5) remainder is 0
  let bch = unmaskedFmt;
  for (let i = 4; i >= 0; i--) {
    if ((bch >>> (i + 10)) & 1) bch ^= 0x537 << i;
  }
  assert.equal(bch, 0, 'Format info BCH(15,5) checksum must be zero');

  const ecBits = (unmaskedFmt >>> 13) & 0b11;
  const mask = (unmaskedFmt >>> 10) & 0b111;
  const ecLevel: FreeformQrEcLevel = ecBits === 0b01 ? 'L' : ecBits === 0b00 ? 'M' : 'Q';

  // Verify Version info for V >= 7
  if (version >= 7) {
    let v1 = 0;
    let v2 = 0;
    for (let i = 17; i >= 0; i--) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      v1 = (v1 << 1) | at(a, b);
      v2 = (v2 << 1) | at(b, a);
    }
    assert.equal(v1, v2, 'Both version info blocks must match');
    assert.equal(v1 >>> 12, version);
    if (version === 7) {
      assert.equal(v1, 0x07c94, 'Version 7 BCH(18,6) must equal ISO 0x07C94');
    }
  }

  // Mark function modules to skip during zig-zag reading
  const isFunc = new Uint8Array(size * size);
  const markRect = (r0: number, c0: number, h: number, w: number) => {
    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        if (r >= 0 && r < size && c >= 0 && c < size) isFunc[r * size + c] = 1;
      }
    }
  };
  markRect(0, 0, 9, 9);
  markRect(0, size - 8, 9, 8);
  markRect(size - 8, 0, 8, 9);
  for (let i = 0; i < size; i++) {
    isFunc[6 * size + i] = 1;
    isFunc[i * size + 6] = 1;
  }
  const coords = ALIGN_COORDS[version];
  for (let i = 0; i < coords.length; i++) {
    for (let j = 0; j < coords.length; j++) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === coords.length - 1) ||
        (i === coords.length - 1 && j === 0);
      if (isCorner) continue;
      markRect(coords[i] - 2, coords[j] - 2, 5, 5);
    }
  }
  if (version >= 7) {
    markRect(size - 11, 0, 3, 6);
    markRect(0, size - 11, 6, 3);
  }

  // Extract bits in zig-zag order and unmask
  const spec = BLOCK_SPECS[version][ecLevel];
  const blockDataLens: number[] = [];
  for (const [count, dLen] of spec.groups) {
    for (let i = 0; i < count; i++) blockDataLens.push(dLen);
  }
  const totalData = blockDataLens.reduce((a, b) => a + b, 0);
  const totalCodewords = totalData + blockDataLens.length * spec.ec;

  const bits: number[] = [];
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        const idx = r * size + c;
        if (isFunc[idx]) continue;
        const bit = at(r, c) ^ (unmaskCheck(mask, r, c) ? 1 : 0);
        bits.push(bit);
      }
    }
    upward = !upward;
  }

  const codewords = new Uint8Array(totalCodewords);
  for (let i = 0; i < totalCodewords; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    codewords[i] = b;
  }

  // De-interleave data & EC blocks and verify RS syndromes are ALL zero
  const dataBlocks = blockDataLens.map((len) => new Uint8Array(len));
  const ecBlocks = blockDataLens.map(() => new Uint8Array(spec.ec));
  const maxDataLen = Math.max(...blockDataLens);
  let cursor = 0;
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (i < dataBlocks[b].length) dataBlocks[b][i] = codewords[cursor++];
    }
  }
  for (let i = 0; i < spec.ec; i++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      ecBlocks[b][i] = codewords[cursor++];
    }
  }

  for (let b = 0; b < dataBlocks.length; b++) {
    const combined = new Uint8Array(dataBlocks[b].length + spec.ec);
    combined.set(dataBlocks[b], 0);
    combined.set(ecBlocks[b], dataBlocks[b].length);
    assert.equal(
      verifyRsSyndromesZero(combined, spec.ec),
      true,
      `RS syndrome must be 0 for V${version}-${ecLevel} block ${b}`,
    );
  }

  // Concatenate data blocks and decode Byte-mode bitstream
  const stream = new Uint8Array(totalData);
  let off = 0;
  for (const blk of dataBlocks) {
    stream.set(blk, off);
    off += blk.length;
  }

  let bitPos = 0;
  const readBits = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const bit = (stream[bitPos >>> 3] >>> (7 - (bitPos & 7))) & 1;
      v = (v << 1) | bit;
      bitPos += 1;
    }
    return v;
  };

  const mode = readBits(4);
  assert.equal(mode, 0b0100, 'Byte mode indicator must be 0100');
  const countBits = version <= 9 ? 8 : 16;
  const byteLen = readBits(countBits);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = readBits(8);
  }

  return {
    version,
    ecLevel,
    mask,
    text: new TextDecoder().decode(bytes),
  };
}

describe('Shared QR Code Engine (ISO/IEC 18004 Byte Mode)', () => {
  it('round-trip encodes and mathematically verifies QR matrices across versions 1 to 10, EC L/M/Q, Wi-Fi, URL, and UTF-8', () => {
    const cases: Array<{ label: string; content: string; ec: FreeformQrEcLevel; expectedMinVer?: number }> = [
      { label: 'V1-M short ASCII', content: 'HELLO WORLD', ec: 'M' },
      { label: 'V1-L URL', content: 'https://kobo.com', ec: 'L' },
      { label: 'Wi-Fi WPA string', content: 'WIFI:T:WPA;S:QuietDeskStudio;P:Letterpress300;;', ec: 'M' },
      { label: 'Traditional Chinese UTF-8', content: '電子紙活版印刷台 · 歡迎掃描連線', ec: 'Q' },
      { label: 'V5-Q asymmetric groups', content: 'A'.repeat(58), ec: 'Q', expectedMinVer: 5 },
      { label: 'V7-Q version info + 2 groups', content: 'https://example.com/recipe/' + 'x'.repeat(58), ec: 'Q', expectedMinVer: 7 },
      { label: 'V10-M 16-bit byte count', content: 'https://eink-board.dev/notes/' + 'k'.repeat(180), ec: 'M', expectedMinVer: 10 },
      { label: 'V10-L near max capacity', content: 'Z'.repeat(getMaxQrByteCapacity('L')), ec: 'L', expectedMinVer: 10 },
    ];

    for (const tc of cases) {
      const encoded = encodeQrCode(tc.content, tc.ec);
      if (tc.expectedMinVer) {
        assert.ok(
          encoded.version >= tc.expectedMinVer,
          `${tc.label}: expected version >= ${tc.expectedMinVer}, got ${encoded.version}`,
        );
      }

      // Verify horizontal run-length rects reconstruct exact modules matrix
      const reconstructed = new Uint8Array(encoded.size * encoded.size);
      for (const r of encoded.rects) {
        for (let dx = 0; dx < r.w; dx++) {
          reconstructed[r.y * encoded.size + (r.x + dx)] = 1;
        }
      }
      assert.deepEqual(reconstructed, encoded.modules, `${tc.label}: rects must exactly match modules`);

      // Full independent ISO/IEC 18004 decode + RS syndrome verification
      const decoded = decodeByteModeQrMatrix(encoded.modules, encoded.size);
      assert.equal(decoded.version, encoded.version);
      assert.equal(decoded.ecLevel, tc.ec);
      assert.equal(decoded.mask, encoded.mask);
      assert.equal(decoded.text, tc.content, `${tc.label}: decoded payload must match input`);
    }
  });

  it('builds pixel-snapped scannable QR render specs across all 4 Kobo models and rejects oversized payloads', () => {
    for (const device of PREVIEW_DEVICES) {
      const maxWidthPt = (device.width / device.ppi) * 72 - 48;
      for (const size of ['sm', 'md', 'lg'] as const) {
        const spec = buildQrCodeRenderSpec({
          content: 'WIFI:T:WPA;S:HomeStudio;P:20261224;;',
          size,
          ecLevel: 'M',
          device,
          maxWidthPt,
        });
        assert.equal(spec.mode, 'scannable', `${device.name} (${size}) should be scannable`);
        assert.equal(Number.isInteger(spec.unitPx), true);
        assert.ok(spec.unitPx >= 2);
        assert.ok(spec.boxSizePt <= maxWidthPt + 0.01);
        assert.ok(spec.rects.length > 0);
      }
    }

    const empty = buildQrCodeRenderSpec({
      content: '   ',
      size: 'md',
      ecLevel: 'M',
      device: PREVIEW_DEVICES[0],
      maxWidthPt: 200,
    });
    assert.equal(empty.mode, 'empty');

    const tooLong = buildQrCodeRenderSpec({
      content: 'X'.repeat(getMaxQrByteCapacity('Q') + 10),
      size: 'md',
      ecLevel: 'Q',
      device: PREVIEW_DEVICES[0],
      maxWidthPt: 200,
    });
    assert.equal(tooLong.mode, 'invalid');
    assert.equal(tooLong.errorCode, 'too-long');
    assert.ok(tooLong.errorMessage?.includes('內容過長'));
  });
});
