import type { BarcodeType, DeviceSpec } from './types.js';

/**
 * 條碼模式顯示中繼資料（供前端編輯器與設定中心共用）
 */
export interface BarcodeTypeMeta {
  value: BarcodeType;
  label: string;
  shortLabel: string;
  description: string;
  placeholder: string;
}

export const BARCODE_TYPE_OPTIONS: readonly BarcodeTypeMeta[] = [
  {
    value: 'decorative',
    label: '裝飾條碼',
    shortLabel: '裝飾',
    description: '純視覺復古熱感紙條碼（不可掃描），下方可填日期或編號。',
    placeholder: '2026  1223  0008  EINK',
  },
  {
    value: 'tw-carrier',
    label: '手機載具',
    shortLabel: '手機載具',
    description: '台灣財政部電子發票手機條碼（Code 39 無檢查碼，/ 開頭共 8 碼）。',
    placeholder: '/ABC123+',
  },
  {
    value: 'code128',
    label: '通用條碼',
    shortLabel: '通用條碼',
    description: 'Code 128 一維條碼，適用會員編號、借書證與一般英數條碼。',
    placeholder: '0912345678',
  },
  {
    value: 'none',
    label: '隱藏條碼',
    shortLabel: '隱藏',
    description: '不顯示條碼，將更多版面空間留給清單內容。',
    placeholder: '',
  },
] as const;

export type BarcodeErrorCode =
  | 'empty'
  | 'missing-slash'
  | 'invalid-length'
  | 'invalid-chars'
  | 'too-wide';

export type BarcodeValidationResult =
  | {
      ok: true;
      type: BarcodeType;
      normalized: string;
    }
  | {
      ok: false;
      type: BarcodeType;
      normalized: string;
      code: BarcodeErrorCode;
      message: string;
    };

export interface EncodedBarcode {
  symbology: 'code39' | 'code128';
  /** 交替出現的 bar / space 模組寬度（長度必為奇數，起點與終點皆為黑條） */
  runs: number[];
  /** 黑條座標與寬度（以整數模組為單位） */
  bars: Array<{ x: number; w: number }>;
  /** 符號本體總模組數（不含兩側留白） */
  symbolModules: number;
  /** 單側最小留白模組數 */
  quietModules: number;
}

export interface BarcodeRenderSpec {
  mode: 'none' | 'decorative' | 'scannable' | 'invalid';
  type: BarcodeType;
  typeLabel: string;
  displayText: string;
  symbology?: 'code39' | 'code128';
  /** 黑條位置與寬度（以整數模組計） */
  bars: Array<{ x: number; w: number }>;
  /** 單一窄模組寬度（pt，已鎖定至裝置整數實體像素） */
  unitPt: number;
  /** 單一窄模組實體像素寬度 */
  unitPx: number;
  /** 單一窄模組實體寬度（mm） */
  xDimMm: number;
  /** 條碼本體寬度（pt） */
  barsWidthPt: number;
  /** 左側留白（pt） */
  quietLeftPt: number;
  /** 右側留白（pt） */
  quietRightPt: number;
  /** 條碼高度（pt） */
  heightPt: number;
  /** 驗證失敗時的明確提示 */
  errorCode?: BarcodeErrorCode;
  errorMessage?: string;
}

export function getBarcodeTypeLabel(type: BarcodeType): string {
  return BARCODE_TYPE_OPTIONS.find((opt) => opt.value === type)?.label ?? '裝飾條碼';
}

export function normalizeBarcodeInput(type: BarcodeType, rawValue: string): string {
  switch (type) {
    case 'none':
      return '';
    case 'tw-carrier':
      return rawValue.trim().replace(/\s+/g, '').toUpperCase();
    case 'code128':
      return rawValue.trim();
    case 'decorative':
    default:
      return rawValue.trim();
  }
}

