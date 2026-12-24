import { Hono } from 'hono';
import type {
  ArchiveCardConflictStrategy,
  ArchiveImportMode,
  ArchiveImportOptions,
} from '../../shared/types.js';
import type { AppContext } from '../context.js';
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

  return app;
}
