import {
  formatDotDate,
  formatFocusCardDate,
  getDateParts,
  pad2,
  parseReceiptDateTime,
  WEEKDAYS_ZH,
} from './date-format.js';
import type {
  DeviceSpec,
  FreeformBarConfig,
  FreeformBarcodeBlock,
  FreeformBlock,
  FreeformCalloutBlock,
  FreeformCardData,
  FreeformDateTimeBlock,
  FreeformDateTimeDisplay,
  FreeformDividerBlock,
  FreeformImageBlock,
  FreeformKnownBlock,
  FreeformKnownBlockType,
  FreeformKvBlock,
  FreeformListBlock,
  FreeformPageConfig,
  FreeformQrCodeBlock,
  FreeformSpacerBlock,
  FreeformTextBlock,
} from './types.js';

export const KNOWN_FREEFORM_BLOCK_TYPES = new Set<FreeformKnownBlockType>([
  'text',
  'divider',
  'spacer',
  'list',
  'datetime',
  'image',
  'callout',
  'kv',
  'barcode',
  'qrcode',
]);

export function computeFreeformContentWidthPt(
  device: Pick<DeviceSpec, 'width' | 'ppi'>,
  page: Pick<FreeformPageConfig, 'frame' | 'margin'>,
): number {
  const layoutScale = Math.max(0.85, device.width / device.ppi / (1072 / 300));
  const pageWidthPt = (device.width / device.ppi) * 72;
  const baseMarginPt =
    page.margin === 'compact'
      ? (page.frame === 'none' ? 14 : 19) * layoutScale
      : page.margin === 'generous'
        ? 34 * layoutScale
        : 24 * layoutScale;
  return Math.max(72, pageWidthPt - baseMarginPt * 2);
}

export function isKnownFreeformBlock(block: FreeformBlock): block is FreeformKnownBlock {
  return KNOWN_FREEFORM_BLOCK_TYPES.has(block.type as FreeformKnownBlockType);
}

export function createDefaultFreeformBar(overrides: Partial<FreeformBarConfig> = {}): FreeformBarConfig {
  return {
    enabled: false,
    left: '',
    center: '',
    right: '',
    divider: false,
    ...overrides,
  };
}

export function createDefaultFreeformPage(
  overrides: Partial<Omit<FreeformPageConfig, 'header' | 'footer'>> & {
    header?: Partial<FreeformBarConfig>;
    footer?: Partial<FreeformBarConfig>;
  } = {},
): FreeformPageConfig {
  return {
    theme: overrides.theme ?? 'light',
    frame: overrides.frame ?? 'none',
    margin: overrides.margin ?? 'normal',
    verticalAlign: overrides.verticalAlign ?? 'top',
    header: createDefaultFreeformBar(overrides.header),
    footer: createDefaultFreeformBar(overrides.footer),
  };
}

let blockSeq = 0;

