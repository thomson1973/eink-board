import { join } from 'node:path';
import { z } from 'zod';
import { buildBarcodeRenderSpec } from '../../shared/barcode.js';
import { getDateParts } from '../../shared/date-format.js';
import {
  computeFreeformContentWidthPt,
  createDefaultFreeformBar,
  createFreeformPresetData,
  formatFreeformDateTime,
} from '../../shared/freeform.js';
import { buildQrCodeRenderSpec } from '../../shared/qrcode.js';
import {
  BARCODE_TYPES,
  type BarcodeType,
  type DeviceSpec,
  type FreeformBarcodeBlock,
  type FreeformBlock,
  type FreeformCardData,
  type FreeformDateTimeBlock,
  type FreeformImageAspect,
  type FreeformImageBlock,
  type FreeformImageWidth,
  type FreeformQrCodeBlock,
  type ImageCropPosition,
  type ImageDitherStyle,
  type TemplateId,
  type TemplateMeta,
} from '../../shared/types.js';
import { BUNDLED_ASSETS_DIR, TYPST_TEMPLATES_DIR } from '../config/paths.js';

export interface ImageSlotComputation {
  /** 槽位識別鍵（單圖模板預設 'primary'；多圖模板如 freeform 為積木 id） */
  slotId?: string;
  /** 此槽位指定的資產 ID（多圖模板使用；單圖模板為 undefined，由請求頂層 assetId 提供） */
  assetId?: string | null;
  widthPx: number;
  heightPx: number;
  virtualPath: string;
  mode: ImageDitherStyle;
  position: ImageCropPosition;
  dotScale: number;
  normalize: boolean;
  contrast: number;
  whiteClip: number;
  sharpen: boolean;
  defaultBundledPath: string | null;
  /** 若指定 assetId 但找不到資產時，允許優雅降級為 missing 狀態而非中斷渲染 */
  allowMissing?: boolean;
}

export type ResolvedImageSlotStatus = 'ready' | 'empty' | 'missing';

export interface ResolvedImageSlot extends ImageSlotComputation {
  slotId: string;
  status: ResolvedImageSlotStatus;
  resolvedVirtualPath: string | null;
  ditherCached: boolean;
}

export interface TemplatePlugin {
  meta: TemplateMeta;
  typstFilePath: string;
  schema: z.ZodTypeAny;
  emptyTitle: string;
  createEmptyData: () => Record<string, unknown>;
  /** 單圖槽位（既有單圖模板向後相容介面） */
  computeImageSlot?: (device: DeviceSpec, parsedData: Record<string, unknown>) => ImageSlotComputation;
  /** 多圖槽位（支援單卡同時渲染 0..N 張圖片與缺圖佔位降級） */
  computeImageSlots?: (device: DeviceSpec, parsedData: Record<string, unknown>) => ImageSlotComputation[];
  buildTypstInput: (
    device: DeviceSpec,
    parsedData: Record<string, unknown>,
    imageSlot?: ResolvedImageSlot,
    imageSlots?: ResolvedImageSlot[],
  ) => Record<string, unknown>;
}

function getTodayParts() {
  return getDateParts();
}

// ── 01 廚房高對比食譜卡 Schema ──────────────────────────────────────────────
const recipeKitchenSchema = z.object({
  cardNo: z.string().default(''),
  title: z.string().default(''),
  subtitle: z.string().default(''),
  prepTime: z.string().default(''),
  cookTime: z.string().default(''),
  servings: z.string().default(''),
  ingredients: z
    .array(
      z.object({
        name: z.string(),
        amount: z.string(),
      }),
    )
    .default([]),
  steps: z
    .array(
      z.object({
        title: z.string(),
        time: z.string().default(''),
        body: z.string(),
      }),
    )
    .default([]),
  tip: z.string().default(''),
  source: z.string().default(''),
});

// ── 02 書桌專注工作卡 Schema ────────────────────────────────────────────────
const focusCardSchema = z.object({
  day: z.string().default(''),
  monthYear: z.string().default(''),
  weekdayEn: z.string().default(''),
  weekdayZh: z.string().default(''),
  intention: z.string().default(''),
  tasks: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string().default(''),
        tag: z.string().default(''),
        primary: z.boolean().default(false),
        done: z.boolean().default(false),
      }),
    )
    .default([]),
  notes: z.array(z.string()).default([]),
  cardCode: z.string().default(''),
});

// ── 03 熱感紙採買便條 Schema ────────────────────────────────────────────────
const marketReceiptSchema = z.object({
  storeName: z.string().default(''),
  storeSubtitle: z.string().default(''),
  date: z.string().default(''),
  orderNo: z.string().default(''),
  sections: z
    .array(
      z.object({
        category: z.string(),
        items: z.array(
          z.object({
            name: z.string(),
            memo: z.string().default(''),
            qty: z.string().default(''),
          }),
        ),
      }),
    )
    .default([]),
  reminder: z.string().default(''),
  barcodeType: z.enum(BARCODE_TYPES).catch('decorative').default('decorative'),
  barcodeLabel: z.string().default(''),
  footerNote: z.string().default(''),
});

