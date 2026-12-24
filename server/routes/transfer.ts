import { Hono } from 'hono';
import { z } from 'zod';
import type {
  ArchiveCardConflictStrategy,
  ArchiveImportMode,
  ArchiveImportOptions,
  CardRecord,
  TemplateId,
} from '../../shared/types.js';
import type { AppContext } from '../context.js';
import { getDeviceById } from '../device/kobo-models.js';
import {
  buildContentDisposition,
  exportCardHtml,
  exportCardMarkdown,
  exportLibraryHtml,
  exportLibraryMarkdownZip,
  sanitizeFilenameStem,
} from '../transfer/human-export.js';
import {
  ArchiveValidationError,
  exportPortableArchive,
  importPortableArchive,
  MAX_ARCHIVE_UPLOAD_BYTES,
  previewPortableArchiveImport,
} from '../transfer/portable-archive.js';

const VALID_MODES = new Set<ArchiveImportMode>(['merge', 'replace']);
const VALID_CONFLICT_STRATEGIES = new Set<ArchiveCardConflictStrategy>([
  'keep-newer',
  'skip',
  'duplicate',
]);

const templateIdEnum = z.enum([
  'recipe-kitchen',
  'focus-card',
  'market-receipt',
  'gallery-poster',
  'botanical-poster',
  'reading-excerpt',
]);

const exportCardPostSchema = z.object({
  cardId: z.string().optional(),
  templateId: templateIdEnum,
  kind: z.enum(['library', 'memo']).optional(),
  title: z.string().optional(),
  tags: z.array(z.string()).optional(),
  data: z.record(z.unknown()).default({}),
  notesMarkdown: z.string().optional(),
  assetId: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
  inDeck: z.boolean().optional(),
  deviceId: z.string().optional(),
});

type HumanCardFormat = 'markdown' | 'html' | 'pdf';
const VALID_CARD_FORMATS = new Set<HumanCardFormat>(['markdown', 'html', 'pdf']);

async function respondCardExport(
  ctx: AppContext,
  card: CardRecord,
  format: HumanCardFormat,
  deviceId?: string,
): Promise<Response> {
  if (format === 'markdown') {
    const exported = exportCardMarkdown(ctx, card);
    return new Response(exported.content, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': buildContentDisposition(exported.filename, exported.asciiFallback),
        'Cache-Control': 'no-store',
      },
    });
  }

  if (format === 'html') {
    const exported = exportCardHtml(ctx, card);
    return new Response(exported.content, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': buildContentDisposition(exported.filename, exported.asciiFallback),
        'Cache-Control': 'no-store',
      },
    });
  }

  const effectiveDeviceId = deviceId || ctx.settingsRepo.getAll().defaultDeviceId;
  const device = getDeviceById(effectiveDeviceId);
  const assetInfo = card.assetId ? ctx.assetsRepo.getStoragePath(card.assetId) : null;

  const pdfResult = await ctx.renderEngine.renderPdf({
    templateId: card.templateId,
    data: card.data,
    device,
    assetFilePath: assetInfo?.path ?? null,
    assetCacheKey: card.assetId ?? null,
  });

  const stem = sanitizeFilenameStem(
    card.title || card.templateId,
    `${card.templateId}-${card.id.slice(0, 8)}`,
  );
  const filename = `${stem}.pdf`;
  const asciiFallback = `${card.templateId}-${card.id.slice(0, 8)}.pdf`;

  return new Response(new Uint8Array(pdfResult.pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': buildContentDisposition(filename, asciiFallback),
      'Cache-Control': 'no-store',
      'X-Eink-Pages': String(pdfResult.meta.pages),
      'X-Eink-Overflow': pdfResult.meta.overflow ? 'true' : 'false',
      'X-Eink-Width': String(pdfResult.meta.width),
      'X-Eink-Height': String(pdfResult.meta.height),
      'X-Eink-Render-Ms': String(pdfResult.meta.renderMs),
      'X-Eink-Dither-Ms': String(pdfResult.meta.ditherMs),
      'X-Eink-Bytes': String(pdfResult.meta.bytes),
    },
  });
}

async function parseImportRequestForm(
  form: FormData,
): Promise<{ bytes: Uint8Array; options: Partial<ArchiveImportOptions> } | { error: string; status: 400 | 413 }> {
  const file = form.get('file');
  if (!(file instanceof File)) {
    return { error: '請選擇要匯入的封存檔（欄位名稱：file）', status: 400 };
  }
  if (file.size === 0) {
    return { error: '封存檔不可為空檔', status: 400 };
  }
  if (file.size > MAX_ARCHIVE_UPLOAD_BYTES) {
    return { error: '封存檔不可超過 200 MB', status: 413 };
  }

  const options: Partial<ArchiveImportOptions> = {};

  const rawMode = form.get('mode');
  if (typeof rawMode === 'string' && rawMode.trim()) {
    if (!VALID_MODES.has(rawMode.trim() as ArchiveImportMode)) {
      return { error: '不支援的匯入模式（僅支援 merge 或 replace）', status: 400 };
    }
    options.mode = rawMode.trim() as ArchiveImportMode;
  }

  const rawConflict = form.get('cardConflict');
  if (typeof rawConflict === 'string' && rawConflict.trim()) {
    if (!VALID_CONFLICT_STRATEGIES.has(rawConflict.trim() as ArchiveCardConflictStrategy)) {
      return {
        error: '不支援的衝突處理策略（僅支援 keep-newer、skip 或 duplicate）',
        status: 400,
      };
    }
    options.cardConflict = rawConflict.trim() as ArchiveCardConflictStrategy;
  }

  const rawIncludeSettings = form.get('includeSettings');
  if (typeof rawIncludeSettings === 'string' && rawIncludeSettings.trim()) {
    const lower = rawIncludeSettings.trim().toLowerCase();
    if (lower === 'true' || lower === '1') {
      options.includeSettings = true;
    } else if (lower === 'false' || lower === '0') {
      options.includeSettings = false;
    } else {
      return { error: 'includeSettings 僅支援 true 或 false', status: 400 };
    }
  }

  const arrayBuffer = await file.arrayBuffer();
  return { bytes: new Uint8Array(arrayBuffer), options };
}