export function validateBarcodeValue(type: BarcodeType, rawValue: string): BarcodeValidationResult {
  const normalized = normalizeBarcodeInput(type, rawValue);

  if (type === 'none' || type === 'decorative') {
    return { ok: true, type, normalized };
  }

  if (type === 'tw-carrier') {
    if (!normalized) {
      return {
        ok: false,
        type,
        normalized,
        code: 'empty',
        message: '請輸入 8 碼手機載具（例：/ABC123+）',
      };
    }
    if (!normalized.startsWith('/')) {
      return {
        ok: false,
        type,
        normalized,
        code: 'missing-slash',
        message: '手機載具須以「/」開頭（共 8 碼，例：/ABC123+）',
      };
    }
    if (normalized.length !== 8) {
      return {
        ok: false,
        type,
        normalized,
        code: 'invalid-length',
        message: `手機載具須為 8 碼（目前 ${normalized.length} 碼，含開頭「/」）`,
      };
    }
    if (!/^\/[0-9A-Z.\-+]{7}$/.test(normalized)) {
      return {
        ok: false,
        type,
        normalized,
        code: 'invalid-chars',
        message: '手機載具僅支援大寫英文字母、數字與「.」「-」「+」',
      };
    }
    return { ok: true, type, normalized };
  }

  // code128
  if (!normalized) {
    return {
      ok: false,
      type,
      normalized,
      code: 'empty',
      message: '請輸入通用條碼內容（支援半形英數與常用符號）',
    };
  }
  if (!/^[\x20-\x7E]+$/.test(normalized)) {
    return {
      ok: false,
      type,
      normalized,
      code: 'invalid-chars',
      message: '通用條碼僅支援半形英文字母、數字與標準符號，不支援中文或全形字元',
    };
  }
  return { ok: true, type, normalized };
}

// ── Code 39（ISO/IEC 16388，標準無檢查碼，台灣財政部手機載具規格）────────────
// 每字元 9 個元素（5 黑條 4 白縫，其中 3 寬 6 窄），寬窄比採 3:1（確保皆為整數像素）
const CODE39_WIDE_RATIO = 3;

const CODE39_PATTERNS: Readonly<Record<string, string>> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  $: 'nwnwnwnnn',
  '/': 'nwnwnnnwn',
  '+': 'nwnnnwnwn',
  '%': 'nnnwnwnwn',
  '*': 'nwnnwnwnn',
};

function runsToBars(runs: number[]): { bars: Array<{ x: number; w: number }>; totalModules: number } {
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 0;
  for (let i = 0; i < runs.length; i++) {
    const w = runs[i];
    if (i % 2 === 0) {
      bars.push({ x: cursor, w });
    }
    cursor += w;
  }
  return { bars, totalModules: cursor };
}

export function encodeCode39(payload: string): EncodedBarcode {
  const full = `*${payload}*`;
  const runs: number[] = [];

  for (let c = 0; c < full.length; c++) {
    const ch = full[c];
    const pattern = CODE39_PATTERNS[ch];
    if (!pattern) {
      throw new Error(`Code 39 不支援字元：${ch}`);
    }
    if (c > 0) {
      // 字元間隙為 1 個窄白縫
      runs.push(1);
    }
    for (let i = 0; i < pattern.length; i++) {
      runs.push(pattern[i] === 'w' ? CODE39_WIDE_RATIO : 1);
    }
  }

  const { bars, totalModules } = runsToBars(runs);
  return {
    symbology: 'code39',
    runs,
    bars,
    symbolModules: totalModules,
    quietModules: 10,
  };
}

// ── Code 128（ISO/IEC 15417，支援 Code Set B / C 自動壓縮）────────────────────
// 索引 0–105 為 6 元素（總和 11 模組），索引 106（STOP）為 7 元素（總和 13 模組）
export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const CODE128_CODE_C = 99;
const CODE128_CODE_B = 100;
const CODE128_START_B = 104;
const CODE128_START_C = 105;
const CODE128_STOP = 106;