// ── 04 藝廊攝影海報 Schema ──────────────────────────────────────────────────
const galleryPosterSchema = z.object({
  badge: z.string().default(''),
  date: z.string().default(''),
  location: z.string().default(''),
  title: z.string().default(''),
  subtitle: z.string().default(''),
  plateNo: z.string().default(''),
  caption: z.string().default(''),
  credit: z.string().default(''),
  imageStyle: z.enum(['atkinson', 'grayscale-16']).default('atkinson'),
  cropPosition: z.enum(['attention', 'centre', 'entropy']).default('attention'),
  dotScale: z.union([z.literal(1), z.literal(2)]).default(1),
  contrast: z.number().min(0.7).max(1.5).default(1.06),
  normalize: z.boolean().default(true),
});

// ── 05 季節插畫金句海報 Schema ──────────────────────────────────────────────
const botanicalPosterSchema = z.object({
  termZh: z.string().default(''),
  termEn: z.string().default(''),
  date: z.string().default(''),
  quote: z.string().default(''),
  quoteEn: z.string().default(''),
  quoteFont: z.enum(['serif-bold', 'handwriting']).catch('serif-bold').default('serif-bold'),
  author: z.string().default(''),
  colophon: z.string().default(''),
  imageStyle: z.enum(['atkinson', 'grayscale-16']).default('atkinson'),
  cropPosition: z.enum(['attention', 'centre', 'entropy']).default('centre'),
  whiteClipEnabled: z.boolean().default(true),
  whiteClip: z.number().min(200).max(255).default(244),
  contrast: z.number().min(0.7).max(1.5).default(1.12),
});

// ── 06 活版書摘筆記卡 Schema ────────────────────────────────────────────────
const readingExcerptSchema = z.object({
  eyebrow: z.string().default(''),
  quote: z.string().default(''),
  note: z.string().default(''),
  bookTitle: z.string().default(''),
  author: z.string().default(''),
  chapter: z.string().default(''),
  progress: z.string().default(''),
  date: z.string().default(''),
  align: z.enum(['left', 'center']).default('left'),
  frameStyle: z.enum(['corners', 'notched', 'minimal']).default('corners'),
  quoteFont: z
    .enum(['serif-bold', 'sans-medium', 'serif-regular', 'handwriting'])
    .catch('serif-bold')
    .default('serif-bold'),
  fontSize: z.enum(['auto', 'large', 'medium', 'compact']).default('auto'),
});

// ── 07 自由版型工作台 Schema（寬鬆讀取 + 未知積木安全降級） ─────────────────────
const objectOrEmpty = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

const freeformBarSchema = z.preprocess(
  objectOrEmpty,
  z.object({
    enabled: z.boolean().catch(false),
    left: z.string().catch(''),
    center: z.string().catch(''),
    right: z.string().catch(''),
    divider: z.boolean().catch(false),
  }),
);

const freeformPageSchema = z.preprocess(
  objectOrEmpty,
  z.object({
    theme: z.enum(['light', 'dark']).catch('light'),
    frame: z.enum(['none', 'thin', 'double', 'corners', 'notched']).catch('none'),
    margin: z.enum(['compact', 'normal', 'generous']).catch('normal'),
    verticalAlign: z.enum(['top', 'middle', 'bottom']).catch('top'),
    header: freeformBarSchema.catch(createDefaultFreeformBar()),
    footer: freeformBarSchema.catch(createDefaultFreeformBar()),
  }),
);

const freeformAlignSchema = z.enum(['left', 'center', 'right']).catch('left');

const freeformTextBlockSchema = z.object({
  id: z.string(),
  type: z.literal('text'),
  content: z.string().catch(''),
  font: z.enum(['serif', 'sans', 'mono', 'latin-serif', 'handwriting']).catch('serif'),
  weight: z.enum(['regular', 'medium', 'bold']).catch('regular'),
  italic: z.boolean().catch(false),
  size: z.enum(['xs', 'sm', 'md', 'lg', 'xl', '2xl']).catch('md'),
  tone: z.enum(['black', 'strong', 'secondary', 'muted']).catch('black'),
  align: freeformAlignSchema,
});

const freeformDividerBlockSchema = z.object({
  id: z.string(),
  type: z.literal('divider'),
  style: z.enum(['solid', 'dashed', 'double', 'ornament']).catch('solid'),
  widthPct: z
    .preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.union([z.literal(30), z.literal(60), z.literal(100)]))
    .catch(100),
  align: z.enum(['left', 'center', 'right']).catch('center'),
});

const freeformSpacerBlockSchema = z.object({
  id: z.string(),
  type: z.literal('spacer'),
  mode: z.enum(['fixed', 'flex']).catch('fixed'),
  heightPt: z.coerce
    .number()
    .finite()
    .transform((n) => Math.max(2, Math.min(240, Math.round(n))))
    .catch(12),
});

const freeformListItemSchema = z.preprocess(
  objectOrEmpty,
  z.object({
    text: z.string().catch(''),
    checked: z.boolean().catch(false),
  }),
);