export function generateFreeformBlockId(prefix = 'blk'): string {
  blockSeq += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${blockSeq}`;
}

export function createFreeformBlock(
  type: FreeformKnownBlockType,
  now: Date = new Date(),
): FreeformKnownBlock {
  const id = generateFreeformBlockId(type);
  switch (type) {
    case 'text': {
      const block: FreeformTextBlock = {
        id,
        type: 'text',
        content: '',
        font: 'serif',
        weight: 'regular',
        italic: false,
        size: 'md',
        tone: 'black',
        align: 'left',
      };
      return block;
    }
    case 'divider': {
      const block: FreeformDividerBlock = {
        id,
        type: 'divider',
        style: 'solid',
        widthPct: 100,
        align: 'center',
      };
      return block;
    }
    case 'spacer': {
      const block: FreeformSpacerBlock = {
        id,
        type: 'spacer',
        mode: 'fixed',
        heightPt: 12,
      };
      return block;
    }
    case 'list': {
      const block: FreeformListBlock = {
        id,
        type: 'list',
        style: 'bullet',
        font: 'sans',
        size: 'md',
        align: 'left',
        items: [{ text: '', checked: false }],
      };
      return block;
    }
    case 'datetime': {
      const today = getDateParts(now);
      const block: FreeformDateTimeBlock = {
        id,
        type: 'datetime',
        isoDate: today.isoDate,
        display: 'date-weekday',
        align: 'left',
      };
      return block;
    }
    case 'image': {
      const block: FreeformImageBlock = {
        id,
        type: 'image',
        assetId: null,
        widthPct: 80,
        aspect: '4:3',
        align: 'center',
        imageStyle: 'atkinson',
        cropPosition: 'attention',
        contrast: 1.06,
        whiteClipEnabled: false,
        whiteClip: 248,
        dotScale: 1,
        normalize: false,
        caption: '',
      };
      return block;
    }
    case 'callout': {
      const block: FreeformCalloutBlock = {
        id,
        type: 'callout',
        label: 'NOTE',
        content: '',
        font: 'serif',
        size: 'md',
        align: 'left',
      };
      return block;
    }
    case 'kv': {
      const block: FreeformKvBlock = {
        id,
        type: 'kv',
        style: 'ruled',
        font: 'sans',
        size: 'md',
        items: [{ key: '', value: '' }],
      };
      return block;
    }
    case 'barcode': {
      const block: FreeformBarcodeBlock = {
        id,
        type: 'barcode',
        barcodeType: 'decorative',
        value: '',
        caption: '',
        align: 'center',
      };
      return block;
    }
    case 'qrcode': {
      const block: FreeformQrCodeBlock = {
        id,
        type: 'qrcode',
        content: '',
        caption: '',
        size: 'md',
        ecLevel: 'M',
        align: 'center',
      };
      return block;
    }
  }
}

export interface ResolvedFreeformDateTime {
  valid: boolean;
  raw: string;
  day: string;
  monthYear: string;
  weekdayEn: string;
  weekdayZh: string;
  dateZh: string;
  dotDate: string;
  isoDate: string;
  time: string;
  inlineText: string;
}

export function formatFreeformDateTime(
  isoDate: string,
  display: FreeformDateTimeDisplay,
): ResolvedFreeformDateTime {
  const raw = isoDate.trim();
  if (!raw) {
    return {
      valid: false,
      raw: '',
      day: '',
      monthYear: '',
      weekdayEn: '',
      weekdayZh: '',
      dateZh: '',
      dotDate: '',
      isoDate: '',
      time: '',
      inlineText: '',
    };
  }

  const parsed = parseReceiptDateTime(raw);
  if (!parsed.date) {
    return {
      valid: false,
      raw,
      day: '',
      monthYear: '',
      weekdayEn: '',
      weekdayZh: '',
      dateZh: '',
      dotDate: '',
      isoDate: '',
      time: '',
      inlineText: raw,
    };
  }

  const focus = formatFocusCardDate(parsed.date);
  const dotDate = formatDotDate(parsed.date);
  const isoDateOnly = `${parsed.date.year}-${pad2(parsed.date.month)}-${pad2(parsed.date.day)}`;
  const d = new Date(parsed.date.year, parsed.date.month - 1, parsed.date.day);
  const weekdayZh = WEEKDAYS_ZH[d.getDay()];
  const time = parsed.time ? `${pad2(parsed.time.hour)}:${pad2(parsed.time.minute)}` : '';

  let inlineText: string;
  switch (display) {
    case 'calendar-hero':
      inlineText = `${dotDate} · ${focus.weekdayZh}`;
      break;
    case 'inline-date':
      inlineText = dotDate;
      break;
    case 'date-weekday':
      inlineText = `${dotDate} · ${weekdayZh}`;
      break;
    case 'datetime':
      inlineText = time ? `${dotDate}  ${time}` : dotDate;
      break;
  }

  return {
    valid: true,
    raw,
    day: focus.day,
    monthYear: focus.monthYear,
    weekdayEn: focus.weekdayEn,
    weekdayZh,
    dateZh: focus.weekdayZh,
    dotDate,
    isoDate: isoDateOnly,
    time,
    inlineText,
  };
}

export type FreeformPresetId = 'blank' | 'motto' | 'dark-slogan' | 'daily-checklist' | 'brew-spec';

export interface FreeformStarterPreset {
  id: FreeformPresetId;
  name: string;
  description: string;
  createData: (now?: Date) => FreeformCardData;
}

export function createFreeformPresetData(
  presetId: FreeformPresetId,
  now: Date = new Date(),
): FreeformCardData {
  const today = getDateParts(now);

  switch (presetId) {
    case 'blank':
      return {
        schemaVersion: 1,
        page: createDefaultFreeformPage({
          frame: 'none',
          margin: 'normal',
          verticalAlign: 'top',
        }),
        blocks: [],
      };

    case 'motto':
      return {
        schemaVersion: 1,
        page: createDefaultFreeformPage({
          frame: 'corners',
          margin: 'generous',
          verticalAlign: 'middle',
          header: {
            enabled: true,
            left: '',
            center: 'QUIET DESK MOTTO',
            right: '',
            divider: false,
          },
          footer: {
            enabled: true,
            left: 'EINK PRESS',
            center: '',
            right: today.dotDate,
            divider: false,
          },
        }),
        blocks: [
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: '少即是多，\n把專注留給此刻最重要的事。',
            font: 'serif',
            weight: 'bold',
            size: 'xl',
            tone: 'black',
            align: 'center',
          },
          {
            id: generateFreeformBlockId('spacer'),
            type: 'spacer',
            mode: 'fixed',
            heightPt: 10,
          },
          {
            id: generateFreeformBlockId('divider'),
            type: 'divider',
            style: 'ornament',
            widthPct: 60,
            align: 'center',
          },
          {
            id: generateFreeformBlockId('spacer'),
            type: 'spacer',
            mode: 'fixed',
            heightPt: 8,
          },
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: 'Less, but better. Keep the surface calm and deliberate.',
            font: 'latin-serif',
            weight: 'regular',
            italic: true,
            size: 'sm',
            tone: 'secondary',
            align: 'center',
          },
        ],
      };

    case 'dark-slogan':
      return {
        schemaVersion: 1,
        page: createDefaultFreeformPage({
          theme: 'dark',
          frame: 'thin',
          margin: 'generous',
          verticalAlign: 'middle',
          header: {
            enabled: true,
            left: '',
            center: 'QUIET STATEMENT',
            right: '',
            divider: false,
          },
          footer: {
            enabled: true,
            left: '',
            center: 'ON FOR READING · OFF FOR LIVING',
            right: '',
            divider: false,
          },
        }),
        blocks: [
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: '開著是閱讀，\n關著是生活。',
            font: 'handwriting',
            weight: 'regular',
            size: '2xl',
            tone: 'black',
            align: 'center',
          },
          {
            id: generateFreeformBlockId('spacer'),
            type: 'spacer',
            mode: 'fixed',
            heightPt: 10,
          },
          {
            id: generateFreeformBlockId('divider'),
            type: 'divider',
            style: 'solid',
            widthPct: 30,
            align: 'center',
          },
          {
            id: generateFreeformBlockId('spacer'),
            type: 'spacer',
            mode: 'fixed',
            heightPt: 8,
          },
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: '喚醒時是閱讀器，\n休眠時是安靜的態度。',
            font: 'handwriting',
            weight: 'regular',
            size: 'md',
            tone: 'strong',
            align: 'center',
          },
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: 'On for reading. Off for living.',
            font: 'latin-serif',
            weight: 'regular',
            italic: true,
            size: 'sm',
            tone: 'secondary',
            align: 'center',
          },
        ],
      };

    case 'daily-checklist':
      return {
        schemaVersion: 1,
        page: createDefaultFreeformPage({
          frame: 'thin',
          margin: 'normal',
          verticalAlign: 'top',
          header: {
            enabled: true,
            left: 'DAILY SHEET',
            center: '',
            right: 'FREEFORM',
            divider: true,
          },
          footer: {
            enabled: true,
            left: 'ON FOR READING. OFF FOR LIVING.',
            center: '',
            right: today.cardCode,
            divider: true,
          },
        }),
        blocks: [
          {
            id: generateFreeformBlockId('datetime'),
            type: 'datetime',
            isoDate: today.isoDate,
            display: 'calendar-hero',
            align: 'left',
          },
          {
            id: generateFreeformBlockId('divider'),
            type: 'divider',
            style: 'solid',
            widthPct: 100,
            align: 'left',
          },
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: '今日清單',
            font: 'mono',
            weight: 'bold',
            size: 'xs',
            tone: 'secondary',
            align: 'left',
          },
          {
            id: generateFreeformBlockId('list'),
            type: 'list',
            style: 'checkbox',
            font: 'sans',
            size: 'md',
            align: 'left',
            items: [
              { text: '完成上午 90 分鐘深度工作', checked: true },
              { text: '整理本週閱讀筆記與書摘卡片', checked: false },
              { text: '傍晚出門散步 30 分鐘不帶手機', checked: false },
            ],
          },
          {
            id: generateFreeformBlockId('spacer'),
            type: 'spacer',
            mode: 'flex',
            heightPt: 12,
          },
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: '「保持節奏，不趕時間。」',
            font: 'serif',
            weight: 'regular',
            size: 'sm',
            tone: 'muted',
            align: 'right',
          },
        ],
      };

    case 'brew-spec':
      return {
        schemaVersion: 1,
        page: createDefaultFreeformPage({
          frame: 'double',
          margin: 'normal',
          verticalAlign: 'top',
          header: {
            enabled: true,
            left: 'POUR-OVER SPEC',
            center: '',
            right: 'V60 · 02',
            divider: true,
          },
          footer: {
            enabled: true,
            left: 'SLOW COFFEE BAR',
            center: '',
            right: today.dotDate,
            divider: true,
          },
        }),
        blocks: [
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: '衣索比亞 古吉日曬',
            font: 'serif',
            weight: 'bold',
            size: 'lg',
            tone: 'black',
            align: 'left',
          },
          {
            id: generateFreeformBlockId('text'),
            type: 'text',
            content: 'Ethiopia Guji Natural · Light Roast',
            font: 'latin-serif',
            weight: 'regular',
            italic: true,
            size: 'sm',
            tone: 'secondary',
            align: 'left',
          },
          {
            id: generateFreeformBlockId('divider'),
            type: 'divider',
            style: 'solid',
            widthPct: 100,
            align: 'left',
          },
          {
            id: generateFreeformBlockId('kv'),
            type: 'kv',
            style: 'ruled',
            font: 'sans',
            size: 'md',
            items: [
              { key: '粉量 / 水量', value: '15g / 240ml (1:16)' },
              { key: '水溫', value: '91°C' },
              { key: '研磨度', value: '中細研磨（C40 24 格）' },
              { key: '悶蒸', value: '45ml · 0:00 – 0:35' },
              { key: '總萃取時間', value: '2:15 – 2:30' },
            ],
          },
          {
            id: generateFreeformBlockId('spacer'),
            type: 'spacer',
            mode: 'fixed',
            heightPt: 8,
          },
          {
            id: generateFreeformBlockId('callout'),
            type: 'callout',
            label: 'TASTING NOTE',
            content: '溫熱時帶白桃與茉莉花香，降溫後轉為溫潤莓果甜感；收尾乾淨不澀。',
            font: 'serif',
            size: 'sm',
            align: 'left',
          },
        ],
      };
  }
}

export const FREEFORM_STARTER_PRESETS: FreeformStarterPreset[] = [
  {
    id: 'blank',
    name: '空白畫布',
    description: '無框線空白起點，從零自由組裝積木',
    createData: (now) => createFreeformPresetData('blank', now),
  },
  {
    id: 'motto',
    name: '極簡座右銘',
    description: '四角飾角框＋垂直置中明體金句與裝飾線',
    createData: (now) => createFreeformPresetData('motto', now),
  },
  {
    id: 'dark-slogan',
    name: '深墨手寫標語',
    description: '深墨反白紙面＋大字手寫標語與克制飾線（適合少量元素）',
    createData: (now) => createFreeformPresetData('dark-slogan', now),
  },
  {
    id: 'daily-checklist',
    name: '極簡每日清單',
    description: '日曆大字日期＋勾選清單＋彈性底部備忘',
    createData: (now) => createFreeformPresetData('daily-checklist', now),
  },
  {
    id: 'brew-spec',
    name: '手沖參數表',
    description: '雙細框＋左右鍵值參數表＋左直線風味備忘框',
    createData: (now) => createFreeformPresetData('brew-spec', now),
  },
];
