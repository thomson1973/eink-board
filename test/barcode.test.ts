import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PREVIEW_DEVICES } from '../server/device/kobo-models.js';
import {
  buildBarcodeRenderSpec,
  buildCode128Values,
  CODE128_PATTERNS,
  encodeCode128,
  encodeCode39,
  normalizeBarcodeInput,
  validateBarcodeValue,
} from '../shared/barcode.js';

/** 將 Code 39 的 runs 反向解碼，驗證編碼完全符合 ISO/IEC 16388 無檢查碼規範 */
function decodeCode39Runs(runs: number[]): string {
  const reverseMap: Record<string, string> = {
    nnnwwnwnn: '0',
    wnnwnnnnw: '1',
    nnwwnnnnw: '2',
    wnwwnnnnn: '3',
    nnnwwnnnw: '4',
    wnnwwnnnn: '5',
    nnwwwnnnn: '6',
    nnnwnnwnw: '7',
    wnnwnnwnn: '8',
    nnwwnnwnn: '9',
    wnnnnwnnw: 'A',
    nnwnnwnnw: 'B',
    wnwnnwnnn: 'C',
    nnnnwwnnw: 'D',
    wnnnwwnnn: 'E',
    nnwnwwnnn: 'F',
    nnnnnwwnw: 'G',
    wnnnnwwnn: 'H',
    nnwnnwwnn: 'I',
    nnnnwwwnn: 'J',
    wnnnnnnww: 'K',
    nnwnnnnww: 'L',
    wnwnnnnwn: 'M',
    nnnnwnnww: 'N',
    wnnnwnnwn: 'O',
    nnwnwnnwn: 'P',
    nnnnnnwww: 'Q',
    wnnnnnwwn: 'R',
    nnwnnnwwn: 'S',
    nnnnwnwwn: 'T',
    wwnnnnnnw: 'U',
    nwwnnnnnw: 'V',
    wwwnnnnnn: 'W',
    nwnnwnnnw: 'X',
    wwnnwnnnn: 'Y',
    nwwnwnnnn: 'Z',
    nwnnnnwnw: '-',
    wwnnnnwnn: '.',
    nwwnnnwnn: ' ',
    nwnwnwnnn: '$',
    nwnwnnnwn: '/',
    nwnnnwnwn: '+',
    nnnwnwnwn: '%',
    nwnnwnwnn: '*',
  };

  assert.equal((runs.length + 1) % 10, 0, 'Code 39 runs length must be 10k - 1');
  const charCount = (runs.length + 1) / 10;
  let decoded = '';

  for (let c = 0; c < charCount; c++) {
    const start = c * 10;
    const chunk = runs.slice(start, start + 9);
    const key = chunk.map((w) => (w === 3 ? 'w' : w === 1 ? 'n' : '?')).join('');
    const ch = reverseMap[key];
    assert.ok(ch, `Unknown Code 39 pattern at index ${c}: ${key}`);
    decoded += ch;
    if (c < charCount - 1) {
      assert.equal(runs[start + 9], 1, 'Inter-character gap must be 1 narrow space');
    }
  }
  return decoded;
}