function countLeadingDigits(str: string, startIndex: number): number {
  let count = 0;
  while (startIndex + count < str.length) {
    const code = str.charCodeAt(startIndex + count);
    if (code < 48 || code > 57) break;
    count += 1;
  }
  return count;
}

export function buildCode128Values(payload: string): number[] {
  if (payload.length === 0) {
    throw new Error('Code 128 內容不可為空');
  }
  for (let i = 0; i < payload.length; i++) {
    const chCode = payload.charCodeAt(i);
    if (chCode < 32 || chCode > 126) {
      throw new Error(`Code 128 不支援字元碼：${chCode}`);
    }
  }

  const values: number[] = [];
  const leadingDigits = countLeadingDigits(payload, 0);
  const startWithC =
    leadingDigits >= 4 && (leadingDigits === payload.length ? leadingDigits % 2 === 0 : leadingDigits >= 4);

  let mode: 'B' | 'C' = startWithC ? 'C' : 'B';
  values.push(mode === 'C' ? CODE128_START_C : CODE128_START_B);

  let idx = 0;
  while (idx < payload.length) {
    if (mode === 'C') {
      const digits = countLeadingDigits(payload, idx);
      if (digits >= 2) {
        values.push(Number(payload.slice(idx, idx + 2)));
        idx += 2;
      } else {
        mode = 'B';
        values.push(CODE128_CODE_B);
      }
    } else {
      const digits = countLeadingDigits(payload, idx);
      const canUseC =
        digits >= 6 || (digits >= 4 && digits % 2 === 0 && idx + digits === payload.length);
      if (canUseC) {
        mode = 'C';
        values.push(CODE128_CODE_C);
      } else {
        values.push(payload.charCodeAt(idx) - 32);
        idx += 1;
      }
    }
  }

  // Mod 103 加權檢查碼
  let checksum = values[0];
  for (let i = 1; i < values.length; i++) {
    checksum += values[i] * i;
  }
  values.push(checksum % 103);
  values.push(CODE128_STOP);
  return values;
}

export function encodeCode128(payload: string): EncodedBarcode {
  const values = buildCode128Values(payload);
  const runs: number[] = [];

  for (const val of values) {
    const pattern = CODE128_PATTERNS[val];
    for (let i = 0; i < pattern.length; i++) {
      runs.push(Number(pattern[i]));
    }
  }

  const { bars, totalModules } = runsToBars(runs);
  return {
    symbology: 'code128',
    runs,
    bars,
    symbolModules: totalModules,
    quietModules: 10,
  };
}

// ── 實體像素對齊與版面規格計算 ──────────────────────────────────────────────
const DECORATIVE_HEIGHT_PT = 14;
const SCANNABLE_HEIGHT_PT = 28; // 約 9.9 mm，符合 POS 光學與雷射掃描槍穩定識別高度
const MIN_SCANNABLE_X_DIM_MM = 0.165; // 約 2px @ 300ppi
const MAX_SCANNABLE_X_DIM_MM = 0.36; // 約 4px @ 300ppi、3px @ 227ppi，確保 8 碼載具約 5.4 cm

export interface BuildBarcodeRenderSpecOptions {
  type: BarcodeType;
  value: string;
  device: Pick<DeviceSpec, 'width' | 'ppi'>;
  /** 可用內容寬度（pt，已扣除頁面左右邊距） */
  maxWidthPt: number;
  /** 覆寫實掃條碼高度（pt） */
  scannableHeightPt?: number;
}