const freeformListBlockSchema = z.object({
  id: z.string(),
  type: z.literal('list'),
  style: z.enum(['bullet', 'number', 'checkbox']).catch('bullet'),
  font: z.enum(['serif', 'sans', 'mono']).catch('sans'),
  size: z.enum(['sm', 'md', 'lg']).catch('md'),
  align: freeformAlignSchema,
  items: z
    .array(z.unknown())
    .catch([])
    .transform((arr) =>
      arr
        .filter((item) => item !== null && item !== undefined)
        .map((item) =>
          typeof item === 'string'
            ? { text: item, checked: false }
            : freeformListItemSchema.parse(item),
        ),
    ),
});

const freeformDateTimeBlockSchema = z.object({
  id: z.string(),
  type: z.literal('datetime'),
  isoDate: z.string().catch(''),
  display: z.enum(['calendar-hero', 'inline-date', 'date-weekday', 'datetime']).catch('date-weekday'),
  align: freeformAlignSchema,
});

const freeformImageBlockSchema = z.object({
  id: z.string(),
  type: z.literal('image'),
  assetId: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim().length > 0 ? v.trim() : null),
      z.string().nullable(),
    )
    .catch(null),
  widthPct: z
    .preprocess(
      (v) => (typeof v === 'string' ? Number(v) : v),
      z.union([z.literal(40), z.literal(60), z.literal(80), z.literal(100)]),
    )
    .catch(80),
  aspect: z.enum(['1:1', '4:3', '16:9', '3:4']).catch('4:3'),
  align: z.enum(['left', 'center', 'right']).catch('center'),
  imageStyle: z.enum(['atkinson', 'grayscale-16']).catch('atkinson'),
  cropPosition: z.enum(['attention', 'centre', 'entropy']).catch('attention'),
  contrast: z.coerce
    .number()
    .finite()
    .transform((n) => Math.max(0.7, Math.min(1.5, Math.round(n * 100) / 100)))
    .catch(1.06),
  whiteClipEnabled: z.boolean().catch(false),
  whiteClip: z.coerce
    .number()
    .finite()
    .transform((n) => Math.max(200, Math.min(255, Math.round(n))))
    .catch(248),
  dotScale: z
    .preprocess(
      (v) => (typeof v === 'string' ? Number(v) : v),
      z.union([z.literal(1), z.literal(2)]),
    )
    .catch(1),
  normalize: z.boolean().catch(false),
  caption: z.string().catch(''),
});

const freeformCalloutBlockSchema = z.object({
  id: z.string(),
  type: z.literal('callout'),
  label: z.string().catch(''),
  content: z.string().catch(''),
  font: z.enum(['serif', 'sans', 'handwriting']).catch('serif'),
  size: z.enum(['sm', 'md', 'lg']).catch('md'),
  align: freeformAlignSchema,
});

const freeformKvItemSchema = z.preprocess(
  objectOrEmpty,
  z.object({
    key: z.string().catch(''),
    value: z.string().catch(''),
  }),
);

const freeformKvBlockSchema = z.object({
  id: z.string(),
  type: z.literal('kv'),
  style: z.enum(['ruled', 'dotted', 'plain']).catch('ruled'),
  font: z.enum(['serif', 'sans', 'mono']).catch('sans'),
  size: z.enum(['sm', 'md', 'lg']).catch('md'),
  items: z
    .array(z.unknown())
    .catch([])
    .transform((arr) =>
      arr
        .filter((item) => item !== null && item !== undefined)
        .map((item) => freeformKvItemSchema.parse(item)),
    ),
});

const freeformBarcodeBlockSchema = z.object({
  id: z.string(),
  type: z.literal('barcode'),
  barcodeType: z.enum(BARCODE_TYPES).catch('decorative'),
  value: z.string().catch(''),
  caption: z.string().catch(''),
  align: z.enum(['left', 'center', 'right']).catch('center'),
});

const freeformQrCodeBlockSchema = z.object({
  id: z.string(),
  type: z.literal('qrcode'),
  content: z.string().catch(''),
  caption: z.string().catch(''),
  size: z.enum(['sm', 'md', 'lg']).catch('md'),
  ecLevel: z.enum(['L', 'M', 'Q']).catch('M'),
  align: z.enum(['left', 'center', 'right']).catch('center'),
});

const FREEFORM_IMAGE_ASPECT_RATIO: Record<FreeformImageAspect, number> = {
  '1:1': 1,
  '4:3': 3 / 4,
  '16:9': 9 / 16,
  '3:4': 4 / 3,
};

function computeFreeformImageSlotPx(
  device: DeviceSpec,
  page: FreeformCardData['page'],
  widthPct: FreeformImageWidth,
  aspect: FreeformImageAspect,
): { widthPx: number; heightPx: number } {
  const contentWidthPt = computeFreeformContentWidthPt(device, page);
  const slotWidthPt = contentWidthPt * (widthPct / 100);
  const widthPx = Math.max(64, Math.round((slotWidthPt / 72) * device.ppi));
  const ratio = FREEFORM_IMAGE_ASPECT_RATIO[aspect] ?? 3 / 4;
  const heightPx = Math.max(64, Math.round(widthPx * ratio));
  return { widthPx, heightPx };
}