/** 將 Code 128 的 runs 反向解碼並驗證 Mod-103 檢查碼 */
function decodeCode128Runs(runs: number[]): string {
  const patternToVal = new Map<string, number>();
  CODE128_PATTERNS.forEach((p, idx) => patternToVal.set(p, idx));

  assert.ok(runs.length >= 19, 'Code 128 runs too short');
  assert.equal((runs.length - 7) % 6, 0, 'Code 128 runs must be 6k + 7');

  const stopPattern = runs.slice(runs.length - 7).join('');
  assert.equal(patternToVal.get(stopPattern), 106, 'Missing Code 128 STOP pattern');

  const codes: number[] = [];
  for (let i = 0; i < runs.length - 7; i += 6) {
    const p = runs.slice(i, i + 6).join('');
    const val = patternToVal.get(p);
    assert.notEqual(val, undefined, `Unknown Code 128 pattern: ${p}`);
    codes.push(val!);
  }

  // 驗證 Mod 103 檢查碼
  const checkDigit = codes.pop()!;
  let weighted = codes[0];
  for (let i = 1; i < codes.length; i++) {
    weighted += codes[i] * i;
  }
  assert.equal(weighted % 103, checkDigit, 'Invalid Code 128 Mod-103 checksum');

  let mode: 'B' | 'C' = codes[0] === 105 ? 'C' : 'B';
  assert.ok(codes[0] === 104 || codes[0] === 105, 'Expected Start B or Start C');

  let out = '';
  for (let i = 1; i < codes.length; i++) {
    const v = codes[i];
    if (mode === 'B') {
      if (v === 99) {
        mode = 'C';
      } else {
        out += String.fromCharCode(v + 32);
      }
    } else {
      if (v === 100) {
        mode = 'B';
      } else {
        out += String(v).padStart(2, '0');
      }
    }
  }
  return out;
}