export function buildBarcodeRenderSpec(options: BuildBarcodeRenderSpecOptions): BarcodeRenderSpec {
  const { type, value, device, maxWidthPt } = options;
  const typeLabel = getBarcodeTypeLabel(type);
  const validation = validateBarcodeValue(type, value);

  if (type === 'none') {
    return {
      mode: 'none',
      type,
      typeLabel,
      displayText: '',
      bars: [],
      unitPt: 0,
      unitPx: 0,
      xDimMm: 0,
      barsWidthPt: 0,
      quietLeftPt: 0,
      quietRightPt: 0,
      heightPt: 0,
    };
  }

  if (type === 'decorative') {
    return {
      mode: 'decorative',
      type,
      typeLabel,
      displayText: validation.normalized,
      bars: [],
      unitPt: 0,
      unitPx: 0,
      xDimMm: 0,
      barsWidthPt: 0,
      quietLeftPt: 0,
      quietRightPt: 0,
      heightPt: DECORATIVE_HEIGHT_PT,
    };
  }

  if (!validation.ok) {
    return {
      mode: 'invalid',
      type,
      typeLabel,
      displayText: validation.normalized,
      bars: [],
      unitPt: 0,
      unitPx: 0,
      xDimMm: 0,
      barsWidthPt: 0,
      quietLeftPt: 0,
      quietRightPt: 0,
      heightPt: options.scannableHeightPt ?? SCANNABLE_HEIGHT_PT,
      errorCode: validation.code,
      errorMessage: validation.message,
    };
  }

  const encoded =
    type === 'tw-carrier'
      ? encodeCode39(validation.normalized)
      : encodeCode128(validation.normalized);

  const ptPerPx = 72 / device.ppi;
  const maxWidthPx = Math.floor(maxWidthPt / ptPerPx);
  const totalModulesWithQuiet = encoded.symbolModules + encoded.quietModules * 2;

  const minUnitPx = Math.max(2, Math.ceil((MIN_SCANNABLE_X_DIM_MM / 25.4) * device.ppi));
  const maxUnitPx = Math.max(minUnitPx, Math.floor((MAX_SCANNABLE_X_DIM_MM / 25.4) * device.ppi));

  const fitUnitPx = Math.floor(maxWidthPx / totalModulesWithQuiet);
  if (fitUnitPx < minUnitPx) {
    return {
      mode: 'invalid',
      type,
      typeLabel,
      displayText: validation.normalized,
      symbology: encoded.symbology,
      bars: [],
      unitPt: 0,
      unitPx: 0,
      xDimMm: 0,
      barsWidthPt: 0,
      quietLeftPt: 0,
      quietRightPt: 0,
      heightPt: options.scannableHeightPt ?? SCANNABLE_HEIGHT_PT,
      errorCode: 'too-wide',
      errorMessage: '條碼內容過長，在目前螢幕寬度下線條過細、無法可靠掃描，請縮短內容',
    };
  }

  const unitPx = Math.min(fitUnitPx, maxUnitPx);
  const unitPt = unitPx * ptPerPx;
  const xDimMm = Number(((unitPx / device.ppi) * 25.4).toFixed(3));
  const barsWidthPx = encoded.symbolModules * unitPx;
  const quietLeftPx = encoded.quietModules * unitPx;
  let quietRightPx = encoded.quietModules * unitPx;

  // 若總寬度與裝置寬度奇偶不同，右側補 1px 留白，確保置中排版時每條黑線落在整數實體像素邊界
  const totalBoxPx = quietLeftPx + barsWidthPx + quietRightPx;
  if ((device.width - totalBoxPx) % 2 !== 0 && totalBoxPx + 1 <= maxWidthPx) {
    quietRightPx += 1;
  }

  return {
    mode: 'scannable',
    type,
    typeLabel,
    displayText: validation.normalized,
    symbology: encoded.symbology,
    bars: encoded.bars,
    unitPt,
    unitPx,
    xDimMm,
    barsWidthPt: barsWidthPx * ptPerPx,
    quietLeftPt: quietLeftPx * ptPerPx,
    quietRightPt: quietRightPx * ptPerPx,
    heightPt: options.scannableHeightPt ?? SCANNABLE_HEIGHT_PT,
  };
}
