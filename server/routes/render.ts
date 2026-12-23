import { Hono } from 'hono';
import { z } from 'zod';
import type { TemplateId } from '../../shared/types.js';
import type { AppContext } from '../context.js';
import { getDeviceById } from '../device/kobo-models.js';

const previewRequestSchema = z.object({
  templateId: z.enum([
    'recipe-kitchen',
    'focus-card',
    'market-receipt',
    'gallery-poster',
    'botanical-poster',
    'reading-excerpt',
  ]),
  deviceId: z.string().optional(),
  data: z.record(z.unknown()).default({}),
  assetId: z.string().nullable().optional(),
});

export function createRenderRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.post('/preview', async (c) => {
    const body = await c.req.json();
    const parsed = previewRequestSchema.parse(body);

    const device = getDeviceById(parsed.deviceId);
    const assetInfo = parsed.assetId ? ctx.assetsRepo.getStoragePath(parsed.assetId) : null;

    const result = await ctx.renderEngine.render({
      templateId: parsed.templateId as TemplateId,
      data: parsed.data,
      device,
      assetFilePath: assetInfo?.path ?? null,
      assetCacheKey: parsed.assetId ?? null,
    });

    return new Response(new Uint8Array(result.pngBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store',
        'X-Eink-Pages': String(result.meta.pages),
        'X-Eink-Overflow': result.meta.overflow ? 'true' : 'false',
        'X-Eink-Width': String(result.meta.width),
        'X-Eink-Height': String(result.meta.height),
        'X-Eink-Render-Ms': String(result.meta.renderMs),
        'X-Eink-Dither-Ms': String(result.meta.ditherMs),
        'X-Eink-Bytes': String(result.meta.bytes),
        'X-Eink-Cached': result.meta.cached ? 'true' : 'false',
      },
    });
  });

  return app;
}