describe('Shared Barcode Engine (Code 39 & Code 128)', () => {
  it('verifies CODE128_PATTERNS mathematical invariants (sum=11, even bars, odd spaces, unique)', () => {
    assert.equal(CODE128_PATTERNS.length, 107);
    const seen = new Set<string>();

    for (let i = 0; i < 106; i++) {
      const p = CODE128_PATTERNS[i];
      assert.equal(p.length, 6, `Pattern ${i} length`);
      assert.equal(seen.has(p), false, `Duplicate Code 128 pattern at ${i}`);
      seen.add(p);

      const nums = p.split('').map(Number);
      const barSum = nums[0] + nums[2] + nums[4];
      const spaceSum = nums[1] + nums[3] + nums[5];
      assert.equal(barSum + spaceSum, 11, `Pattern ${i} module sum must be 11`);
      assert.equal(barSum % 2, 0, `Pattern ${i} bar sum must be even`);
      assert.equal(spaceSum % 2, 1, `Pattern ${i} space sum must be odd`);
    }

    const stop = CODE128_PATTERNS[106];
    assert.equal(stop, '2331112');
    assert.equal(
      stop
        .split('')
        .map(Number)
        .reduce((a, b) => a + b, 0),
      13,
    );
  });

  it('normalizes and validates Taiwan mobile carrier, Code 128, decorative, and none modes', () => {
    assert.equal(normalizeBarcodeInput('tw-carrier', '  /abc 123+ '), '/ABC123+');
    assert.deepEqual(validateBarcodeValue('tw-carrier', '/abc123+'), {
      ok: true,
      type: 'tw-carrier',
      normalized: '/ABC123+',
    });
    assert.deepEqual(validateBarcodeValue('tw-carrier', '/A1.B-2+'), {
      ok: true,
      type: 'tw-carrier',
      normalized: '/A1.B-2+',
    });

    const missingSlash = validateBarcodeValue('tw-carrier', 'ABC12345');
    assert.equal(missingSlash.ok, false);
    if (!missingSlash.ok) assert.equal(missingSlash.code, 'missing-slash');

    const badLen = validateBarcodeValue('tw-carrier', '/ABC12');
    assert.equal(badLen.ok, false);
    if (!badLen.ok) assert.equal(badLen.code, 'invalid-length');

    const badChars = validateBarcodeValue('tw-carrier', '/ABC123$');
    assert.equal(badChars.ok, false);
    if (!badChars.ok) assert.equal(badChars.code, 'invalid-chars');

    const code128Ok = validateBarcodeValue('code128', ' Member-0912345678 ');
    assert.equal(code128Ok.ok, true);
    if (code128Ok.ok) assert.equal(code128Ok.normalized, 'Member-0912345678');

    const code128Zh = validateBarcodeValue('code128', '會員12345');
    assert.equal(code128Zh.ok, false);
    if (!code128Zh.ok) assert.equal(code128Zh.code, 'invalid-chars');

    assert.equal(validateBarcodeValue('decorative', '隨意文字 2026').ok, true);
    assert.equal(validateBarcodeValue('none', 'anything').ok, true);
  });

  it('round-trip encodes and decodes Taiwan mobile carrier in Code 39 without check digit', () => {
    const samples = ['/ABC123+', '/0000000', '/Z9.-+AB', '/THOM.01'];
    for (const sample of samples) {
      const encoded = encodeCode39(sample);
      assert.equal(encoded.symbology, 'code39');
      assert.equal(encoded.runs.length % 2, 1, 'runs must start and end with a black bar');
      // 10 字元（* + 8 碼 + *）* 15 模組 + 9 字元間隙 = 159 模組
      assert.equal(encoded.symbolModules, 159);
      assert.equal(decodeCode39Runs(encoded.runs), `*${sample}*`);
    }
  });

  it('round-trip encodes and decodes Code 128 across Code B, Code C, and mixed strings', () => {
    const samples = [
      '0912345678',
      '091234567',
      'KOBO-2026',
      'Card#98765432',
      'AB12345678CD',
      'aB!@# 123',
    ];
    for (const sample of samples) {
      const encoded = encodeCode128(sample);
      assert.equal(encoded.symbology, 'code128');
      assert.equal(encoded.runs.length % 2, 1);
      assert.equal(decodeCode128Runs(encoded.runs), sample);
    }

    // 純偶數位數字應自動以 Start C（105）壓縮
    const numericVals = buildCode128Values('0912345678');
    assert.equal(numericVals[0], 105);
    assert.equal(numericVals.length, 1 + 5 + 1 + 1); // Start C + 5 pairs + checksum + STOP
  });

  it('builds pixel-snapped scannable render specs across all 4 Kobo models and rejects overly long strings', () => {
    for (const device of PREVIEW_DEVICES) {
      const pageWidthPt = (device.width / device.ppi) * 72;
      const maxWidthPt = pageWidthPt - 30;

      const carrierSpec = buildBarcodeRenderSpec({
        type: 'tw-carrier',
        value: '/abc123+',
        device,
        maxWidthPt,
      });

      assert.equal(carrierSpec.mode, 'scannable', `carrier on ${device.name}`);
      assert.equal(carrierSpec.displayText, '/ABC123+');
      assert.equal(carrierSpec.symbology, 'code39');
      assert.ok(carrierSpec.unitPx >= 2, `unitPx >= 2 on ${device.name}`);
      assert.ok(carrierSpec.xDimMm >= 0.25 && carrierSpec.xDimMm <= 0.36, `xDimMm sweet spot on ${device.name}`);
      assert.ok(carrierSpec.heightPt >= 26, `heightPt scannable on ${device.name}`);

      // 驗證整數實體像素置中對齊（totalBoxPx 與 device.width 同奇偶）
      const ptPerPx = 72 / device.ppi;
      const totalBoxPx = Math.round(
        (carrierSpec.quietLeftPt + carrierSpec.barsWidthPt + carrierSpec.quietRightPt) / ptPerPx,
      );
      assert.equal(
        (device.width - totalBoxPx) % 2,
        0,
        `Centered barcode must land on integer pixel boundaries on ${device.name}`,
      );
    }

    // 超長 Code 128 在 6 吋 Clara 上必須回報 too-wide，不輸出不可掃描的糊線條
    const clara = PREVIEW_DEVICES[0];
    const claraMaxWidthPt = (clara.width / clara.ppi) * 72 - 30;
    const tooLong = buildBarcodeRenderSpec({
      type: 'code128',
      value: 'THIS-IS-AN-EXTREMELY-LONG-BARCODE-STRING-THAT-CANNOT-BE-SCANNED-ON-6-INCH-KOBO',
      device: clara,
      maxWidthPt: claraMaxWidthPt,
    });
    assert.equal(tooLong.mode, 'invalid');
    assert.equal(tooLong.errorCode, 'too-wide');
  });
});
