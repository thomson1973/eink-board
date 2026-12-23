import { Hono } from 'hono';
import type { AppContext } from '../context.js';

export function createFontsRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.get('/status', (c) => {
    return c.json(ctx.fontManager.getStatus());
  });

  app.post('/install', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const background = Boolean((body as { background?: boolean }).background);

    const promise = ctx.fontManager.installCuratedFonts(() => {
      ctx.renderEngine.reloadCompiler();
    });

    if (background) {
      void promise;
      return c.json(ctx.fontManager.getStatus(), 202);
    }

    const status = await promise;
    return c.json(status);
  });

  return app;
}
