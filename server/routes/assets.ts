import { readFileSync } from 'node:fs';
import { Hono } from 'hono';
import type { AppContext } from '../context.js';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

export function createAssetsRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.get('/', (c) => {
    return c.json({ assets: ctx.assetsRepo.list() });
  });

  app.post('/', async (c) => {
    const form = await c.req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return c.json({ error: '請選擇要上傳的圖片檔案（欄位名稱：file）' }, 400);
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return c.json({ error: '圖片檔案不可超過 25 MB' }, 413);
    }

    const arrayBuf = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const asset = await ctx.assetsRepo.saveBuffer(buffer, file.name || 'upload.png');
    return c.json({ asset }, 201);
  });

  app.get('/:id/references', (c) => {
    const id = c.req.param('id');
    const asset = ctx.assetsRepo.getById(id);
    if (!asset) return c.json({ error: '找不到圖片資產' }, 404);
    const cards = ctx.assetsRepo.getReferencingCards(id);
    return c.json({ assetId: id, cards });
  });

  app.get('/:id', (c) => {
    const info = ctx.assetsRepo.getStoragePath(c.req.param('id'));
    if (!info) return c.json({ error: '找不到圖片資產' }, 404);
    const buf = readFileSync(info.path);
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': info.mimeType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  });

  app.delete('/:id', (c) => {
    const id = c.req.param('id');
    const result = ctx.assetsRepo.delete(id);
    if (!result.deleted) {
      return c.json({ error: '找不到圖片資產' }, 404);
    }
    ctx.renderEngine.invalidateAsset(id);
    return c.json({ ok: true, id, clearedCardIds: result.clearedCardIds });
  });

  return app;
}
