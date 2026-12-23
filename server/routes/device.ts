import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type { ConnectedKoboDevice, TemplateId } from '../../shared/types.js';
import type { AppContext } from '../context.js';
import type { EjectResult } from '../device/kobo-sync.js';

const deploySchema = z.object({
  mode: z.enum(['single', 'deck']).default('single'),
  cardId: z.string().optional(),
  templateId: z
    .enum([
      'recipe-kitchen',
      'focus-card',
      'market-receipt',
      'gallery-poster',
      'botanical-poster',
      'reading-excerpt',
    ])
    .optional(),
  title: z.string().optional(),
  data: z.record(z.unknown()).optional(),
  assetId: z.string().nullable().optional(),
  cardIds: z.array(z.string()).optional(),
  ejectAfter: z.boolean().default(false),
});

function toSafeAsciiSlug(input: string, fallback: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return ascii || fallback;
}

export function createDeviceRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.get('/status', (c) => {
    const devices = ctx.deviceWatcher.pollNow();
    return c.json({
      connected: devices.length > 0,
      device: devices[0] ?? null,
      devices,
    });
  });

  app.get('/events', (c) => {
    return streamSSE(c, async (stream) => {
      const sendSnapshot = async (devices: ConnectedKoboDevice[]) => {
        await stream.writeSSE({
          event: 'device',
          data: JSON.stringify({
            connected: devices.length > 0,
            device: devices[0] ?? null,
            devices,
          }),
        });
      };

      await sendSnapshot(ctx.deviceWatcher.pollNow());

      const onChange = (devices: ConnectedKoboDevice[]) => {
        void sendSnapshot(devices);
      };
      ctx.deviceWatcher.on('change', onChange);

      const heartbeat = setInterval(() => {
        void stream.writeSSE({ event: 'ping', data: String(Date.now()) });
      }, 25_000);

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          clearInterval(heartbeat);
          ctx.deviceWatcher.off('change', onChange);
          resolve();
        });
      });
    });
  });

  app.post('/backup', (c) => {
    const devices = ctx.deviceWatcher.pollNow();
    const device = devices[0];
    if (!device) {
      return c.json({ error: '未偵測到已連接的 Kobo 閱讀器' }, 404);
    }
    const res = ctx.koboSync.backupOriginal(device);
    ctx.deviceWatcher.pollNow(true);
    return c.json(res);
  });

  app.post('/deploy', async (c) => {
    const body = await c.req.json();
    const parsed = deploySchema.parse(body);

    const devices = ctx.deviceWatcher.pollNow();
    const device = devices[0];
    if (!device) {
      return c.json({ error: '未偵測到已連接的 Kobo 閱讀器，請先接上 USB 並在閱讀器點選「連線」。' }, 404);
    }

    const buffersToDeploy: Array<{ filename: string; buffer: Buffer }> = [];
    const deployedCardIds: string[] = [];

    if (parsed.mode === 'single') {
      let templateId: TemplateId;
      let data: Record<string, unknown>;
      let assetId: string | null = null;
      let slugBase = 'card';

      if (parsed.cardId) {
        const card = ctx.cardsRepo.getById(parsed.cardId);
        if (!card) return c.json({ error: '找不到指定的卡片' }, 404);
        templateId = card.templateId;
        data = parsed.data ?? card.data;
        assetId = parsed.assetId !== undefined ? parsed.assetId : card.assetId;
        slugBase = `${card.templateId}-${card.id}`;
        deployedCardIds.push(card.id);
      } else if (parsed.templateId && parsed.data) {
        templateId = parsed.templateId;
        data = parsed.data;
        assetId = parsed.assetId ?? null;
        slugBase = parsed.templateId;
      } else {
        return c.json({ error: '單卡部署需要提供 cardId 或 templateId + data' }, 400);
      }

      const assetInfo = assetId ? ctx.assetsRepo.getStoragePath(assetId) : null;
      const rendered = await ctx.renderEngine.render({
        templateId,
        data,
        device: device.model,
        assetFilePath: assetInfo?.path ?? null,
        assetCacheKey: assetId,
      });

      if (rendered.meta.overflow) {
        return c.json(
          {
            error: `內容超出單頁（共 ${rendered.meta.pages} 頁），已攔截印製，請先精簡內容。`,
            overflow: true,
            pages: rendered.meta.pages,
          },
          422,
        );
      }

      buffersToDeploy.push({
        filename: `eink-board-${toSafeAsciiSlug(slugBase, 'card')}.png`,
        buffer: rendered.pngBuffer,
      });
    } else {
      // Deck 模式（多張海報輪播組）
      const deckCards =
        parsed.cardIds && parsed.cardIds.length > 0
          ? parsed.cardIds
              .map((id) => ctx.cardsRepo.getById(id))
              .filter((card): card is NonNullable<typeof card> => card !== null)
          : ctx.cardsRepo.list({ inDeck: true });

      if (deckCards.length === 0) {
        return c.json({ error: '輪播組目前是空的，請先將至少一張卡片加入輪播組。' }, 400);
      }

      for (let i = 0; i < deckCards.length; i++) {
        const card = deckCards[i];
        const assetInfo = card.assetId ? ctx.assetsRepo.getStoragePath(card.assetId) : null;
        const rendered = await ctx.renderEngine.render({
          templateId: card.templateId,
          data: card.data,
          device: device.model,
          assetFilePath: assetInfo?.path ?? null,
          assetCacheKey: card.assetId,
        });

        if (rendered.meta.overflow) {
          return c.json(
            {
              error: `輪播組中的「${card.title}」超出單頁（共 ${rendered.meta.pages} 頁），請精簡後再同步。`,
              overflow: true,
              cardId: card.id,
            },
            422,
          );
        }

        const idxPrefix = String(i + 1).padStart(2, '0');
        buffersToDeploy.push({
          filename: `${idxPrefix}-${toSafeAsciiSlug(`${card.templateId}-${card.id}`, `card-${idxPrefix}`)}.png`,
          buffer: rendered.pngBuffer,
        });
        deployedCardIds.push(card.id);
      }
    }

    const syncResult = ctx.koboSync.deployBuffers(device, buffersToDeploy);
    const deployment = ctx.deploymentsRepo.record({
      deviceKey: device.deviceKey,
      deviceName: device.model.name,
      mode: parsed.mode,
      cardIds: deployedCardIds,
      files: syncResult.files,
    });
    if (deployedCardIds.length > 0) {
      ctx.cardsRepo.markPrinted(deployedCardIds);
    }

    let ejectResult: EjectResult | null = null;
    if (parsed.ejectAfter) {
      ctx.deviceWatcher.setSuspended(true);
      try {
        ejectResult = await ctx.koboSync.eject(device, { settleMs: 450 });
      } catch (err) {
        ejectResult = {
          elapsedMs: 0,
          output: '',
          unmounted: false,
          attempts: 4,
          error: err instanceof Error ? err.message : '安全退片失敗',
        };
      } finally {
        ctx.deviceWatcher.setSuspended(false);
      }
    }

    ctx.deviceWatcher.pollNow(true);

    return c.json({
      ok: true,
      mode: parsed.mode,
      deployment,
      sync: syncResult,
      eject: ejectResult,
    });
  });

  app.post('/restore', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const ejectAfter = Boolean((body as { ejectAfter?: boolean }).ejectAfter);

    const devices = ctx.deviceWatcher.pollNow();
    const device = devices[0];
    if (!device) {
      return c.json({ error: '未偵測到已連接的 Kobo 閱讀器' }, 404);
    }

    const restoreResult = ctx.koboSync.restoreOriginal(device);
    let ejectResult: EjectResult | null = null;
    if (ejectAfter) {
      ctx.deviceWatcher.setSuspended(true);
      try {
        ejectResult = await ctx.koboSync.eject(device, { settleMs: 450 });
      } catch (err) {
        ejectResult = {
          elapsedMs: 0,
          output: '',
          unmounted: false,
          attempts: 4,
          error: err instanceof Error ? err.message : '安全退片失敗',
        };
      } finally {
        ctx.deviceWatcher.setSuspended(false);
      }
    }
    ctx.deviceWatcher.pollNow(true);

    return c.json({
      ok: true,
      restore: restoreResult,
      eject: ejectResult,
    });
  });

  app.post('/eject', async (c) => {
    const devices = ctx.deviceWatcher.pollNow();
    const device = devices[0];
    if (!device) {
      return c.json({ error: '未偵測到已連接的 Kobo 閱讀器' }, 404);
    }
    ctx.deviceWatcher.setSuspended(true);
    try {
      const ejectResult = await ctx.koboSync.eject(device);
      ctx.deviceWatcher.setSuspended(false);
      ctx.deviceWatcher.pollNow(true);
      return c.json({ ok: true, eject: ejectResult });
    } catch (err) {
      ctx.deviceWatcher.setSuspended(false);
      ctx.deviceWatcher.pollNow(true);
      return c.json(
        { error: err instanceof Error ? err.message : '安全退片失敗，請由 Finder 手動退出。' },
        409,
      );
    }
  });

  return app;
}