export function createTransferRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.get('/export-archive', () => {
    const exported = exportPortableArchive(ctx);
    return new Response(new Uint8Array(exported.buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${exported.filename}"`,
        'Cache-Control': 'no-store',
        'X-Eink-Archive-Format': String(exported.manifest.formatVersion),
        'X-Eink-Archive-Cards': String(exported.manifest.counts.cards),
        'X-Eink-Archive-Notes': String(exported.manifest.counts.readingNotes),
        'X-Eink-Archive-Assets': String(exported.manifest.counts.assets),
      },
    });
  });

  app.post('/import-archive/preview', async (c) => {
    const form = await c.req.formData();
    const parsed = await parseImportRequestForm(form);
    if ('error' in parsed) {
      return c.json({ error: parsed.error }, parsed.status);
    }

    try {
      const preview = await previewPortableArchiveImport(ctx, parsed.bytes, parsed.options);
      return c.json(preview);
    } catch (err) {
      if (err instanceof ArchiveValidationError) {
        return c.json({ error: err.message }, 400);
      }
      throw err;
    }
  });

  app.post('/import-archive', async (c) => {
    const form = await c.req.formData();
    const parsed = await parseImportRequestForm(form);
    if ('error' in parsed) {
      return c.json({ error: parsed.error }, parsed.status);
    }

    try {
      const result = await importPortableArchive(ctx, parsed.bytes, parsed.options);
      return c.json(result);
    } catch (err) {
      if (err instanceof ArchiveValidationError) {
        return c.json({ error: err.message }, 400);
      }
      throw err;
    }
  });

  // ── M2-4：人可讀匯出（整庫 Markdown .zip / 離線 HTML & 單卡 Markdown / HTML / PDF） ──

  app.get('/export-markdown', () => {
    const exported = exportLibraryMarkdownZip(ctx);
    return new Response(new Uint8Array(exported.buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': buildContentDisposition(exported.filename, exported.filename),
        'Cache-Control': 'no-store',
        'X-Eink-Export-Cards': String(exported.counts.cards),
        'X-Eink-Export-Notes': String(exported.counts.readingNotes),
        'X-Eink-Export-Assets': String(exported.counts.assets),
      },
    });
  });

  app.get('/export-html', () => {
    const exported = exportLibraryHtml(ctx);
    return new Response(exported.html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': buildContentDisposition(exported.filename, exported.filename),
        'Cache-Control': 'no-store',
        'X-Eink-Export-Cards': String(exported.counts.cards),
        'X-Eink-Export-Notes': String(exported.counts.readingNotes),
        'X-Eink-Export-Assets': String(exported.counts.assets),
      },
    });
  });

  app.get('/cards/:id/export/:format', async (c) => {
    const format = c.req.param('format') as HumanCardFormat;
    if (!VALID_CARD_FORMATS.has(format)) {
      return c.json({ error: '不支援的匯出格式（僅支援 markdown、html 或 pdf）' }, 400);
    }

    const card = ctx.cardsRepo.getById(c.req.param('id'));
    if (!card) {
      return c.json({ error: '找不到卡片' }, 404);
    }

    const deviceId = c.req.query('deviceId') || undefined;
    return respondCardExport(ctx, card, format, deviceId);
  });

  app.post('/export-card/:format', async (c) => {
    const format = c.req.param('format') as HumanCardFormat;
    if (!VALID_CARD_FORMATS.has(format)) {
      return c.json({ error: '不支援的匯出格式（僅支援 markdown、html 或 pdf）' }, 400);
    }

    const body = await c.req.json();
    const parsed = exportCardPostSchema.parse(body);
    const existing = parsed.cardId ? ctx.cardsRepo.getById(parsed.cardId) : null;
    const now = new Date().toISOString();

    const card: CardRecord = {
      id: existing?.id ?? parsed.cardId ?? 'draft',
      kind: parsed.kind ?? existing?.kind ?? 'library',
      templateId: parsed.templateId as TemplateId,
      title: parsed.title ?? existing?.title ?? '',
      tags: parsed.tags ?? existing?.tags ?? [],
      data: parsed.data,
      notesMarkdown: parsed.notesMarkdown ?? existing?.notesMarkdown ?? '',
      assetId: parsed.assetId !== undefined ? parsed.assetId : (existing?.assetId ?? null),
      sourceNoteId: existing?.sourceNoteId ?? null,
      pinned: parsed.pinned ?? existing?.pinned ?? false,
      inDeck: parsed.inDeck ?? existing?.inDeck ?? false,
      deckOrder: existing?.deckOrder ?? 0,
      createdAt: existing?.createdAt ?? now,
      updatedAt: existing?.updatedAt ?? now,
      lastPrintedAt: existing?.lastPrintedAt ?? null,
    };

    return respondCardExport(ctx, card, format, parsed.deviceId);
  });

  return app;
}