function parseFreeformBlock(raw: unknown, index: number): FreeformBlock | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const type = typeof rec.type === 'string' ? rec.type.trim() : '';
  if (!type) return null;
  const id =
    typeof rec.id === 'string' && rec.id.trim().length > 0 ? rec.id.trim() : `blk-${index + 1}`;
  const candidate = { ...rec, id, type };

  switch (type) {
    case 'text':
      return freeformTextBlockSchema.parse(candidate);
    case 'divider':
      return freeformDividerBlockSchema.parse(candidate);
    case 'spacer':
      return freeformSpacerBlockSchema.parse(candidate);
    case 'list':
      return freeformListBlockSchema.parse(candidate);
    case 'datetime':
      return freeformDateTimeBlockSchema.parse(candidate);
    case 'image':
      return freeformImageBlockSchema.parse(candidate);
    case 'callout':
      return freeformCalloutBlockSchema.parse(candidate);
    case 'kv':
      return freeformKvBlockSchema.parse(candidate);
    case 'barcode':
      return freeformBarcodeBlockSchema.parse(candidate);
    case 'qrcode':
      return freeformQrCodeBlockSchema.parse(candidate);
    default:
      // 保留未知積木原始欄位以實現跨版本向後相容與安全降級
      return candidate;
  }
}

export const freeformCardSchema = z.preprocess(
  objectOrEmpty,
  z.object({
    schemaVersion: z.number().int().min(1).catch(1),
    page: freeformPageSchema,
    blocks: z
      .array(z.unknown())
      .catch([])
      .transform((items) =>
        items
          .map((item, idx) => parseFreeformBlock(item, idx))
          .filter((blk): blk is FreeformBlock => blk !== null),
      ),
  }),
);

function scaleSlotPx(device: DeviceSpec, baseRatioW: number, baseAspectHOverW: number): { widthPx: number; heightPx: number } {
  const widthPx = Math.round(device.width * baseRatioW);
  const heightPx = Math.round(widthPx * baseAspectHOverW);
  return { widthPx, heightPx };
}

