import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { buildBarcodeRenderSpec, normalizeBarcodeInput } from '../../shared/barcode.js';
import { extractCardAssetIds } from '../../shared/card-assets.js';
import { computeFreeformContentWidthPt, formatFreeformDateTime } from '../../shared/freeform.js';
import { buildQrCodeRenderSpec } from '../../shared/qrcode.js';
import {
  BARCODE_TYPES,
  type BarcodeType,
  type CardRecord,
  type FreeformBarcodeBlock,
  type FreeformCalloutBlock,
  type FreeformCardData,
  type FreeformDateTimeBlock,
  type FreeformDividerBlock,
  type FreeformImageBlock,
  type FreeformKvBlock,
  type FreeformListBlock,
  type FreeformQrCodeBlock,
  type FreeformSpacerBlock,
  type FreeformTextBlock,
  type ReadingNoteRecord,
  type TemplateId,
} from '../../shared/types.js';
import type { AppContext } from '../context.js';
import { DEFAULT_DEVICE } from '../device/kobo-models.js';
import { getTemplatePlugin, TEMPLATE_PLUGINS } from '../templates/registry.js';

const TEMPLATE_FOLDER_ORDER: Record<TemplateId, { order: number; folder: string; label: string }> = {
  'recipe-kitchen': { order: 1, folder: '01-食譜', label: '廚房高對比食譜卡' },
  'focus-card': { order: 2, folder: '02-工作', label: '書桌專注工作卡' },
  'market-receipt': { order: 3, folder: '03-採買便條', label: '熱感紙採買便條' },
  'gallery-poster': { order: 4, folder: '04-攝影海報', label: '藝廊展覽攝影海報' },
  'botanical-poster': { order: 5, folder: '05-季節金句', label: '季節插畫金句海報' },
  'reading-excerpt': { order: 6, folder: '06-活版書摘', label: '活版書摘筆記卡' },
  freeform: { order: 7, folder: '07-自由版型', label: '自由版型工作台' },
};

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export interface ResolvedCardImage {
  key: string;
  filename: string;
  ext: string;
  mimeType: string;
  buffer: Buffer;
  isSample: boolean;
}

export interface CardMarkdownExportOptions {
  imageRelPath?: string;
  imageFilename?: string;
  imageRelPathsByAssetId?: ReadonlyMap<string, string>;
  imageFilenamesByAssetId?: ReadonlyMap<string, string>;
}

export interface SingleCardExportPayload {
  content: string;
  filename: string;
  asciiFallback: string;
}

export interface LibraryMarkdownZipResult {
  buffer: Buffer;
  filename: string;
  counts: {
    cards: number;
    readingNotes: number;
    assets: number;
  };
}

export interface LibraryHtmlExportResult {
  html: string;
  filename: string;
  counts: {
    cards: number;
    readingNotes: number;
    assets: number;
  };
}

export function formatHumanExportTimestamp(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
}

export function sanitizeFilenameStem(raw: string, fallback: string): string {
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\-_]+|[.\-_]+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

export function buildContentDisposition(filename: string, asciiFallback: string): string {
  const safeAscii = asciiFallback.replace(/[^A-Za-z0-9._-]/g, '_') || 'export';
  const encoded = encodeURIComponent(filename).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}