export const TEMPLATE_PLUGINS: Record<TemplateId, TemplatePlugin> = {
  'recipe-kitchen': {
    typstFilePath: join(TYPST_TEMPLATES_DIR, 'recipe-kitchen.typ'),
    schema: recipeKitchenSchema,
    emptyTitle: '未命名食譜',
    createEmptyData: () => ({
      cardNo: '',
      title: '',
      subtitle: '',
      prepTime: '',
      cookTime: '',
      servings: '',
      ingredients: [{ name: '', amount: '' }],
      steps: [{ title: '', time: '', body: '' }],
      tip: '',
      source: '',
    }),
    meta: {
      id: 'recipe-kitchen',
      name: '廚房高對比食譜卡',
      categoryLabel: '食譜',
      englishName: 'Kitchen Recipe Card',
      metaphor: '料理書索引卡',
      description: '專為 50cm 廚房流理台設計：上方精簡雙欄食材、下方 7.5pt 單欄大字步驟與時間框標。',
      recommendedKind: 'library',
      readingDistance: '50cm',
      hasImage: false,
      sweetSpot: '建議 6–10 項食材、3–5 個精簡步驟（完整食譜故事可放下方筆記區）',
      defaultTitle: '焦糖洋蔥奶油燉雞',
      defaultNotesMarkdown:
        '## 完整料理筆記（不印上電子紙，永久保存於卡片庫）\n\n- 選用帶皮去骨雞腿肉，室溫回溫 15 分鐘再下鍋更容易煎出均勻脆皮。\n- 白酒推薦不甜夏多內（Chardonnay）或白蘇維濃（Sauvignon Blanc）。\n- 搭配酸種麵包或奶油馬鈴薯泥最能沾取濃郁醬汁。',
      defaultData: {
        cardNo: '014',
        title: '焦糖洋蔥奶油燉雞',
        subtitle: 'Caramelized Onion & Thyme Braised Chicken',
        prepTime: '15m',
        cookTime: '35m',
        servings: '2–3人',
        ingredients: [
          { name: '去骨雞腿肉', amount: '450g' },
          { name: '不甜白酒', amount: '80ml' },
          { name: '黃洋蔥（細絲）', amount: '2 顆' },
          { name: '雞高湯', amount: '150ml' },
          { name: '蒜頭（輕拍）', amount: '4 瓣' },
          { name: '鮮奶油', amount: '60ml' },
          { name: '新鮮百里香', amount: '3 枝' },
          { name: '第戎芥末醬', amount: '1 小匙' },
          { name: '無鹽奶油', amount: '25g' },
          { name: '海鹽・黑胡椒', amount: '適量' },
        ],
        steps: [
          {
            title: '煎脆雞皮',
            time: '7m + 2m',
            body: '擦乾撒鹽胡椒，冷鍋皮朝下中小火煎 7 分鐘至金黃，翻面 2 分鐘取出。',
          },
          {
            title: '炒焦糖洋蔥',
            time: '15m',
            body: '留一匙雞油，下奶油、洋蔥絲與少許鹽，小火耐心翻炒至深琥珀色。',
          },
          {
            title: '嗆白酒收香',
            time: '3m',
            body: '下蒜頭與百里香炒香，倒白酒刮起鍋底焦香，煮至酒精揮發收半。',
          },
          {
            title: '合鍋慢燉收尾',
            time: '12m',
            body: '加高湯與芥末，放回雞腿（皮朝上）加蓋小火燉 12 分鐘；熄火前拌入鮮奶油。',
          },
        ],
        tip: '洋蔥切忌大火焦苦；若黏鍋加一匙熱水刮起鍋底精華。',
        source: '週末餐桌筆記',
      },
    },
    buildTypstInput(device, parsedData) {
      return { ...parsedData, device };
    },
  },

  'focus-card': {
    typstFilePath: join(TYPST_TEMPLATES_DIR, 'focus-card.typ'),
    schema: focusCardSchema,
    emptyTitle: '今日專注卡',
    createEmptyData: () => {
      const today = getTodayParts();
      return {
        day: today.day,
        monthYear: today.monthYear,
        weekdayEn: today.weekdayEn,
        weekdayZh: today.weekdayZh,
        intention: '',
        tasks: [{ title: '', detail: '', tag: '', primary: false, done: false }],
        notes: [],
        cardCode: today.cardCode,
      };
    },
    meta: {
      id: 'focus-card',
      name: '書桌專注工作卡',
      categoryLabel: '工作',
      englishName: 'Analog Focus Card',
      metaphor: '極簡文具日頁',
      description: '大字襯線日曆搭配克制的 3–4 件今日焦點，讓書桌上的電子紙像一張安靜的紙卡。',
      recommendedKind: 'memo',
      readingDistance: '30cm',
      hasImage: false,
      sweetSpot: '建議 3–4 件核心任務、1–2 條簡短備忘（所有字級 >= 6pt）',
      defaultTitle: '今日專注工作卡',
      defaultData: {
        day: '23',
        monthYear: 'DEC 2026',
        weekdayEn: 'WEDNESDAY',
        weekdayZh: '十二月二十三日・星期三',
        intention: '只把今天最重要的三件事做到有質感，其餘留給明天。',
        tasks: [
          {
            title: '完成 eink-board MVP 印刷台初版',
            detail: '確認即時預覽、單頁溢位警示與 USB 一鍵部署流程',
            tag: 'DEEP WORK',
            primary: true,
            done: true,
          },
          {
            title: '挑選兩道週末慢燉料理收入卡片庫',
            detail: '精簡成廚房 50cm 一眼可掃讀的步驟卡',
            tag: 'KITCHEN',
            primary: true,
            done: false,
          },
          {
            title: '晚間 40 分鐘無手機閱讀時間',
            detail: '把 Kobo 切回書頁，讀完第四章',
            tag: 'RITUAL',
            primary: false,
            done: false,
          },
        ],
        notes: [
          '補買 V60 02 濾紙與中深焙手沖豆半磅',
          '整理週末冬日攝影作品做成海報輪播組',
        ],
        cardCode: '2026-W52-03',
      },
    },
    buildTypstInput(device, parsedData) {
      return { ...parsedData, device };
    },
  },

  'market-receipt': {
    typstFilePath: join(TYPST_TEMPLATES_DIR, 'market-receipt.typ'),
    schema: marketReceiptSchema,
    emptyTitle: '採買便條',
    createEmptyData: () => {
      const today = getTodayParts();
      return {
        storeName: '',
        storeSubtitle: '',
        date: today.isoDateTime,
        orderNo: today.orderNo,
        sections: [{ category: '', items: [{ name: '', memo: '', qty: '' }] }],
        reminder: '',
        barcodeType: 'decorative',
        barcodeLabel: '',
        footerNote: '',
      };
    },
    meta: {
      id: 'market-receipt',
      name: '熱感紙採買便條',
      categoryLabel: '採買便條',
      englishName: 'Thermal Market Receipt',
      metaphor: '獨立選物店收據',
      description: '等寬字體、分區勾選框與純向量條碼，極適合隨手寫完就印上 Kobo 帶出門或貼廚房。',
      recommendedKind: 'memo',
      readingDistance: '30cm',
      hasImage: false,
      sweetSpot: '建議 2–3 個分區、共 8–11 項品項',
      defaultTitle: '週末市場採買單',
      defaultData: {
        storeName: 'WEEKEND MARKET',
        storeSubtitle: '週間採買便條・EPHEMERAL MEMO',
        date: '2026-12-23  18:30',
        orderNo: '1223-01',
        sections: [
          {
            category: '生鮮蔬果 · PRODUCE',
            items: [
              { name: '黃洋蔥', memo: '挑飽滿硬實', qty: '3 顆' },
              { name: '新鮮百里香', memo: '或迷迭香', qty: '1 盒' },
              { name: '牛番茄', memo: '熟度中等', qty: '4 顆' },
            ],
          },
          {
            category: '肉品與乳製 · MEAT & DAIRY',
            items: [
              { name: '去骨雞腿肉', memo: '兩片裝', qty: '1 盒' },
              { name: '無鹽發酵奶油', memo: 'Isigny 優先', qty: '1 條' },
              { name: '動物性鮮奶油', memo: '200ml 小瓶', qty: '1 瓶' },
            ],
          },
          {
            category: '雜貨與日用 · PANTRY',
            items: [
              { name: '酸種麵包', memo: '請店家切片', qty: '半條' },
              { name: 'V60 02 濾紙', memo: '', qty: '1 盒' },
            ],
          },
        ],
        reminder: '記得帶保冷袋與兩個環保袋；若百里香缺貨可改買乾燥義式香料。',
        barcodeType: 'decorative',
        barcodeLabel: '2026  1223  0008  EINK',
        footerNote: 'THANK YOU · COOK SLOWLY',
      },
    },
    buildTypstInput(device, parsedData) {
      const pageWidthPt = (device.width / device.ppi) * 72;
      const barcodeType = (parsedData.barcodeType as BarcodeType | undefined) ?? 'decorative';
      const barcodeLabel = String(parsedData.barcodeLabel ?? '');
      const barcode = buildBarcodeRenderSpec({
        type: barcodeType,
        value: barcodeLabel,
        device,
        maxWidthPt: pageWidthPt - 30,
      });
      return { ...parsedData, barcode, device };
    },
  },

  'gallery-poster': {
    typstFilePath: join(TYPST_TEMPLATES_DIR, 'gallery-poster.typ'),
    schema: galleryPosterSchema,
    emptyTitle: '未命名攝影海報',
    createEmptyData: () => ({
      badge: '',
      date: getTodayParts().dotDate,
      location: '',
      title: '',
      subtitle: '',
      plateNo: '',
      caption: '',
      credit: '',
      imageStyle: 'atkinson',
      cropPosition: 'attention',
      dotScale: 1,
      contrast: 1.06,
      normalize: true,
    }),
    meta: {
      id: 'gallery-poster',
      name: '藝廊展覽攝影海報',
      categoryLabel: '攝影海報',
      englishName: 'Gallery Exhibition Poster',
      metaphor: '美術館展卡海報',
      description: '為攝影作品打造美術館裝裱版面，支援 1-bit Atkinson 點陣印刷與 16 階銀鹽灰階即時切換。',
      recommendedKind: 'library',
      readingDistance: '50cm',
      hasImage: true,
      sweetSpot: '1 張攝影作品 + 簡短展名與 2–3 行策展短文',
      defaultTitle: '冬日晨光與手沖器皿',
      defaultData: {
        badge: 'EXHIBITION · NO. 07',
        date: '2026.12.23',
        location: 'KYOTO',
        title: '冬日晨光與手沖器皿',
        subtitle: 'Morning Light, Pour-Over Carafe & Ceramic Cup',
        plateNo: 'VII',
        caption:
          '百葉窗把冬至早晨的斜陽切分成柔和的條紋，落在溫潤的木桌與手作陶杯上。靜置一分鐘，讓蒸氣與陰影在牆面上慢慢移動。',
        credit: 'STILL LIFE ARCHIVE',
        imageStyle: 'atkinson',
        cropPosition: 'attention',
        dotScale: 1,
        contrast: 1.06,
        normalize: true,
      },
    },
    computeImageSlot(device, parsedData) {
      // 基準：1072px 寬螢幕使用 920×840px（1:1 對齊電子紙像素）
      const { widthPx, heightPx } = scaleSlotPx(device, 920 / 1072, 840 / 920);
      const mode = (parsedData.imageStyle as ImageDitherStyle) || 'atkinson';
      return {
        widthPx,
        heightPx,
        virtualPath: '/__shadow/gallery-hero.png',
        mode,
        position: (parsedData.cropPosition as ImageCropPosition) || 'attention',
        dotScale: Number(parsedData.dotScale) === 2 ? 2 : 1,
        normalize: parsedData.normalize !== false,
        contrast: typeof parsedData.contrast === 'number' ? parsedData.contrast : 1.06,
        whiteClip: 252,
        sharpen: true,
        defaultBundledPath: join(BUNDLED_ASSETS_DIR, 'sample-coffee-still-life.jpg'),
      };
    },
    buildTypstInput(device, parsedData, imageSlot) {
      const mode = (parsedData.imageStyle as ImageDitherStyle) || 'atkinson';
      const printSpec =
        mode === 'grayscale-16' ? '16-LEVEL E-INK' : '1-BIT ATKINSON';
      return {
        ...parsedData,
        device,
        imagePath: imageSlot?.virtualPath ?? '/__shadow/gallery-hero.png',
        imageSlot: {
          widthPx: imageSlot?.widthPx ?? 920,
          heightPx: imageSlot?.heightPx ?? 840,
        },
        printSpec,
      };
    },
  },

  'botanical-poster': {
    typstFilePath: join(TYPST_TEMPLATES_DIR, 'botanical-poster.typ'),
    schema: botanicalPosterSchema,
    emptyTitle: '未命名金句海報',
    createEmptyData: () => ({
      termZh: '',
      termEn: '',
      date: getTodayParts().dotDate,
      quote: '',
      quoteEn: '',
      quoteFont: 'serif-bold',
      author: '',
      colophon: '',
      imageStyle: 'atkinson',
      cropPosition: 'centre',
      whiteClipEnabled: true,
      whiteClip: 244,
      contrast: 1.12,
    }),
    meta: {
      id: 'botanical-poster',
      name: '季節插畫金句海報',
      categoryLabel: '季節金句',
      englishName: 'Botanical Quote Poster',
      metaphor: '活版印刷歲時海報',
      description: '專為白底水墨、植物線畫與簡約插畫打造：自動白底吸白無框融合，搭配雙細框與節氣語錄。',
      recommendedKind: 'library',
      readingDistance: '50cm',
      hasImage: true,
      sweetSpot: '1 張白底插畫／墨畫 + 2 行精練中文金句',
      defaultTitle: '冬至・茶花圖譜',
      defaultData: {
        termZh: '冬至',
        termEn: 'WINTER SOLSTICE',
        date: '2026.12.22',
        quote: '冬日愈短，愈要把光留在\n手邊的器物與一盞溫茶裡。',
        quoteEn: 'When winter days grow brief, keep warmth in quiet rituals.',
        quoteFont: 'serif-bold',
        author: '歲時記・茶花圖譜',
        colophon: 'EINK PRESS · BOTANICAL',
        imageStyle: 'atkinson',
        cropPosition: 'centre',
        whiteClipEnabled: true,
        whiteClip: 244,
        contrast: 1.12,
      },
    },
    computeImageSlot(device, parsedData) {
      const { widthPx, heightPx } = scaleSlotPx(device, 740 / 1072, 760 / 740);
      const mode = (parsedData.imageStyle as ImageDitherStyle) || 'atkinson';
      const whiteClipEnabled = parsedData.whiteClipEnabled !== false;
      const whiteClip = whiteClipEnabled
        ? typeof parsedData.whiteClip === 'number'
          ? parsedData.whiteClip
          : 244
        : 256;
      return {
        widthPx,
        heightPx,
        virtualPath: '/__shadow/botanical-plate.png',
        mode,
        position: (parsedData.cropPosition as ImageCropPosition) || 'centre',
        dotScale: 1,
        normalize: false,
        contrast: typeof parsedData.contrast === 'number' ? parsedData.contrast : 1.12,
        whiteClip,
        sharpen: true,
        defaultBundledPath: join(BUNDLED_ASSETS_DIR, 'sample-camellia-ink.jpg'),
      };
    },
    buildTypstInput(device, parsedData, imageSlot) {
      const mode = (parsedData.imageStyle as ImageDitherStyle) || 'atkinson';
      return {
        ...parsedData,
        device,
        imagePath: imageSlot?.virtualPath ?? '/__shadow/botanical-plate.png',
        imageSlot: {
          widthPx: imageSlot?.widthPx ?? 740,
          heightPx: imageSlot?.heightPx ?? 760,
        },
        printSpec: mode === 'grayscale-16' ? '16-LEVEL E-INK' : '1-BIT ATKINSON',
      };
    },
  },

  'reading-excerpt': {
    typstFilePath: join(TYPST_TEMPLATES_DIR, 'reading-excerpt.typ'),
    schema: readingExcerptSchema,
    emptyTitle: '未命名書摘卡',
    createEmptyData: () => ({
      eyebrow: 'EXCERPT',
      quote: '',
      note: '',
      bookTitle: '',
      author: '',
      chapter: '',
      progress: '',
      date: getTodayParts().dotDate,
      align: 'left',
      frameStyle: 'corners',
      quoteFont: 'serif-bold',
      fontSize: 'auto',
    }),
    meta: {
      id: 'reading-excerpt',
      name: '活版書摘筆記卡',
      categoryLabel: '活版書摘',
      englishName: 'Ex Libris Reading Excerpt',
      metaphor: '精裝書扉頁書摘',
      description: '純文字大留白設計：無圖片干擾，以明體節奏、可選置中／左齊與邊角活版裝飾呈現單則劃線與個人筆記。',
      recommendedKind: 'library',
      readingDistance: '30cm',
      hasImage: false,
      sweetSpot: '單卡單則精選劃線（20–140 字）＋ 選填 1–2 句個人筆記，多則可加入輪播組',
      defaultTitle: '《陰翳禮讚》書摘',
      defaultData: {
        eyebrow: 'EXCERPT',
        quote: '美並不存在於物體之中，而存在於物體與物體之間所產生的陰翳波紋與明暗之中。',
        note: '電子紙沒有背光，反而最接近紙墨在自然光下的閱讀質地。',
        bookTitle: '陰翳禮讚',
        author: '谷崎潤一郎',
        chapter: '',
        progress: '42%',
        date: '2026.12.23',
        align: 'left',
        frameStyle: 'corners',
        fontSize: 'auto',
      },
    },
    buildTypstInput(device, parsedData) {
      return { ...parsedData, device };
    },
  },

  freeform: {
    typstFilePath: join(TYPST_TEMPLATES_DIR, 'freeform.typ'),
    schema: freeformCardSchema,
    emptyTitle: '未命名自由版型',
    createEmptyData: () =>
      createFreeformPresetData('blank') as unknown as Record<string, unknown>,
    meta: {
      id: 'freeform',
      name: '自由版型工作台',
      categoryLabel: '自由版型',
      englishName: 'Freeform Studio',
      metaphor: '活版積木畫布',
      description:
        '自由堆疊文字、圖片、引文框、鍵值列、條碼、QR Code、分隔線、留白、清單與日期時間積木，搭配活版框線、垂直對齊與頁首頁尾打造個人專屬卡片。',
      recommendedKind: 'library',
      readingDistance: '30cm',
      hasImage: false,
      sweetSpot: '建議 3–8 個積木並保留呼吸留白（字級自動守住 ≥ 6pt 與 300 PPI 高對比護欄）',
      defaultTitle: '極簡座右銘卡',
      defaultData: {
        schemaVersion: 1,
        page: {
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
            right: '2026.12.24',
            divider: false,
          },
        },
        blocks: [
          {
            id: 'motto-quote',
            type: 'text',
            content: '少即是多，\n把專注留給此刻最重要的事。',
            font: 'serif',
            weight: 'bold',
            size: 'xl',
            tone: 'black',
            align: 'center',
          },
          {
            id: 'motto-gap-1',
            type: 'spacer',
            mode: 'fixed',
            heightPt: 10,
          },
          {
            id: 'motto-divider',
            type: 'divider',
            style: 'ornament',
            widthPct: 60,
            align: 'center',
          },
          {
            id: 'motto-gap-2',
            type: 'spacer',
            mode: 'fixed',
            heightPt: 8,
          },
          {
            id: 'motto-sub',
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
      },
    },
    computeImageSlots(device, parsedData) {
      const typed = parsedData as unknown as FreeformCardData;
      const slots: ImageSlotComputation[] = [];
      let slotIdx = 0;

      for (const blk of typed.blocks ?? []) {
        if (blk.type !== 'image') continue;
        const img = blk as FreeformImageBlock;
        const { widthPx, heightPx } = computeFreeformImageSlotPx(
          device,
          typed.page,
          img.widthPct,
          img.aspect,
        );
        const whiteClip = img.whiteClipEnabled ? img.whiteClip : 256;
        slots.push({
          slotId: `${img.id}#${slotIdx}`,
          assetId: img.assetId,
          widthPx,
          heightPx,
          virtualPath: `/__shadow/freeform-img-${slotIdx}.png`,
          mode: img.imageStyle,
          position: img.cropPosition,
          dotScale: img.dotScale === 2 ? 2 : 1,
          normalize: img.normalize === true,
          contrast: img.contrast,
          whiteClip,
          sharpen: true,
          defaultBundledPath: null,
          allowMissing: true,
        });
        slotIdx += 1;
      }

      return slots;
    },
    buildTypstInput(device, parsedData, _primarySlot, resolvedSlots) {
      const typed = parsedData as unknown as FreeformCardData;
      const contentWidthPt = computeFreeformContentWidthPt(device, typed.page);
      const slotsById = new Map((resolvedSlots ?? []).map((slot) => [slot.slotId, slot]));
      let imgIdx = 0;

      const enrichedBlocks = (typed.blocks ?? []).map((blk) => {
        if (blk.type === 'datetime') {
          const dt = blk as FreeformDateTimeBlock;
          return {
            ...dt,
            resolved: formatFreeformDateTime(dt.isoDate, dt.display),
          };
        }
        if (blk.type === 'image') {
          const img = blk as FreeformImageBlock;
          const slotKey = `${img.id}#${imgIdx}`;
          imgIdx += 1;
          const slot = slotsById.get(slotKey);
          const fallbackSize = computeFreeformImageSlotPx(
            device,
            typed.page,
            img.widthPct,
            img.aspect,
          );
          return {
            ...img,
            resolved: {
              status: slot?.status ?? (img.assetId ? 'missing' : 'empty'),
              imagePath: slot?.resolvedVirtualPath ?? null,
              widthPx: slot?.widthPx ?? fallbackSize.widthPx,
              heightPx: slot?.heightPx ?? fallbackSize.heightPx,
            },
          };
        }
        if (blk.type === 'barcode') {
          const bc = blk as FreeformBarcodeBlock;
          return {
            ...bc,
            resolved: buildBarcodeRenderSpec({
              type: bc.barcodeType,
              value: bc.value,
              device,
              maxWidthPt: contentWidthPt,
            }),
          };
        }
        if (blk.type === 'qrcode') {
          const qr = blk as FreeformQrCodeBlock;
          return {
            ...qr,
            resolved: buildQrCodeRenderSpec({
              content: qr.content,
              size: qr.size,
              ecLevel: qr.ecLevel,
              device,
              maxWidthPt: contentWidthPt,
            }),
          };
        }
        return blk;
      });
      return {
        ...typed,
        blocks: enrichedBlocks,
        device,
      };
    },
  },
};

export function listTemplateMetas(): TemplateMeta[] {
  return Object.values(TEMPLATE_PLUGINS).map((p) => p.meta);
}

export function getTemplatePlugin(id: string): TemplatePlugin {
  const plugin = TEMPLATE_PLUGINS[id as TemplateId];
  if (!plugin) {
    throw new Error(`找不到模板：${id}`);
  }
  return plugin;
}