function yamlScalar(value: string): string {
  return JSON.stringify(value);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeMdTableCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function encodeMdLinkPath(relPath: string): string {
  return relPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function toBlockquoteLines(text: string): string[] {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line}` : '>'));
}

function getFolderMeta(templateId: string): { order: number; folder: string; label: string } {
  const preset = TEMPLATE_FOLDER_ORDER[templateId as TemplateId];
  if (preset) return preset;
  const plugin = TEMPLATE_PLUGINS[templateId as TemplateId];
  return {
    order: 99,
    folder: `99-${sanitizeFilenameStem(plugin?.meta.categoryLabel || templateId, 'other')}`,
    label: plugin?.meta.name || templateId,
  };
}

function parseTemplateData(card: CardRecord): Record<string, unknown> {
  try {
    const plugin = getTemplatePlugin(card.templateId);
    return plugin.schema.parse(card.data ?? {}) as Record<string, unknown>;
  } catch {
    return (card.data ?? {}) as Record<string, unknown>;
  }
}

export function resolveAssetImageById(ctx: AppContext, assetId: string): ResolvedCardImage | null {
  const info = ctx.assetsRepo.getStoragePath(assetId);
  if (!info || !existsSync(info.path)) return null;
  const buffer = readFileSync(info.path);
  const ext =
    EXT_BY_MIME[info.mimeType] ||
    extname(info.path).toLowerCase() ||
    extname(info.filename).toLowerCase() ||
    '.jpg';
  const mimeType = info.mimeType || MIME_BY_EXT[ext] || 'image/jpeg';
  return {
    key: assetId,
    filename: info.filename || `${assetId}${ext}`,
    ext,
    mimeType,
    buffer,
    isSample: false,
  };
}

export function resolveCardImagesByAssetId(
  ctx: AppContext,
  card: CardRecord,
): Map<string, ResolvedCardImage> {
  const map = new Map<string, ResolvedCardImage>();
  for (const assetId of extractCardAssetIds(card)) {
    const resolved = resolveAssetImageById(ctx, assetId);
    if (resolved) {
      map.set(assetId, resolved);
    }
  }
  return map;
}

export function resolveCardImage(ctx: AppContext, card: CardRecord): ResolvedCardImage | null {
  if (card.assetId) {
    const resolved = resolveAssetImageById(ctx, card.assetId);
    if (resolved) return resolved;
  }

  const plugin = TEMPLATE_PLUGINS[card.templateId];
  if (plugin?.meta.hasImage && plugin.computeImageSlot) {
    const parsedData = parseTemplateData(card);
    const slot = plugin.computeImageSlot(DEFAULT_DEVICE, parsedData);
    if (slot.defaultBundledPath && existsSync(slot.defaultBundledPath)) {
      const buffer = readFileSync(slot.defaultBundledPath);
      const ext = extname(slot.defaultBundledPath).toLowerCase() || '.jpg';
      const mimeType = MIME_BY_EXT[ext] || 'image/jpeg';
      return {
        key: `sample-${card.templateId}`,
        filename: `sample-${card.templateId}${ext}`,
        ext,
        mimeType,
        buffer,
        isSample: true,
      };
    }
  }

  return null;
}

function imageToDataUri(img: ResolvedCardImage | null): string | undefined {
  if (!img) return undefined;
  return `data:${img.mimeType};base64,${img.buffer.toString('base64')}`;
}

function formatIsoDateShort(iso: string): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

// ── Markdown 轉換器（6 款模板 + 通用 fallback） ────────────────────────────────

export function renderCardMarkdown(
  card: CardRecord,
  options: CardMarkdownExportOptions = {},
): string {
  const plugin = TEMPLATE_PLUGINS[card.templateId];
  const data = parseTemplateData(card);
  const lines: string[] = [];

  // YAML frontmatter
  lines.push('---');
  lines.push(`title: ${yamlScalar(card.title || plugin?.meta.defaultTitle || '未命名卡片')}`);
  lines.push(`id: ${yamlScalar(card.id)}`);
  lines.push(`template: ${yamlScalar(card.templateId)}`);
  lines.push(`category: ${yamlScalar(plugin?.meta.categoryLabel || card.templateId)}`);
  lines.push(`kind: ${yamlScalar(card.kind)}`);
  if (card.tags.length > 0) {
    lines.push('tags:');
    for (const tag of card.tags) {
      lines.push(`  - ${yamlScalar(tag)}`);
    }
  } else {
    lines.push('tags: []');
  }
  lines.push(`pinned: ${card.pinned ? 'true' : 'false'}`);
  lines.push(`in_deck: ${card.inDeck ? 'true' : 'false'}`);
  if (card.sourceNoteId) {
    lines.push(`source_note_id: ${yamlScalar(card.sourceNoteId)}`);
  }
  if (options.imageFilename) {
    lines.push(`image: ${yamlScalar(options.imageFilename)}`);
  }
  lines.push(`created_at: ${yamlScalar(card.createdAt)}`);
  lines.push(`updated_at: ${yamlScalar(card.updatedAt)}`);
  lines.push('---');
  lines.push('');

  switch (card.templateId) {
    case 'recipe-kitchen': {
      const title = String(data.title || card.title || '未命名食譜');
      const subtitle = String(data.subtitle || '').trim();
      const cardNo = String(data.cardNo || '').trim();
      const prepTime = String(data.prepTime || '').trim();
      const cookTime = String(data.cookTime || '').trim();
      const servings = String(data.servings || '').trim();
      const tip = String(data.tip || '').trim();
      const source = String(data.source || '').trim();
      const ingredients = Array.isArray(data.ingredients)
        ? (data.ingredients as Array<{ name?: string; amount?: string }>).filter(
            (i) => i.name?.trim() || i.amount?.trim(),
          )
        : [];
      const steps = Array.isArray(data.steps)
        ? (data.steps as Array<{ title?: string; time?: string; body?: string }>).filter(
            (s) => s.title?.trim() || s.body?.trim(),
          )
        : [];

      lines.push(`# ${title}`);
      if (subtitle) {
        lines.push('');
        lines.push(`*${subtitle}*`);
      }

      const metaParts: string[] = [];
      if (cardNo) metaParts.push(`**編號**：#${cardNo}`);
      if (prepTime) metaParts.push(`**備料**：${prepTime}`);
      if (cookTime) metaParts.push(`**烹調**：${cookTime}`);
      if (servings) metaParts.push(`**份量**：${servings}`);
      if (source) metaParts.push(`**來源**：${source}`);
      if (metaParts.length > 0) {
        lines.push('');
        lines.push(metaParts.join(' ｜ '));
      }

      if (ingredients.length > 0) {
        lines.push('');
        lines.push('## 食材');
        lines.push('');
        lines.push('| 食材 | 用量 |');
        lines.push('| :--- | ---: |');
        for (const ing of ingredients) {
          lines.push(
            `| ${escapeMdTableCell(ing.name || '')} | ${escapeMdTableCell(ing.amount || '')} |`,
          );
        }
      }

      if (steps.length > 0) {
        lines.push('');
        lines.push('## 步驟');
        lines.push('');
        steps.forEach((step, idx) => {
          const stepTitle = step.title?.trim() || `步驟 ${idx + 1}`;
          const timeSuffix = step.time?.trim() ? `（\`${step.time.trim()}\`）` : '';
          lines.push(`${idx + 1}. **${stepTitle}**${timeSuffix}`);
          if (step.body?.trim()) {
            lines.push(`   ${step.body.trim().replace(/\r?\n/g, '\n   ')}`);
          }
        });
      }

      if (tip) {
        lines.push('');
        lines.push(`> **主廚小提醒**：${tip}`);
      }
      break;
    }

    case 'focus-card': {
      const day = String(data.day || '').trim();
      const monthYear = String(data.monthYear || '').trim();
      const weekdayEn = String(data.weekdayEn || '').trim();
      const weekdayZh = String(data.weekdayZh || '').trim();
      const intention = String(data.intention || '').trim();
      const cardCode = String(data.cardCode || '').trim();
      const tasks = Array.isArray(data.tasks)
        ? (
            data.tasks as Array<{
              title?: string;
              detail?: string;
              tag?: string;
              primary?: boolean;
              done?: boolean;
            }>
          ).filter((t) => t.title?.trim() || t.detail?.trim())
        : [];
      const notes = Array.isArray(data.notes)
        ? (data.notes as string[]).map((n) => n.trim()).filter(Boolean)
        : [];

      lines.push(`# ${card.title || '今日專注工作卡'}`);

      const dateDisplay = [weekdayZh, [monthYear, day, weekdayEn].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(' · ');
      const metaParts: string[] = [];
      if (dateDisplay) metaParts.push(`**日期**：${dateDisplay}`);
      if (cardCode) metaParts.push(`**代號**：\`${cardCode}\``);
      if (metaParts.length > 0) {
        lines.push('');
        lines.push(metaParts.join(' ｜ '));
      }

      if (intention) {
        lines.push('');
        lines.push(...toBlockquoteLines(intention));
      }

      if (tasks.length > 0) {
        lines.push('');
        lines.push('## 今日任務');
        lines.push('');
        for (const task of tasks) {
          const check = task.done ? 'x' : ' ';
          const star = task.primary ? '★ ' : '';
          const tag = task.tag?.trim() ? ` \`${task.tag.trim()}\`` : '';
          const detail = task.detail?.trim() ? ` — ${task.detail.trim()}` : '';
          lines.push(`- [${check}] ${star}**${task.title?.trim() || '未命名任務'}**${tag}${detail}`);
        }
      }

      if (notes.length > 0) {
        lines.push('');
        lines.push('## 備忘');
        lines.push('');
        for (const note of notes) {
          lines.push(`- ${note}`);
        }
      }
      break;
    }

    case 'market-receipt': {
      const storeName = String(data.storeName || card.title || '採買便條').trim();
      const storeSubtitle = String(data.storeSubtitle || '').trim();
      const date = String(data.date || '').trim();
      const orderNo = String(data.orderNo || '').trim();
      const reminder = String(data.reminder || '').trim();
      const rawBarcodeType = String(data.barcodeType || 'decorative');
      const barcodeType: BarcodeType = BARCODE_TYPES.includes(rawBarcodeType as BarcodeType)
        ? (rawBarcodeType as BarcodeType)
        : 'decorative';
      const barcodeLabel =
        barcodeType === 'none'
          ? ''
          : normalizeBarcodeInput(barcodeType, String(data.barcodeLabel || ''));
      const footerNote = String(data.footerNote || '').trim();
      const sections = Array.isArray(data.sections)
        ? (
            data.sections as Array<{
              category?: string;
              items?: Array<{ name?: string; memo?: string; qty?: string }>;
            }>
          ).filter((s) => s.category?.trim() || (s.items && s.items.some((i) => i.name?.trim())))
        : [];

      lines.push(`# ${storeName}`);
      if (storeSubtitle) {
        lines.push('');
        lines.push(`*${storeSubtitle}*`);
      }

      const metaParts: string[] = [];
      if (date) metaParts.push(`**日期**：${date}`);
      if (orderNo) metaParts.push(`**單號**：#${orderNo}`);
      if (metaParts.length > 0) {
        lines.push('');
        lines.push(metaParts.join(' ｜ '));
      }

      for (const sec of sections) {
        const items = (sec.items ?? []).filter((i) => i.name?.trim() || i.memo?.trim() || i.qty?.trim());
        if (!sec.category?.trim() && items.length === 0) continue;
        lines.push('');
        lines.push(`## ${sec.category?.trim() || '採買品項'}`);
        lines.push('');
        for (const item of items) {
          const name = item.name?.trim() || '未命名品項';
          const qty = item.qty?.trim() ? `（${item.qty.trim()}）` : '';
          const memo = item.memo?.trim() ? ` — ${item.memo.trim()}` : '';
          lines.push(`- [ ] **${name}**${qty}${memo}`);
        }
      }

      if (reminder) {
        lines.push('');
        lines.push(`> **採買提醒**：${reminder}`);
      }

      const barcodeText =
        barcodeType === 'tw-carrier' && barcodeLabel
          ? `手機載具 \`${barcodeLabel}\``
          : barcodeLabel
            ? `\`${barcodeLabel}\``
            : '';
      const footerParts = [footerNote, barcodeText].filter(Boolean);
      if (footerParts.length > 0) {
        lines.push('');
        lines.push(`*${footerParts.join(' · ')}*`);
      }
      break;
    }

    case 'gallery-poster': {
      const title = String(data.title || card.title || '未命名攝影海報').trim();
      const subtitle = String(data.subtitle || '').trim();
      const badge = String(data.badge || '').trim();
      const plateNo = String(data.plateNo || '').trim();
      const date = String(data.date || '').trim();
      const location = String(data.location || '').trim();
      const caption = String(data.caption || '').trim();
      const credit = String(data.credit || '').trim();

      lines.push(`# ${title}`);
      if (subtitle) {
        lines.push('');
        lines.push(`*${subtitle}*`);
      }

      const metaParts: string[] = [];
      if (badge) metaParts.push(badge);
      if (plateNo) metaParts.push(`Plate ${plateNo}`);
      if (date) metaParts.push(date);
      if (location) metaParts.push(location);
      if (credit) metaParts.push(credit);
      if (metaParts.length > 0) {
        lines.push('');
        lines.push(metaParts.join(' · '));
      }

      if (options.imageRelPath) {
        lines.push('');
        lines.push(`![${title}](${encodeMdLinkPath(options.imageRelPath)})`);
      } else if (options.imageFilename) {
        lines.push('');
        lines.push(`*（影像資產：\`${options.imageFilename}\`；如需一併打包原圖請使用設定中心「整庫 Markdown 合集」匯出）*`);
      }

      if (caption) {
        lines.push('');
        lines.push(caption);
      }
      break;
    }

    case 'botanical-poster': {
      const termZh = String(data.termZh || '').trim();
      const termEn = String(data.termEn || '').trim();
      const date = String(data.date || '').trim();
      const quote = String(data.quote || '').trim();
      const quoteEn = String(data.quoteEn || '').trim();
      const author = String(data.author || '').trim();
      const colophon = String(data.colophon || '').trim();

      const heading = termZh || card.title || '未命名金句海報';
      lines.push(`# ${heading}${termEn ? ` · ${termEn}` : ''}`);

      const metaParts = [date, colophon].filter(Boolean);
      if (metaParts.length > 0) {
        lines.push('');
        lines.push(metaParts.join(' · '));
      }

      if (options.imageRelPath) {
        lines.push('');
        lines.push(`![${heading}](${encodeMdLinkPath(options.imageRelPath)})`);
      } else if (options.imageFilename) {
        lines.push('');
        lines.push(`*（插畫資產：\`${options.imageFilename}\`；如需一併打包原圖請使用設定中心「整庫 Markdown 合集」匯出）*`);
      }

      if (quote) {
        lines.push('');
        lines.push(...toBlockquoteLines(quote));
      }

      if (quoteEn) {
        lines.push('');
        lines.push(`> *${quoteEn}*`);
      }

      if (author) {
        lines.push('');
        lines.push(`— ${author}`);
      }
      break;
    }

    case 'reading-excerpt': {
      const eyebrow = String(data.eyebrow || '').trim();
      const quote = String(data.quote || '').trim();
      const note = String(data.note || '').trim();
      const bookTitle = String(data.bookTitle || '').trim();
      const author = String(data.author || '').trim();
      const chapter = String(data.chapter || '').trim();
      const progress = String(data.progress || '').trim();
      const date = String(data.date || '').trim();

      lines.push(`# ${card.title || (bookTitle ? `《${bookTitle}》書摘` : '活版書摘卡')}`);

      const metaParts: string[] = [];
      if (eyebrow) metaParts.push(`\`${eyebrow}\``);
      if (bookTitle) metaParts.push(`《${bookTitle}》`);
      if (author) metaParts.push(author);
      if (chapter) metaParts.push(chapter);
      if (progress) metaParts.push(progress);
      if (date) metaParts.push(date);
      if (metaParts.length > 0) {
        lines.push('');
        lines.push(metaParts.join(' · '));
      }

      if (quote) {
        lines.push('');
        lines.push(...toBlockquoteLines(quote));
      }

      if (note) {
        lines.push('');
        lines.push('## 個人筆記');
        lines.push('');
        lines.push(note);
      }
      break;
    }

    case 'freeform': {
      const ff = data as unknown as FreeformCardData;
      const page = ff.page;
      const blocks = Array.isArray(ff.blocks) ? ff.blocks : [];

      lines.push(`# ${card.title || '未命名自由版型'}`);

      if (page?.header?.enabled) {
        const headerParts = [page.header.left, page.header.center, page.header.right]
          .map((s) => s.trim())
          .filter(Boolean);
        if (headerParts.length > 0) {
          lines.push('');
          lines.push(`*${headerParts.join(' · ')}*`);
        }
      }

      for (const blk of blocks) {
        switch (blk.type) {
          case 'text': {
            const tb = blk as FreeformTextBlock;
            const content = tb.content.trim();
            if (!content) break;
            const isItalic = tb.font === 'latin-serif' && Boolean(tb.italic);
            lines.push('');
            if ((tb.size === 'xl' || tb.size === '2xl') && !content.includes('\n')) {
              lines.push(`## ${isItalic ? `*${content}*` : content}`);
            } else if (isItalic) {
              lines.push(
                content
                  .split(/\r?\n/)
                  .map((line) => (line.trim() ? `*${line}*` : ''))
                  .join('\n'),
              );
            } else {
              lines.push(content);
            }
            break;
          }
          case 'divider': {
            lines.push('');
            lines.push('---');
            break;
          }
          case 'spacer':
            break;
          case 'list': {
            const lb = blk as FreeformListBlock;
            const items = (lb.items ?? []).filter((it) => it.text?.trim());
            if (items.length === 0) break;
            lines.push('');
            items.forEach((item, idx) => {
              const text = item.text.trim();
              if (lb.style === 'checkbox') {
                lines.push(`- [${item.checked ? 'x' : ' '}] ${text}`);
              } else if (lb.style === 'number') {
                lines.push(`${idx + 1}. ${text}`);
              } else {
                lines.push(`- ${text}`);
              }
            });
            break;
          }
          case 'datetime': {
            const dt = blk as FreeformDateTimeBlock;
            const resolved = formatFreeformDateTime(dt.isoDate, dt.display);
            if (!resolved.inlineText) break;
            lines.push('');
            lines.push(`**${resolved.inlineText}**`);
            break;
          }
          case 'image': {
            const ib = blk as FreeformImageBlock;
            if (!ib.assetId) break;
            const caption = (ib.caption ?? '').trim();
            const relPath = options.imageRelPathsByAssetId?.get(ib.assetId);
            const filename = options.imageFilenamesByAssetId?.get(ib.assetId);
            lines.push('');
            if (relPath) {
              const alt = caption || filename || 'image';
              lines.push(`![${alt}](${encodeMdLinkPath(relPath)})`);
              if (caption) {
                lines.push(`*${caption}*`);
              }
            } else if (filename) {
              lines.push(
                `*（影像資產：\`${filename}\`${caption ? ` — ${caption}` : ''}；如需一併打包原圖請使用設定中心「整庫 Markdown 合集」匯出）*`,
              );
            } else {
              lines.push(`*（圖片已移除${caption ? ` — ${caption}` : ''}）*`);
            }
            break;
          }
          case 'callout': {
            const cb = blk as FreeformCalloutBlock;
            const label = cb.label.trim();
            const content = cb.content.trim();
            if (!label && !content) break;
            lines.push('');
            if (label && content) {
              lines.push(`> **${label}**`);
              lines.push('>');
              lines.push(...toBlockquoteLines(content));
            } else if (label) {
              lines.push(`> **${label}**`);
            } else {
              lines.push(...toBlockquoteLines(content));
            }
            break;
          }
          case 'kv': {
            const kb = blk as FreeformKvBlock;
            const rows = (kb.items ?? []).filter((it) => it.key?.trim() || it.value?.trim());
            if (rows.length === 0) break;
            lines.push('');
            lines.push('| 項目 | 內容 |');
            lines.push('| :--- | ---: |');
            for (const row of rows) {
              lines.push(`| ${escapeMdTableCell(row.key || '')} | ${escapeMdTableCell(row.value || '')} |`);
            }
            break;
          }
          case 'barcode': {
            const bc = blk as FreeformBarcodeBlock;
            if (bc.barcodeType === 'none') break;
            const normalized = normalizeBarcodeInput(bc.barcodeType, bc.value || '');
            const caption = bc.caption.trim();
            const prefix =
              caption ||
              (bc.barcodeType === 'tw-carrier'
                ? '手機載具'
                : bc.barcodeType === 'code128'
                  ? '通用條碼'
                  : '條碼');
            if (!normalized && !caption) break;
            lines.push('');
            lines.push(normalized ? `**${prefix}**：\`${normalized}\`` : `**${prefix}**`);
            break;
          }
          case 'qrcode': {
            const qr = blk as FreeformQrCodeBlock;
            const content = qr.content.trim();
            if (!content) break;
            const caption = qr.caption.trim();
            lines.push('');
            lines.push(
              caption ? `**QR Code（${caption}）**：\`${content}\`` : `**QR Code**：\`${content}\``,
            );
            break;
          }
          default: {
            lines.push('');
            lines.push(`<!-- unsupported freeform block: ${blk.type} -->`);
            break;
          }
        }
      }

      if (page?.footer?.enabled) {
        const footerParts = [page.footer.left, page.footer.center, page.footer.right]
          .map((s) => s.trim())
          .filter(Boolean);
        if (footerParts.length > 0) {
          lines.push('');
          lines.push(`<sub>${footerParts.join(' · ')}</sub>`);
        }
      }
      break;
    }

    default: {
      lines.push(`# ${card.title || '未命名卡片'}`);
      lines.push('');
      lines.push('```json');
      lines.push(JSON.stringify(data, null, 2));
      lines.push('```');
      break;
    }
  }

  if (card.notesMarkdown && card.notesMarkdown.trim()) {
    lines.push('');
    lines.push('---');
    lines.push('');
    lines.push('## 詳細筆記');
    lines.push('');
    lines.push(card.notesMarkdown.trim());
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function exportCardMarkdown(ctx: AppContext, card: CardRecord): SingleCardExportPayload {
  const img = resolveCardImage(ctx, card);
  const blockImgs = resolveCardImagesByAssetId(ctx, card);
  const imageFilenamesByAssetId = new Map<string, string>();
  for (const [id, resolved] of blockImgs.entries()) {
    imageFilenamesByAssetId.set(id, resolved.filename);
  }
  const markdown = renderCardMarkdown(card, {
    imageFilename: img?.filename,
    imageFilenamesByAssetId,
  });
  const stem = sanitizeFilenameStem(card.title || card.templateId, `${card.templateId}-${card.id.slice(0, 8)}`);
  return {
    content: markdown,
    filename: `${stem}.md`,
    asciiFallback: `${card.templateId}-${card.id.slice(0, 8)}.md`,
  };
}

// ── 輕量安全 Markdown → HTML（供詳細筆記渲染，零外部依賴且完整跳脫） ───────────

function renderInlineMarkdown(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
}

export function renderSimpleMarkdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inUl = false;
  let inOl = false;
  let quoteLines: string[] = [];
  let paraLines: string[] = [];

  const flushPara = () => {
    if (paraLines.length === 0) return;
    out.push(`<p>${paraLines.map(renderInlineMarkdown).join('<br />')}</p>`);
    paraLines = [];
  };
  const flushLists = () => {
    if (inUl) {
      out.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      out.push('</ol>');
      inOl = false;
    }
  };
  const flushQuote = () => {
    if (quoteLines.length === 0) return;
    out.push(`<blockquote><p>${quoteLines.map(renderInlineMarkdown).join('<br />')}</p></blockquote>`);
    quoteLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushPara();
      flushLists();
      flushQuote();
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      flushPara();
      flushLists();
      flushQuote();
      out.push('<hr />');
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushPara();
      flushLists();
      flushQuote();
      const level = Math.min(6, headingMatch[1].length + 2);
      out.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      continue;
    }

    const quoteMatch = /^>\s?(.*)$/.exec(trimmed);
    if (quoteMatch) {
      flushPara();
      flushLists();
      quoteLines.push(quoteMatch[1]);
      continue;
    }
    flushQuote();

    const ulMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (ulMatch) {
      flushPara();
      if (inOl) {
        out.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        out.push('<ul>');
        inUl = true;
      }
      out.push(`<li>${renderInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (olMatch) {
      flushPara();
      if (inUl) {
        out.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        out.push('<ol>');
        inOl = true;
      }
      out.push(`<li>${renderInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    flushLists();
    paraLines.push(trimmed);
  }

  flushPara();
  flushLists();
  flushQuote();

  return out.join('\n');
}

// ── 離線活版 HTML CSS 與卡片渲染 ──────────────────────────────────────────────

const LETTERPRESS_HTML_CSS = `
:root {
  --paper: #f7f5f0;
  --surface: #ffffff;
  --surface-tint: #faf8f4;
  --ink: #141414;
  --ink-soft: #423e38;
  --ink-muted: #6b665e;
  --rule: #dfd9ce;
  --rule-strong: #141414;
}
* { box-sizing: border-box; }
html { background: var(--paper); color: var(--ink); }
body {
  margin: 0;
  padding: 32px 20px 64px;
  font-family: "Noto Serif TC", "Songti TC", "Source Han Serif TC", Georgia, "Times New Roman", serif;
  line-height: 1.7;
  -webkit-font-smoothing: antialiased;
}
.page-shell {
  max-width: 820px;
  margin: 0 auto;
}
.mono {
  font-family: ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", monospace;
}
.sans {
  font-family: "Noto Sans TC", "PingFang TC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.site-header {
  border-bottom: 2px solid var(--rule-strong);
  padding-bottom: 18px;
  margin-bottom: 28px;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
}
.site-eyebrow {
  font-size: 11px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--ink-muted);
}
.site-title {
  margin: 4px 0 0;
  font-size: 28px;
  line-height: 1.25;
  letter-spacing: -0.01em;
}
.site-meta {
  font-size: 12px;
  color: var(--ink-muted);
  margin-top: 6px;
}
.print-btn {
  appearance: none;
  border: 1px solid var(--rule-strong);
  background: var(--ink);
  color: var(--paper);
  padding: 7px 14px;
  font-size: 12px;
  border-radius: 4px;
  cursor: pointer;
}
.print-btn:hover { background: #2c2c2c; }
.toc {
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: 6px;
  padding: 18px 22px;
  margin-bottom: 32px;
}
.toc h2 {
  margin: 0 0 12px;
  font-size: 13px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ink-muted);
}
.toc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 14px 20px;
}
.toc-group h3 {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--ink);
}
.toc-group ul {
  margin: 0;
  padding-left: 16px;
  font-size: 13px;
}
.toc-group li { margin: 3px 0; }
.toc a { color: var(--ink-soft); text-decoration: none; }
.toc a:hover { color: var(--ink); text-decoration: underline; }
.category-section { margin-top: 38px; }
.category-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  border-bottom: 1px solid var(--rule-strong);
  padding-bottom: 6px;
  margin: 0 0 18px;
  font-size: 18px;
}
.category-count { font-size: 12px; color: var(--ink-muted); font-weight: 400; }
.card-article {
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: 6px;
  padding: 28px 32px;
  margin-bottom: 24px;
  box-shadow: 0 1px 2px rgba(20, 20, 20, 0.04);
  break-inside: avoid;
}
.card-top-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--ink-muted);
  border-bottom: 1px solid var(--rule);
  padding-bottom: 10px;
  margin-bottom: 18px;
}
.pill {
  display: inline-block;
  border: 1px solid var(--rule);
  background: var(--surface-tint);
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--ink-soft);
}
.card-title {
  margin: 0;
  font-size: 24px;
  line-height: 1.3;
}
.card-subtitle {
  margin: 4px 0 0;
  font-size: 14px;
  font-style: italic;
  color: var(--ink-muted);
}
.meta-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  margin-top: 14px;
  padding: 10px 14px;
  background: var(--surface-tint);
  border-top: 1px solid var(--rule);
  border-bottom: 1px solid var(--rule);
  font-size: 12px;
  color: var(--ink-soft);
}
.section-label {
  margin: 22px 0 10px;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-muted);
  border-bottom: 1px solid var(--rule);
  padding-bottom: 4px;
}
.ingredients-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 6px 24px;
  list-style: none;
  padding: 0;
  margin: 0;
  font-size: 14px;
}
.ingredients-grid li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px dotted var(--rule);
  padding: 4px 0;
}
.steps-list {
  list-style: none;
  padding: 0;
  margin: 0;
  counter-reset: step;
}
.steps-list li {
  margin: 12px 0;
  padding-left: 34px;
  position: relative;
}
.steps-list li::before {
  counter-increment: step;
  content: counter(step, decimal-leading-zero);
  position: absolute;
  left: 0;
  top: 2px;
  font-size: 12px;
  font-weight: 700;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--ink-muted);
}
.step-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}
.step-time {
  font-size: 11px;
  border: 1px solid var(--ink);
  padding: 0 6px;
  border-radius: 3px;
}
.step-body {
  margin: 3px 0 0;
  font-size: 14px;
  color: var(--ink-soft);
}
.callout-box {
  margin-top: 18px;
  padding: 12px 16px;
  border-left: 3px solid var(--ink);
  background: var(--surface-tint);
  font-size: 13px;
  color: var(--ink-soft);
}
.focus-header {
  display: flex;
  align-items: baseline;
  gap: 16px;
  border-bottom: 2px solid var(--ink);
  padding-bottom: 12px;
}
.focus-day {
  font-size: 46px;
  line-height: 1;
  font-weight: 700;
}
.checklist {
  list-style: none;
  padding: 0;
  margin: 0;
}
.checklist li {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px solid #f0ece3;
}
.check-glyph {
  font-size: 15px;
  line-height: 1.4;
  flex-shrink: 0;
}
.task-done { text-decoration: line-through; color: var(--ink-muted); }
.task-detail { font-size: 13px; color: var(--ink-muted); margin-top: 2px; }
.receipt-box {
  max-width: 480px;
  margin: 0 auto;
  border: 1px dashed var(--ink);
  padding: 22px 24px;
  background: var(--surface-tint);
}
.receipt-divider {
  border: none;
  border-top: 1px dashed #b9b2a4;
  margin: 14px 0;
}
.receipt-item {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  padding: 4px 0;
}
.poster-frame {
  border: 1px solid var(--ink);
  padding: 10px;
  background: #ffffff;
  margin: 16px 0;
}
.poster-frame img {
  display: block;
  width: 100%;
  max-height: 520px;
  object-fit: contain;
  margin: 0 auto;
}
.botanical-frame {
  border: 3px double var(--ink);
  padding: 24px;
  text-align: center;
}
.botanical-frame img {
  display: block;
  max-width: 100%;
  max-height: 440px;
  object-fit: contain;
  margin: 16px auto;
}
.excerpt-frame {
  border: 1px solid var(--rule);
  padding: 28px 30px;
  background: var(--surface-tint);
}
.excerpt-frame.align-center { text-align: center; }
.excerpt-quote {
  margin: 14px 0;
  font-size: 20px;
  line-height: 1.75;
  font-weight: 600;
  white-space: pre-line;
}
.excerpt-colophon {
  margin-top: 20px;
  padding-top: 12px;
  border-top: 1px solid var(--rule);
  font-size: 13px;
  color: var(--ink-muted);
}
.notes-section {
  margin-top: 22px;
  padding-top: 16px;
  border-top: 1px dashed var(--rule);
  font-size: 14px;
  color: var(--ink-soft);
}
.notes-section h3, .notes-section h4, .notes-section h5 {
  margin: 12px 0 6px;
  color: var(--ink);
}
.notes-section blockquote {
  margin: 10px 0;
  padding: 6px 14px;
  border-left: 2px solid var(--ink-muted);
  color: var(--ink-muted);
}
.notes-section code {
  background: #f0ece3;
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 0.9em;
}
.card-footer {
  margin-top: 18px;
  padding-top: 10px;
  border-top: 1px solid #f0ece3;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--ink-muted);
}
.tag-list { display: flex; flex-wrap: wrap; gap: 6px; }
.note-book {
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: 6px;
  padding: 22px 26px;
  margin-bottom: 18px;
}
.note-item {
  padding: 12px 0;
  border-top: 1px solid #f0ece3;
}
.note-item:first-of-type { border-top: none; }
.note-quote {
  margin: 0;
  padding-left: 14px;
  border-left: 3px solid var(--ink);
  font-size: 15px;
  white-space: pre-line;
}
.note-annotation {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--ink-soft);
}
.note-meta {
  margin-top: 6px;
  font-size: 11px;
  color: var(--ink-muted);
}
.freeform-canvas {
  padding: 24px 26px;
  background: var(--surface-tint);
  border: 1px solid var(--rule);
}
.freeform-canvas.frame-thin { border: 1px solid var(--ink); background: #ffffff; }
.freeform-canvas.frame-double { border: 3px double var(--ink); background: #ffffff; }
.freeform-canvas.frame-corners,
.freeform-canvas.frame-notched { border: 1px solid var(--ink); background: #ffffff; }
.freeform-canvas.theme-dark {
  --ink: #ffffff;
  --ink-soft: #b8b8b8;
  --ink-muted: #8f8f8f;
  --rule: #4a4a4a;
  background: #101010;
  color: #ffffff;
  border-color: #666666;
}
.freeform-canvas.theme-dark.frame-thin,
.freeform-canvas.theme-dark.frame-double,
.freeform-canvas.theme-dark.frame-corners,
.freeform-canvas.theme-dark.frame-notched {
  background: #101010;
  border-color: #a5a5a5;
}
.handwriting {
  font-family: "ChenYuluoyan 2.0", "ChenYuluoyan 2.0 Thin", "辰宇落雁體 2.0", "Kaiti TC", "STKaiti", cursive, serif;
}
.freeform-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--ink-muted);
}
.freeform-bar.header-divider { border-bottom: 1px solid var(--ink); padding-bottom: 8px; margin-bottom: 14px; }
.freeform-bar.footer-divider { border-top: 1px solid var(--ink); padding-top: 8px; margin-top: 14px; }
.freeform-blocks { display: flex; flex-direction: column; gap: 10px; }
.freeform-text { margin: 0; white-space: pre-line; line-height: 1.65; }
.freeform-divider { border: none; margin: 6px 0; }
.freeform-divider-ornament {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--ink);
}
.freeform-divider-ornament::before,
.freeform-divider-ornament::after {
  content: "";
  flex: 1;
  border-top: 1px solid var(--ink);
}
.freeform-list { margin: 0; padding: 0; list-style: none; }
.freeform-list li { margin: 4px 0; }
.freeform-calendar-hero { display: inline-flex; align-items: baseline; gap: 12px; }
.freeform-calendar-day { font-size: 38px; line-height: 1; font-weight: 700; }
.freeform-image { margin: 0; }
.freeform-image img { display: block; max-width: 100%; height: auto; border: 1px solid var(--rule); }
.freeform-image figcaption { margin-top: 6px; font-size: 12px; color: var(--ink-muted); }
.freeform-image-missing {
  border: 1px dashed var(--ink-muted);
  padding: 18px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-muted);
  background: var(--surface);
}
.freeform-callout {
  border-left: 3px solid var(--ink);
  padding: 6px 0 6px 14px;
}
.freeform-callout-label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--ink-muted);
  margin-bottom: 4px;
}
.freeform-kv { display: flex; flex-direction: column; gap: 4px; }
.freeform-kv-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  padding: 4px 0;
}
.freeform-kv.style-ruled .freeform-kv-row:not(:last-child) {
  border-bottom: 1px solid var(--rule);
}
.freeform-kv.style-dotted .freeform-kv-leader {
  flex: 1;
  border-bottom: 1px dotted var(--ink-muted);
  margin: 0 4px;
  transform: translateY(-3px);
}
.freeform-kv-key { color: var(--ink-soft); }
.freeform-kv-val { font-weight: 700; color: var(--ink); text-align: right; }
.freeform-code-block { padding: 4px 0; }
.freeform-code-caption {
  font-size: 11px;
  color: var(--ink-muted);
  letter-spacing: 0.08em;
}
.freeform-unsupported {
  border: 1px dashed var(--rule);
  padding: 6px 10px;
  font-size: 11px;
  color: var(--ink-muted);
  text-align: center;
}
@media print {
  html, body { background: #ffffff; padding: 0; }
  .print-btn, .toc { display: none; }
  .card-article, .note-book { box-shadow: none; border-color: #cccccc; }
}
`;

export function renderCardHtmlArticle(
  card: CardRecord,
  options: {
    imageDataUri?: string;
    imageDataUrisByAssetId?: ReadonlyMap<string, string>;
    anchorId?: string;
  } = {},
): string {
  const plugin = TEMPLATE_PLUGINS[card.templateId];
  const data = parseTemplateData(card);
  const categoryLabel = plugin?.meta.categoryLabel || card.templateId;
  const anchorAttr = options.anchorId ? ` id="${escapeHtml(options.anchorId)}"` : '';

  let bodyHtml = '';

  switch (card.templateId) {
    case 'recipe-kitchen': {
      const title = String(data.title || card.title || '未命名食譜');
      const subtitle = String(data.subtitle || '').trim();
      const cardNo = String(data.cardNo || '').trim();
      const prepTime = String(data.prepTime || '').trim();
      const cookTime = String(data.cookTime || '').trim();
      const servings = String(data.servings || '').trim();
      const tip = String(data.tip || '').trim();
      const source = String(data.source || '').trim();
      const ingredients = Array.isArray(data.ingredients)
        ? (data.ingredients as Array<{ name?: string; amount?: string }>).filter(
            (i) => i.name?.trim() || i.amount?.trim(),
          )
        : [];
      const steps = Array.isArray(data.steps)
        ? (data.steps as Array<{ title?: string; time?: string; body?: string }>).filter(
            (s) => s.title?.trim() || s.body?.trim(),
          )
        : [];

      const metaItems = [
        cardNo ? `<span><strong>NO.</strong> ${escapeHtml(cardNo)}</span>` : '',
        prepTime ? `<span><strong>備料</strong> ${escapeHtml(prepTime)}</span>` : '',
        cookTime ? `<span><strong>烹調</strong> ${escapeHtml(cookTime)}</span>` : '',
        servings ? `<span><strong>份量</strong> ${escapeHtml(servings)}</span>` : '',
        source ? `<span><strong>來源</strong> ${escapeHtml(source)}</span>` : '',
      ].filter(Boolean);

      bodyHtml = `
        <h2 class="card-title">${escapeHtml(title)}</h2>
        ${subtitle ? `<p class="card-subtitle">${escapeHtml(subtitle)}</p>` : ''}
        ${metaItems.length > 0 ? `<div class="meta-strip mono">${metaItems.join('')}</div>` : ''}
        ${
          ingredients.length > 0
            ? `<div class="section-label mono">INGREDIENTS · 食材</div>
               <ul class="ingredients-grid">
                 ${ingredients
                   .map(
                     (ing) =>
                       `<li><span>${escapeHtml(ing.name || '')}</span><span class="mono">${escapeHtml(ing.amount || '')}</span></li>`,
                   )
                   .join('')}
               </ul>`
            : ''
        }
        ${
          steps.length > 0
            ? `<div class="section-label mono">METHOD · 料理步驟</div>
               <ol class="steps-list">
                 ${steps
                   .map(
                     (step, idx) => `
                       <li>
                         <div class="step-head">
                           <strong>${escapeHtml(step.title?.trim() || `步驟 ${idx + 1}`)}</strong>
                           ${step.time?.trim() ? `<span class="step-time mono">${escapeHtml(step.time.trim())}</span>` : ''}
                         </div>
                         ${step.body?.trim() ? `<p class="step-body">${escapeHtml(step.body.trim()).replace(/\r?\n/g, '<br />')}</p>` : ''}
                       </li>`,
                   )
                   .join('')}
               </ol>`
            : ''
        }
        ${tip ? `<div class="callout-box"><strong>主廚小提醒：</strong>${escapeHtml(tip)}</div>` : ''}
      `;
      break;
    }

    case 'focus-card': {
      const day = String(data.day || '').trim();
      const monthYear = String(data.monthYear || '').trim();
      const weekdayEn = String(data.weekdayEn || '').trim();
      const weekdayZh = String(data.weekdayZh || '').trim();
      const intention = String(data.intention || '').trim();
      const cardCode = String(data.cardCode || '').trim();
      const tasks = Array.isArray(data.tasks)
        ? (
            data.tasks as Array<{
              title?: string;
              detail?: string;
              tag?: string;
              primary?: boolean;
              done?: boolean;
            }>
          ).filter((t) => t.title?.trim() || t.detail?.trim())
        : [];
      const notes = Array.isArray(data.notes)
        ? (data.notes as string[]).map((n) => n.trim()).filter(Boolean)
        : [];

      bodyHtml = `
        <div class="focus-header">
          ${day ? `<div class="focus-day">${escapeHtml(day)}</div>` : ''}
          <div>
            <div class="mono" style="font-size:12px;letter-spacing:0.1em;color:var(--ink-muted)">
              ${escapeHtml([monthYear, weekdayEn].filter(Boolean).join(' · '))}
            </div>
            <h2 class="card-title" style="font-size:20px;margin-top:2px">
              ${escapeHtml(weekdayZh || card.title || '今日專注工作卡')}
            </h2>
          </div>
          ${cardCode ? `<div class="mono" style="margin-left:auto;font-size:11px;color:var(--ink-muted)">${escapeHtml(cardCode)}</div>` : ''}
        </div>
        ${intention ? `<div class="callout-box">${escapeHtml(intention)}</div>` : ''}
        ${
          tasks.length > 0
            ? `<div class="section-label mono">TODAY'S FOCUS · 今日任務</div>
               <ul class="checklist">
                 ${tasks
                   .map(
                     (t) => `
                       <li>
                         <span class="check-glyph mono">${t.done ? '☑' : '☐'}</span>
                         <div>
                           <div class="${t.done ? 'task-done' : ''}">
                             ${t.primary ? '<span title="核心任務">★ </span>' : ''}<strong>${escapeHtml(t.title?.trim() || '未命名任務')}</strong>
                             ${t.tag?.trim() ? ` <span class="pill mono">${escapeHtml(t.tag.trim())}</span>` : ''}
                           </div>
                           ${t.detail?.trim() ? `<div class="task-detail">${escapeHtml(t.detail.trim())}</div>` : ''}
                         </div>
                       </li>`,
                   )
                   .join('')}
               </ul>`
            : ''
        }
        ${
          notes.length > 0
            ? `<div class="section-label mono">NOTES · 備忘</div>
               <ul style="margin:0;padding-left:20px;font-size:14px">
                 ${notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}
               </ul>`
            : ''
        }
      `;
      break;
    }

    case 'market-receipt': {
      const storeName = String(data.storeName || card.title || '採買便條').trim();
      const storeSubtitle = String(data.storeSubtitle || '').trim();
      const date = String(data.date || '').trim();
      const orderNo = String(data.orderNo || '').trim();
      const reminder = String(data.reminder || '').trim();
      const rawBarcodeType = String(data.barcodeType || 'decorative');
      const barcodeType: BarcodeType = BARCODE_TYPES.includes(rawBarcodeType as BarcodeType)
        ? (rawBarcodeType as BarcodeType)
        : 'decorative';
      const barcodeSpec = buildBarcodeRenderSpec({
        type: barcodeType,
        value: String(data.barcodeLabel || ''),
        device: DEFAULT_DEVICE,
        maxWidthPt: (DEFAULT_DEVICE.width / DEFAULT_DEVICE.ppi) * 72 - 30,
      });
      const barcodeLabel = barcodeSpec.mode === 'none' ? '' : barcodeSpec.displayText;
      const footerNote = String(data.footerNote || '').trim();
      const barcodeSvgHtml =
        barcodeSpec.mode === 'scannable'
          ? (() => {
              const totalW =
                barcodeSpec.quietLeftPt + barcodeSpec.barsWidthPt + barcodeSpec.quietRightPt;
              const svgH = barcodeSpec.heightPt + 6;
              const rects = barcodeSpec.bars
                .map(
                  (bar) =>
                    `<rect x="${(barcodeSpec.quietLeftPt + bar.x * barcodeSpec.unitPt).toFixed(2)}" y="3" width="${(bar.w * barcodeSpec.unitPt).toFixed(2)}" height="${barcodeSpec.heightPt.toFixed(2)}" fill="#000000" />`,
                )
                .join('');
              return `<div style="margin-bottom:4px"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW.toFixed(2)} ${svgH.toFixed(2)}" style="max-width:100%;width:${Math.round(totalW * 1.15)}px;height:auto;background:#ffffff;display:inline-block" role="img" aria-label="${escapeHtml(barcodeLabel)}">${rects}</svg></div>`;
            })()
          : '';
      const sections = Array.isArray(data.sections)
        ? (
            data.sections as Array<{
              category?: string;
              items?: Array<{ name?: string; memo?: string; qty?: string }>;
            }>
          ).filter((s) => s.category?.trim() || (s.items && s.items.some((i) => i.name?.trim())))
        : [];

      bodyHtml = `
        <div class="receipt-box mono">
          <div style="text-align:center">
            <h2 style="margin:0;font-size:18px;letter-spacing:0.12em">${escapeHtml(storeName)}</h2>
            ${storeSubtitle ? `<div style="font-size:11px;color:var(--ink-muted);margin-top:4px">${escapeHtml(storeSubtitle)}</div>` : ''}
            ${
              date || orderNo
                ? `<div style="font-size:11px;color:var(--ink-muted);margin-top:8px">${escapeHtml([date, orderNo ? `#${orderNo}` : ''].filter(Boolean).join(' · '))}</div>`
                : ''
            }
          </div>
          ${sections
            .map((sec) => {
              const items = (sec.items ?? []).filter((i) => i.name?.trim() || i.memo?.trim() || i.qty?.trim());
              return `
                <hr class="receipt-divider" />
                <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;margin-bottom:6px">${escapeHtml(sec.category?.trim() || 'ITEMS')}</div>
                ${items
                  .map(
                    (item) => `
                      <div class="receipt-item">
                        <span>☐ ${escapeHtml(item.name?.trim() || '')}${item.memo?.trim() ? ` <span style="color:var(--ink-muted)">(${escapeHtml(item.memo.trim())})</span>` : ''}</span>
                        <span>${escapeHtml(item.qty?.trim() || '')}</span>
                      </div>`,
                  )
                  .join('')}
              `;
            })
            .join('')}
          ${reminder ? `<hr class="receipt-divider" /><div style="font-size:12px;color:var(--ink-soft)">${escapeHtml(reminder)}</div>` : ''}
          ${
            barcodeSvgHtml || barcodeLabel || footerNote
              ? `<hr class="receipt-divider" /><div style="text-align:center;font-size:11px;color:var(--ink-muted)">${barcodeSvgHtml}${barcodeLabel ? `<div>${escapeHtml(barcodeLabel)}</div>` : ''}${footerNote ? `<div style="margin-top:4px">${escapeHtml(footerNote)}</div>` : ''}</div>`
              : ''
          }
        </div>
      `;
      break;
    }

    case 'gallery-poster': {
      const title = String(data.title || card.title || '未命名攝影海報').trim();
      const subtitle = String(data.subtitle || '').trim();
      const badge = String(data.badge || '').trim();
      const plateNo = String(data.plateNo || '').trim();
      const date = String(data.date || '').trim();
      const location = String(data.location || '').trim();
      const caption = String(data.caption || '').trim();
      const credit = String(data.credit || '').trim();

      const headerMeta = [badge, date, location].filter(Boolean).join(' · ');
      bodyHtml = `
        ${headerMeta ? `<div class="mono" style="font-size:11px;letter-spacing:0.12em;color:var(--ink-muted);margin-bottom:8px">${escapeHtml(headerMeta)}</div>` : ''}
        ${
          options.imageDataUri
            ? `<figure class="poster-frame"><img src="${options.imageDataUri}" alt="${escapeHtml(title)}" /></figure>`
            : ''
        }
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
          <div>
            <h2 class="card-title">${escapeHtml(title)}</h2>
            ${subtitle ? `<p class="card-subtitle">${escapeHtml(subtitle)}</p>` : ''}
          </div>
          ${plateNo ? `<span class="mono" style="font-size:12px;color:var(--ink-muted)">PLATE ${escapeHtml(plateNo)}</span>` : ''}
        </div>
        ${caption ? `<p style="margin:14px 0 0;font-size:14px;color:var(--ink-soft)">${escapeHtml(caption).replace(/\r?\n/g, '<br />')}</p>` : ''}
        ${credit ? `<div class="mono" style="margin-top:14px;font-size:11px;letter-spacing:0.12em;color:var(--ink-muted)">${escapeHtml(credit)}</div>` : ''}
      `;
      break;
    }

    case 'botanical-poster': {
      const termZh = String(data.termZh || '').trim();
      const termEn = String(data.termEn || '').trim();
      const date = String(data.date || '').trim();
      const quote = String(data.quote || '').trim();
      const quoteEn = String(data.quoteEn || '').trim();
      const author = String(data.author || '').trim();
      const colophon = String(data.colophon || '').trim();
      const heading = termZh || card.title || '未命名金句海報';

      bodyHtml = `
        <div class="botanical-frame">
          <div class="mono" style="font-size:11px;letter-spacing:0.14em;color:var(--ink-muted)">
            ${escapeHtml([termEn, date].filter(Boolean).join(' · '))}
          </div>
          <h2 class="card-title" style="margin-top:6px;letter-spacing:0.18em">${escapeHtml(heading)}</h2>
          ${options.imageDataUri ? `<img src="${options.imageDataUri}" alt="${escapeHtml(heading)}" />` : ''}
          ${quote ? `<p style="font-size:19px;line-height:1.8;margin:16px 0 8px;white-space:pre-line">${escapeHtml(quote)}</p>` : ''}
          ${quoteEn ? `<p style="font-size:13px;font-style:italic;color:var(--ink-muted);margin:0 0 12px">${escapeHtml(quoteEn)}</p>` : ''}
          ${author ? `<div style="font-size:13px;color:var(--ink-soft)">— ${escapeHtml(author)}</div>` : ''}
          ${colophon ? `<div class="mono" style="margin-top:16px;font-size:10px;letter-spacing:0.14em;color:var(--ink-muted)">${escapeHtml(colophon)}</div>` : ''}
        </div>
      `;
      break;
    }

    case 'reading-excerpt': {
      const eyebrow = String(data.eyebrow || '').trim();
      const quote = String(data.quote || '').trim();
      const note = String(data.note || '').trim();
      const bookTitle = String(data.bookTitle || '').trim();
      const author = String(data.author || '').trim();
      const chapter = String(data.chapter || '').trim();
      const progress = String(data.progress || '').trim();
      const date = String(data.date || '').trim();
      const alignCenter = data.align === 'center';

      const sourceLine = [
        bookTitle ? `《${bookTitle}》` : '',
        author,
        chapter,
        progress,
        date,
      ]
        .filter(Boolean)
        .join(' · ');

      bodyHtml = `
        <div class="excerpt-frame${alignCenter ? ' align-center' : ''}">
          ${eyebrow ? `<div class="mono" style="font-size:11px;letter-spacing:0.16em;color:var(--ink-muted)">${escapeHtml(eyebrow)}</div>` : ''}
          ${quote ? `<blockquote class="excerpt-quote">${escapeHtml(quote)}</blockquote>` : `<h2 class="card-title">${escapeHtml(card.title || '活版書摘卡')}</h2>`}
          ${note ? `<div class="callout-box" style="text-align:left">${escapeHtml(note).replace(/\r?\n/g, '<br />')}</div>` : ''}
          ${sourceLine ? `<div class="excerpt-colophon">${escapeHtml(sourceLine)}</div>` : ''}
        </div>
      `;
      break;
    }

    case 'freeform': {
      const ff = data as unknown as FreeformCardData;
      const page = ff.page;
      const blocks = Array.isArray(ff.blocks) ? ff.blocks : [];

      const renderBarHtml = (
        bar: FreeformCardData['page']['header'] | undefined,
        cls: string,
      ): string => {
        if (!bar?.enabled) return '';
        const hasText = Boolean(bar.left.trim() || bar.center.trim() || bar.right.trim());
        if (!hasText && !bar.divider) return '';
        return `<div class="freeform-bar mono ${bar.divider ? cls : ''}">
          <span>${escapeHtml(bar.left.trim())}</span>
          <span>${escapeHtml(bar.center.trim())}</span>
          <span>${escapeHtml(bar.right.trim())}</span>
        </div>`;
      };

      const textSizePx: Record<string, string> = {
        xs: '11px',
        sm: '13px',
        md: '15px',
        lg: '19px',
        xl: '23px',
        '2xl': '29px',
      };
      const textWeightCss: Record<string, string> = {
        regular: '400',
        medium: '500',
        bold: '700',
      };
      const textToneCss: Record<string, string> =
        page?.theme === 'dark'
          ? {
              black: '#ffffff',
              strong: '#e6e6e6',
              secondary: '#b4b4b4',
              muted: '#8c8c8c',
            }
          : {
              black: 'var(--ink)',
              strong: '#292929',
              secondary: 'var(--ink-soft)',
              muted: 'var(--ink-muted)',
            };
      const fontClassOf = (font: string): string => {
        if (font === 'sans') return 'sans';
        if (font === 'mono') return 'mono';
        if (font === 'handwriting') return 'handwriting';
        return '';
      };

      const blockHtmlParts: string[] = [];
      for (const blk of blocks) {
        switch (blk.type) {
          case 'text': {
            const tb = blk as FreeformTextBlock;
            if (!tb.content.trim()) break;
            const cls = ['freeform-text', fontClassOf(tb.font)].filter(Boolean).join(' ');
            const isItalic = tb.font === 'latin-serif' && Boolean(tb.italic);
            const style = [
              `font-size:${textSizePx[tb.size] ?? '15px'}`,
              `font-weight:${isItalic ? '400' : (textWeightCss[tb.weight] ?? '400')}`,
              isItalic ? 'font-style:italic' : '',
              `color:${textToneCss[tb.tone] ?? 'var(--ink)'}`,
              `text-align:${tb.align}`,
            ]
              .filter(Boolean)
              .join(';');
            blockHtmlParts.push(`<p class="${cls}" style="${style}">${escapeHtml(tb.content)}</p>`);
            break;
          }
          case 'divider': {
            const db = blk as FreeformDividerBlock;
            const marginCss =
              db.align === 'center'
                ? 'margin-left:auto;margin-right:auto'
                : db.align === 'right'
                  ? 'margin-left:auto;margin-right:0'
                  : 'margin-left:0;margin-right:auto';
            if (db.style === 'ornament') {
              blockHtmlParts.push(
                `<div class="freeform-divider-ornament" style="width:${db.widthPct}%;${marginCss}">◆</div>`,
              );
            } else {
              const borderStyle =
                db.style === 'dashed'
                  ? '1px dashed var(--ink)'
                  : db.style === 'double'
                    ? '3px double var(--ink)'
                    : '1px solid var(--ink)';
              blockHtmlParts.push(
                `<hr class="freeform-divider" style="width:${db.widthPct}%;border-top:${borderStyle};${marginCss}" />`,
              );
            }
            break;
          }
          case 'spacer': {
            const sb = blk as FreeformSpacerBlock;
            const h = sb.mode === 'flex' ? 24 : Math.max(4, Math.min(80, sb.heightPt));
            blockHtmlParts.push(`<div style="height:${h}px" aria-hidden="true"></div>`);
            break;
          }
          case 'list': {
            const lb = blk as FreeformListBlock;
            const items = (lb.items ?? []).filter((it) => it.text?.trim());
            if (items.length === 0) break;
            const listSizePx = lb.size === 'sm' ? '13px' : lb.size === 'lg' ? '17px' : '15px';
            const cls = ['freeform-list', fontClassOf(lb.font)].filter(Boolean).join(' ');
            const liHtml = items
              .map((it, idx) => {
                const marker =
                  lb.style === 'checkbox'
                    ? `<span class="mono">${it.checked ? '☑' : '☐'}</span> `
                    : lb.style === 'number'
                      ? `<span class="mono" style="color:var(--ink-muted)">${idx + 1}.</span> `
                      : '• ';
                const textHtml =
                  lb.style === 'checkbox' && it.checked
                    ? `<span class="task-done">${escapeHtml(it.text.trim())}</span>`
                    : escapeHtml(it.text.trim());
                return `<li>${marker}${textHtml}</li>`;
              })
              .join('');
            blockHtmlParts.push(
              `<ul class="${cls}" style="font-size:${listSizePx};text-align:${lb.align}">${liHtml}</ul>`,
            );
            break;
          }
          case 'datetime': {
            const dt = blk as FreeformDateTimeBlock;
            const resolved = formatFreeformDateTime(dt.isoDate, dt.display);
            if (!resolved.raw) break;
            if (resolved.valid && dt.display === 'calendar-hero') {
              blockHtmlParts.push(`
                <div style="text-align:${dt.align}">
                  <div class="freeform-calendar-hero">
                    <span class="freeform-calendar-day">${escapeHtml(resolved.day)}</span>
                    <div style="text-align:left">
                      <div class="mono" style="font-size:11px;color:var(--ink-muted)">${escapeHtml(`${resolved.monthYear} · ${resolved.weekdayEn}`)}</div>
                      <div style="font-size:16px;font-weight:700">${escapeHtml(resolved.dateZh)}</div>
                    </div>
                  </div>
                </div>
              `);
            } else {
              const cls = dt.display === 'date-weekday' ? '' : 'mono';
              blockHtmlParts.push(
                `<div class="${cls}" style="text-align:${dt.align};font-size:14px;font-weight:600">${escapeHtml(resolved.inlineText)}</div>`,
              );
            }
            break;
          }
          case 'image': {
            const ib = blk as FreeformImageBlock;
            if (!ib.assetId) break;
            const dataUri = options.imageDataUrisByAssetId?.get(ib.assetId);
            const caption = (ib.caption ?? '').trim();
            const marginCss =
              ib.align === 'center'
                ? 'margin-left:auto;margin-right:auto'
                : ib.align === 'right'
                  ? 'margin-left:auto;margin-right:0'
                  : 'margin-left:0;margin-right:auto';
            if (dataUri) {
              blockHtmlParts.push(`
                <figure class="freeform-image" style="width:${ib.widthPct}%;${marginCss};text-align:${ib.align}">
                  <img src="${dataUri}" alt="${escapeHtml(caption || 'image')}" style="width:100%" />
                  ${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}
                </figure>
              `);
            } else {
              blockHtmlParts.push(`
                <div class="freeform-image-missing" style="width:${ib.widthPct}%;${marginCss}">
                  <div class="mono" style="font-size:10px;letter-spacing:0.12em">IMAGE REMOVED</div>
                  <div>圖片已移除</div>
                </div>
              `);
            }
            break;
          }
          case 'callout': {
            const cb = blk as FreeformCalloutBlock;
            const label = cb.label.trim();
            const content = cb.content.trim();
            if (!label && !content) break;
            const calloutSizePx = cb.size === 'sm' ? '13px' : cb.size === 'lg' ? '17px' : '15px';
            const cls = ['freeform-callout', fontClassOf(cb.font)].filter(Boolean).join(' ');
            blockHtmlParts.push(`
              <div class="${cls}" style="text-align:${cb.align};font-size:${calloutSizePx}">
                ${label ? `<div class="freeform-callout-label mono">${escapeHtml(label)}</div>` : ''}
                ${content ? `<p class="freeform-text" style="color:var(--ink-soft)">${escapeHtml(content)}</p>` : ''}
              </div>
            `);
            break;
          }
          case 'kv': {
            const kb = blk as FreeformKvBlock;
            const rows = (kb.items ?? []).filter((it) => it.key?.trim() || it.value?.trim());
            if (rows.length === 0) break;
            const kvSizePx = kb.size === 'sm' ? '13px' : kb.size === 'lg' ? '17px' : '15px';
            const cls = ['freeform-kv', `style-${kb.style}`, fontClassOf(kb.font)]
              .filter(Boolean)
              .join(' ');
            const rowsHtml = rows
              .map((row) => {
                const k = escapeHtml(row.key.trim());
                const v = escapeHtml(row.value.trim());
                const leader =
                  kb.style === 'dotted' && row.key.trim() && row.value.trim()
                    ? '<span class="freeform-kv-leader" aria-hidden="true"></span>'
                    : '';
                return `<div class="freeform-kv-row"><span class="freeform-kv-key">${k}</span>${leader}<span class="freeform-kv-val">${v}</span></div>`;
              })
              .join('');
            blockHtmlParts.push(`<div class="${cls}" style="font-size:${kvSizePx}">${rowsHtml}</div>`);
            break;
          }
          case 'barcode': {
            const bc = blk as FreeformBarcodeBlock;
            if (bc.barcodeType === 'none') break;
            const maxWidthPt = computeFreeformContentWidthPt(DEFAULT_DEVICE, page);
            const spec = buildBarcodeRenderSpec({
              type: bc.barcodeType,
              value: bc.value,
              device: DEFAULT_DEVICE,
              maxWidthPt,
            });
            const caption = bc.caption.trim();
            let svgHtml = '';
            if (spec.mode === 'scannable') {
              const totalW = spec.quietLeftPt + spec.barsWidthPt + spec.quietRightPt;
              const svgH = spec.heightPt + 6;
              const rects = spec.bars
                .map(
                  (bar) =>
                    `<rect x="${(spec.quietLeftPt + bar.x * spec.unitPt).toFixed(2)}" y="3" width="${(bar.w * spec.unitPt).toFixed(2)}" height="${spec.heightPt.toFixed(2)}" fill="#000000" />`,
                )
                .join('');
              svgHtml = `<div style="margin:4px 0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW.toFixed(2)} ${svgH.toFixed(2)}" style="max-width:100%;width:${Math.round(totalW * 1.15)}px;height:auto;background:#ffffff;display:inline-block" role="img" aria-label="${escapeHtml(spec.displayText)}">${rects}</svg></div>`;
            } else if (spec.mode === 'invalid' && spec.errorMessage) {
              svgHtml = `<div class="freeform-unsupported mono">${escapeHtml(spec.typeLabel)} · ${escapeHtml(spec.errorMessage)}</div>`;
            }
            blockHtmlParts.push(`
              <div class="freeform-code-block" style="text-align:${bc.align}">
                ${caption ? `<div class="freeform-code-caption mono">${escapeHtml(caption)}</div>` : ''}
                ${svgHtml}
                ${spec.displayText ? `<div class="mono" style="font-size:12px;letter-spacing:0.12em">${escapeHtml(spec.displayText)}</div>` : ''}
              </div>
            `);
            break;
          }
          case 'qrcode': {
            const qr = blk as FreeformQrCodeBlock;
            const maxWidthPt = computeFreeformContentWidthPt(DEFAULT_DEVICE, page);
            const spec = buildQrCodeRenderSpec({
              content: qr.content,
              size: qr.size,
              ecLevel: qr.ecLevel,
              device: DEFAULT_DEVICE,
              maxWidthPt,
            });
            if (spec.mode === 'empty') break;
            const caption = qr.caption.trim();
            if (spec.mode === 'scannable') {
              const totalModules = spec.size + spec.quietModules * 2;
              const pxWidth = Math.max(96, Math.round(spec.boxSizePt * 1.35));
              const rects = spec.rects
                .map(
                  (r) =>
                    `<rect x="${r.x + spec.quietModules}" y="${r.y + spec.quietModules}" width="${r.w}" height="1" fill="#000000" />`,
                )
                .join('');
              blockHtmlParts.push(`
                <div class="freeform-code-block" style="text-align:${qr.align}">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" shape-rendering="crispEdges" style="width:${pxWidth}px;max-width:100%;height:auto;background:#ffffff;border:1px solid var(--rule);display:inline-block" role="img" aria-label="${escapeHtml(caption || spec.content)}"><rect width="${totalModules}" height="${totalModules}" fill="#ffffff" />${rects}</svg>
                  ${caption ? `<div class="freeform-code-caption" style="margin-top:4px">${escapeHtml(caption)}</div>` : ''}
                </div>
              `);
            } else if (spec.errorMessage) {
              blockHtmlParts.push(
                `<div class="freeform-unsupported mono">QR CODE · ${escapeHtml(spec.errorMessage)}</div>`,
              );
            }
            break;
          }
          default: {
            blockHtmlParts.push(
              `<div class="freeform-unsupported mono">UNSUPPORTED BLOCK · ${escapeHtml(blk.type)}</div>`,
            );
            break;
          }
        }
      }

      const frameCls = page?.frame && page.frame !== 'none' ? ` frame-${escapeHtml(page.frame)}` : '';
      const themeCls = page?.theme === 'dark' ? ' theme-dark' : '';
      bodyHtml = `
        <div class="freeform-canvas${frameCls}${themeCls}">
          ${renderBarHtml(page?.header, 'header-divider')}
          <div class="freeform-blocks">
            ${
              blockHtmlParts.length > 0
                ? blockHtmlParts.join('\n')
                : `<p class="freeform-text" style="color:var(--ink-muted)">${escapeHtml(card.title || '空白自由版型')}</p>`
            }
          </div>
          ${renderBarHtml(page?.footer, 'footer-divider')}
        </div>
      `;
      break;
    }

    default: {
      bodyHtml = `
        <h2 class="card-title">${escapeHtml(card.title || '未命名卡片')}</h2>
        <pre class="mono" style="font-size:12px;overflow:auto">${escapeHtml(JSON.stringify(data, null, 2))}</pre>
      `;
      break;
    }
  }

  const notesHtml =
    card.notesMarkdown && card.notesMarkdown.trim()
      ? `<div class="notes-section sans">
           <div class="section-label mono" style="margin-top:0">EXTENDED NOTES · 詳細筆記</div>
           ${renderSimpleMarkdownToHtml(card.notesMarkdown)}
         </div>`
      : '';

  const tagsHtml =
    card.tags.length > 0
      ? `<div class="tag-list">${card.tags.map((t) => `<span class="pill">#${escapeHtml(t)}</span>`).join('')}</div>`
      : '<div></div>';

  return `
    <article class="card-article"${anchorAttr} data-template="${escapeHtml(card.templateId)}">
      <div class="card-top-bar mono">
        <span>${escapeHtml(categoryLabel)} · ${escapeHtml(card.templateId)}</span>
        <span>更新於 ${escapeHtml(formatIsoDateShort(card.updatedAt))}</span>
      </div>
      ${bodyHtml}
      ${notesHtml}
      <div class="card-footer mono">
        ${tagsHtml}
        <span>eink-board · ${escapeHtml(card.id.slice(0, 8))}</span>
      </div>
    </article>
  `.trim();
}

export function exportCardHtml(ctx: AppContext, card: CardRecord): SingleCardExportPayload {
  const img = resolveCardImage(ctx, card);
  const blockImgs = resolveCardImagesByAssetId(ctx, card);
  const imageDataUrisByAssetId = new Map<string, string>();
  for (const [id, resolved] of blockImgs.entries()) {
    const uri = imageToDataUri(resolved);
    if (uri) imageDataUrisByAssetId.set(id, uri);
  }
  const articleHtml = renderCardHtmlArticle(card, {
    imageDataUri: imageToDataUri(img),
    imageDataUrisByAssetId,
  });
  const title = card.title || TEMPLATE_PLUGINS[card.templateId]?.meta.defaultTitle || 'eink-board 卡片';
  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — eink-board</title>
  <style>${LETTERPRESS_HTML_CSS}</style>
</head>
<body>
  <main class="page-shell">
    <header class="site-header">
      <div>
        <div class="site-eyebrow mono">EINK-BOARD · LETTERPRESS EXPORT</div>
        <h1 class="site-title">${escapeHtml(title)}</h1>
      </div>
      <button type="button" class="print-btn sans" onclick="window.print()">列印 / 另存 PDF</button>
    </header>
    ${articleHtml}
  </main>
</body>
</html>
`;

  const stem = sanitizeFilenameStem(card.title || card.templateId, `${card.templateId}-${card.id.slice(0, 8)}`);
  return {
    content: html,
    filename: `${stem}.html`,
    asciiFallback: `${card.templateId}-${card.id.slice(0, 8)}.html`,
  };
}

// ── 整庫閱讀書摘依書分檔 Markdown ────────────────────────────────────────────

function renderBookNotesMarkdown(bookTitle: string, author: string, notes: ReadingNoteRecord[]): string {
  const lines: string[] = [
    '---',
    `title: ${yamlScalar(`《${bookTitle}》閱讀書摘`)}`,
    `book_title: ${yamlScalar(bookTitle)}`,
    `author: ${yamlScalar(author)}`,
    `count: ${notes.length}`,
    '---',
    '',
    `# 《${bookTitle}》`,
  ];
  if (author) lines.push(`- 作者：${author}`);
  lines.push(`- 摘錄數量：${notes.length}`);
  lines.push('');

  for (const n of notes) {
    const typeLabel = n.type === 'note' ? '筆記' : n.type === 'dogear' ? '書籤' : '劃線';
    const metaParts = [typeLabel];
    if (n.chapterTitle) metaParts.push(n.chapterTitle);
    if (n.chapterProgress !== null) metaParts.push(`${n.chapterProgress}%`);
    if (n.highlightedAt) metaParts.push(n.highlightedAt.slice(0, 10));
    if (n.starred) metaParts.push('★');

    if (n.quoteText) {
      lines.push(...toBlockquoteLines(n.quoteText));
    }
    if (n.annotation) {
      lines.push('');
      lines.push(`**個人筆記**：${n.annotation}`);
    }
    if (n.tags.length > 0) {
      lines.push('');
      lines.push(`標籤：${n.tags.map((t) => `#${t}`).join(' ')}`);
    }
    lines.push('');
    lines.push(`<sub>${metaParts.join(' · ')}</sub>`);
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

// ── 整庫 Markdown 合集（.zip，含 assets/ 原圖與書摘庫） ────────────────────────

export function exportLibraryMarkdownZip(ctx: AppContext, now = new Date()): LibraryMarkdownZipResult {
  const cards = ctx.cardsRepo.list();
  const readingNotes = ctx.readingNotesRepo.list();
  const files: Zippable = {};

  const assetsAdded = new Set<string>();
  const usedPathsByFolder = new Map<string, Set<string>>();

  const allocatePath = (folder: string, stem: string, ext: string): string => {
    const used = usedPathsByFolder.get(folder) ?? new Set<string>();
    usedPathsByFolder.set(folder, used);
    let candidate = `${stem}${ext}`;
    let seq = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${stem}-${seq}${ext}`;
      seq += 1;
    }
    used.add(candidate.toLowerCase());
    return `${folder}/${candidate}`;
  };

  // 依模板類別分組
  const grouped = new Map<
    string,
    { order: number; folder: string; label: string; items: Array<{ card: CardRecord; relPath: string }> }
  >();

  for (const card of cards) {
    const meta = getFolderMeta(card.templateId);
    const img = resolveCardImage(ctx, card);
    let imageRelPath: string | undefined;

    if (img) {
      const assetZipPath = `assets/${img.key}${img.ext}`;
      if (!assetsAdded.has(assetZipPath)) {
        files[assetZipPath] = [new Uint8Array(img.buffer), { level: 0 }];
        assetsAdded.add(assetZipPath);
      }
      imageRelPath = `../${assetZipPath}`;
    }

    const blockImgs = resolveCardImagesByAssetId(ctx, card);
    const imageRelPathsByAssetId = new Map<string, string>();
    const imageFilenamesByAssetId = new Map<string, string>();
    for (const [assetId, resolved] of blockImgs.entries()) {
      const assetZipPath = `assets/${resolved.key}${resolved.ext}`;
      if (!assetsAdded.has(assetZipPath)) {
        files[assetZipPath] = [new Uint8Array(resolved.buffer), { level: 0 }];
        assetsAdded.add(assetZipPath);
      }
      imageRelPathsByAssetId.set(assetId, `../${assetZipPath}`);
      imageFilenamesByAssetId.set(assetId, resolved.filename);
    }

    const stem = sanitizeFilenameStem(
      card.title || card.templateId,
      `${card.templateId}-${card.id.slice(0, 8)}`,
    );
    const mdPath = allocatePath(meta.folder, stem, '.md');
    const mdContent = renderCardMarkdown(card, {
      imageRelPath,
      imageFilename: img?.filename,
      imageRelPathsByAssetId,
      imageFilenamesByAssetId,
    });
    files[mdPath] = [strToU8(mdContent), { level: 6 }];

    const group = grouped.get(meta.folder) ?? {
      order: meta.order,
      folder: meta.folder,
      label: meta.label,
      items: [],
    };
    group.items.push({ card, relPath: mdPath });
    grouped.set(meta.folder, group);
  }

  // 書摘庫 Markdown（全部總表 + 依書分檔）
  const bookFiles: Array<{ bookTitle: string; author: string; count: number; relPath: string }> = [];
  if (readingNotes.length > 0) {
    const allNotesMd = ctx.readingNotesRepo.exportMarkdown();
    files['閱讀書摘/全部書摘.md'] = [strToU8(allNotesMd), { level: 6 }];

    const byBook = new Map<string, { author: string; notes: ReadingNoteRecord[] }>();
    for (const note of readingNotes) {
      const key = note.bookTitle || '未命名書籍';
      const entry = byBook.get(key) ?? { author: note.author, notes: [] };
      if (!entry.author && note.author) entry.author = note.author;
      entry.notes.push(note);
      byBook.set(key, entry);
    }

    for (const [bookTitle, group] of byBook.entries()) {
      const stem = sanitizeFilenameStem(bookTitle, 'untitled-book');
      const bookPath = allocatePath('閱讀書摘', stem, '.md');
      const bookMd = renderBookNotesMarkdown(bookTitle, group.author, group.notes);
      files[bookPath] = [strToU8(bookMd), { level: 6 }];
      bookFiles.push({
        bookTitle,
        author: group.author,
        count: group.notes.length,
        relPath: bookPath,
      });
    }
  }

  // 根目錄 README.md 索引（適合直接放入 Obsidian Vault 或匯入 Notion）
  const readmeLines: string[] = [
    '# eink-board 人可讀匯出合集',
    '',
    `- 匯出時間：${now.toISOString()}`,
    `- 活版卡片：${cards.length} 張`,
    `- 閱讀書摘：${readingNotes.length} 筆`,
    `- 隨附原圖資產：${assetsAdded.size} 個（位於 \`assets/\`）`,
    '',
    '> 此資料夾可直接放入 **Obsidian Vault** 或整包匯入 **Notion**；每張卡片均附帶 YAML frontmatter 與相對路徑圖片。',
    '',
  ];

  const sortedGroups = Array.from(grouped.values()).sort((a, b) => a.order - b.order);
  if (sortedGroups.length > 0) {
    readmeLines.push('## 活版卡片索引');
    readmeLines.push('');
    for (const group of sortedGroups) {
      readmeLines.push(`### ${group.label}（${group.items.length}）`);
      readmeLines.push('');
      for (const item of group.items) {
        const pin = item.card.pinned ? '📌 ' : '';
        readmeLines.push(`- ${pin}[${item.card.title || item.card.templateId}](./${encodeMdLinkPath(item.relPath)})`);
      }
      readmeLines.push('');
    }
  } else {
    readmeLines.push('（目前尚無卡片資料）');
    readmeLines.push('');
  }

  if (readingNotes.length > 0) {
    readmeLines.push('## 閱讀書摘');
    readmeLines.push('');
    readmeLines.push(`- [全部書摘總覽（${readingNotes.length} 筆）](./${encodeMdLinkPath('閱讀書摘/全部書摘.md')})`);
    for (const bf of bookFiles) {
      const authorSuffix = bf.author ? ` — ${bf.author}` : '';
      readmeLines.push(
        `- [《${bf.bookTitle}》${authorSuffix}（${bf.count} 筆）](./${encodeMdLinkPath(bf.relPath)})`,
      );
    }
    readmeLines.push('');
  }

  files['README.md'] = [strToU8(readmeLines.join('\n')), { level: 6 }];

  const zipped = zipSync(files, { level: 6 });
  const filename = `eink-board-markdown-${formatHumanExportTimestamp(now)}.zip`;

  return {
    buffer: Buffer.from(zipped),
    filename,
    counts: {
      cards: cards.length,
      readingNotes: readingNotes.length,
      assets: assetsAdded.size,
    },
  };
}

// ── 整庫單檔離線 HTML（內嵌圖片 Data URI 與活版 CSS） ─────────────────────────

export function exportLibraryHtml(ctx: AppContext, now = new Date()): LibraryHtmlExportResult {
  const cards = ctx.cardsRepo.list();
  const readingNotes = ctx.readingNotesRepo.list();

  const imageDataUriCache = new Map<string, string>();
  const grouped = new Map<
    string,
    {
      order: number;
      folder: string;
      label: string;
      cards: Array<{
        card: CardRecord;
        anchorId: string;
        imageDataUri?: string;
        imageDataUrisByAssetId?: ReadonlyMap<string, string>;
      }>;
    }
  >();

  let cardIndex = 0;
  for (const card of cards) {
    cardIndex += 1;
    const meta = getFolderMeta(card.templateId);
    const img = resolveCardImage(ctx, card);
    let imageDataUri: string | undefined;
    if (img) {
      const cached = imageDataUriCache.get(img.key);
      if (cached) {
        imageDataUri = cached;
      } else {
        const uri = imageToDataUri(img)!;
        imageDataUriCache.set(img.key, uri);
        imageDataUri = uri;
      }
    }

    const blockImgs = resolveCardImagesByAssetId(ctx, card);
    const imageDataUrisByAssetId = new Map<string, string>();
    for (const [assetId, resolved] of blockImgs.entries()) {
      const cached = imageDataUriCache.get(resolved.key);
      if (cached) {
        imageDataUrisByAssetId.set(assetId, cached);
      } else {
        const uri = imageToDataUri(resolved)!;
        imageDataUriCache.set(resolved.key, uri);
        imageDataUrisByAssetId.set(assetId, uri);
      }
    }

    const group = grouped.get(meta.folder) ?? {
      order: meta.order,
      folder: meta.folder,
      label: meta.label,
      cards: [],
    };
    group.cards.push({
      card,
      anchorId: `card-${cardIndex}`,
      imageDataUri,
      imageDataUrisByAssetId,
    });
    grouped.set(meta.folder, group);
  }

  const sortedGroups = Array.from(grouped.values()).sort((a, b) => a.order - b.order);

  // 依書名分組書摘
  const notesByBook = new Map<string, { author: string; notes: ReadingNoteRecord[] }>();
  for (const note of readingNotes) {
    const key = note.bookTitle || '未命名書籍';
    const entry = notesByBook.get(key) ?? { author: note.author, notes: [] };
    if (!entry.author && note.author) entry.author = note.author;
    entry.notes.push(note);
    notesByBook.set(key, entry);
  }

  const tocGroupsHtml = sortedGroups
    .map(
      (g, idx) => `
        <div class="toc-group">
          <h3><a href="#cat-${idx + 1}">${escapeHtml(g.label)}（${g.cards.length}）</a></h3>
          <ul>
            ${g.cards
              .map(
                (item) =>
                  `<li><a href="#${escapeHtml(item.anchorId)}">${escapeHtml(item.card.title || item.card.templateId)}</a></li>`,
              )
              .join('')}
          </ul>
        </div>`,
    )
    .join('');

  const notesTocHtml =
    readingNotes.length > 0
      ? `<div class="toc-group">
           <h3><a href="#reading-notes">閱讀書摘（${readingNotes.length}）</a></h3>
           <ul>
             ${Array.from(notesByBook.entries())
               .map(
                 ([bookTitle, g], idx) =>
                   `<li><a href="#book-${idx + 1}">《${escapeHtml(bookTitle)}》（${g.notes.length}）</a></li>`,
               )
               .join('')}
           </ul>
         </div>`
      : '';

  const cardsSectionsHtml =
    sortedGroups.length > 0
      ? sortedGroups
          .map(
            (g, idx) => `
              <section class="category-section" id="cat-${idx + 1}">
                <h2 class="category-heading">
                  <span>${escapeHtml(g.label)}</span>
                  <span class="category-count mono">${g.cards.length} 張</span>
                </h2>
                ${g.cards
                  .map((item) =>
                    renderCardHtmlArticle(item.card, {
                      anchorId: item.anchorId,
                      imageDataUri: item.imageDataUri,
                      imageDataUrisByAssetId: item.imageDataUrisByAssetId,
                    }),
                  )
                  .join('\n')}
              </section>`,
          )
          .join('\n')
      : '<div class="card-article" style="text-align:center;color:var(--ink-muted)">目前尚無卡片資料</div>';

  const notesSectionHtml =
    readingNotes.length > 0
      ? `<section class="category-section" id="reading-notes">
           <h2 class="category-heading">
             <span>閱讀書摘庫</span>
             <span class="category-count mono">${readingNotes.length} 筆 · ${notesByBook.size} 本書</span>
           </h2>
           ${Array.from(notesByBook.entries())
             .map(
               ([bookTitle, g], idx) => `
                 <div class="note-book" id="book-${idx + 1}">
                   <h3 style="margin:0 0 4px;font-size:18px">《${escapeHtml(bookTitle)}》</h3>
                   ${g.author ? `<div style="font-size:13px;color:var(--ink-muted);margin-bottom:10px">${escapeHtml(g.author)}</div>` : ''}
                   ${g.notes
                     .map((n) => {
                       const typeLabel =
                         n.type === 'note' ? '筆記' : n.type === 'dogear' ? '書籤' : '劃線';
                       const meta = [
                         typeLabel,
                         n.chapterTitle,
                         n.chapterProgress !== null ? `${n.chapterProgress}%` : '',
                         n.highlightedAt ? n.highlightedAt.slice(0, 10) : '',
                         n.starred ? '★' : '',
                       ]
                         .filter(Boolean)
                         .join(' · ');
                       return `
                         <div class="note-item">
                           ${n.quoteText ? `<blockquote class="note-quote">${escapeHtml(n.quoteText)}</blockquote>` : ''}
                           ${n.annotation ? `<p class="note-annotation"><strong>筆記：</strong>${escapeHtml(n.annotation).replace(/\r?\n/g, '<br />')}</p>` : ''}
                           <div class="note-meta mono">${escapeHtml(meta)}</div>
                         </div>`;
                     })
                     .join('')}
                 </div>`,
             )
             .join('\n')}
         </section>`
      : '';

  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>eink-board 卡片與書摘合集</title>
  <style>${LETTERPRESS_HTML_CSS}</style>
</head>
<body>
  <main class="page-shell">
    <header class="site-header">
      <div>
        <div class="site-eyebrow mono">EINK-BOARD · OFFLINE LETTERPRESS ARCHIVE</div>
        <h1 class="site-title">卡片與書摘合集</h1>
        <div class="site-meta mono">
          匯出時間 ${escapeHtml(now.toISOString().slice(0, 19).replace('T', ' '))} UTC · ${cards.length} 張卡片 · ${readingNotes.length} 筆書摘 · ${imageDataUriCache.size} 張內嵌圖片
        </div>
      </div>
      <button type="button" class="print-btn sans" onclick="window.print()">列印 / 另存 PDF</button>
    </header>

    ${
      sortedGroups.length > 0 || readingNotes.length > 0
        ? `<nav class="toc sans" aria-label="目錄">
             <h2 class="mono">CONTENTS · 目錄</h2>
             <div class="toc-grid">
               ${tocGroupsHtml}
               ${notesTocHtml}
             </div>
           </nav>`
        : ''
    }

    ${cardsSectionsHtml}
    ${notesSectionHtml}
  </main>
</body>
</html>
`;

  const filename = `eink-board-library-${formatHumanExportTimestamp(now)}.html`;
  return {
    html,
    filename,
    counts: {
      cards: cards.length,
      readingNotes: readingNotes.length,
      assets: imageDataUriCache.size,
    },
  };
}
