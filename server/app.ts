import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { Hono } from 'hono';
import { ZodError } from 'zod';
import { APP_VERSION, WEB_DIST_DIR } from './config/paths.js';
import type { AppContext } from './context.js';
import { createAssetsRoute } from './routes/assets.js';
import { createCardsRoute } from './routes/cards.js';
import { createDeviceRoute } from './routes/device.js';
import { createFontsRoute } from './routes/fonts.js';
import { createNotesRoute } from './routes/notes.js';
import { createRenderRoute } from './routes/render.js';
import { createSettingsRoute } from './routes/settings.js';
import { createTemplatesRoute } from './routes/templates.js';
import { createTransferRoute } from './routes/transfer.js';

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

export function createApp(ctx: AppContext): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ZodError) {
      return c.json(
        {
          error: '請求欄位格式錯誤',
          issues: err.issues,
        },
        400,
      );
    }
    const message = err instanceof Error ? err.message : '伺服器內部錯誤';
    return c.json({ error: message }, 500);
  });

  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      version: APP_VERSION,
      homeDir: ctx.paths.homeDir,
      fontsMode: ctx.fontManager.getStatus().mode,
    });
  });

  app.route('/api/templates', createTemplatesRoute());
  app.route('/api/render', createRenderRoute(ctx));
  app.route('/api/cards', createCardsRoute(ctx));
  app.route('/api/assets', createAssetsRoute(ctx));
  app.route('/api/device', createDeviceRoute(ctx));
  app.route('/api/fonts', createFontsRoute(ctx));
  app.route('/api/notes', createNotesRoute(ctx));
  app.route('/api/settings', createSettingsRoute(ctx));
  app.route('/api/transfer', createTransferRoute(ctx));

  // 託管建置後的靜態 Web UI（dist/web/）
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: 'Not found' }, 404);
    }
    if (!existsSync(WEB_DIST_DIR)) {
      return c.text(
        'eink-board Web UI 尚未建置。開發模式請執行 npm run dev，正式使用請先執行 npm run build。',
        503,
      );
    }

    const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
    const safeRel = normalize(reqPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
    const candidate = join(WEB_DIST_DIR, safeRel);

    if (existsSync(candidate) && !candidate.endsWith('/')) {
      const ext = extname(candidate).toLowerCase();
      const content = readFileSync(candidate);
      return new Response(new Uint8Array(content), {
        status: 200,
        headers: {
          'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
          'Cache-Control': safeRel.startsWith('assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        },
      });
    }

    const indexHtml = join(WEB_DIST_DIR, 'index.html');
    if (existsSync(indexHtml)) {
      return new Response(readFileSync(indexHtml, 'utf8'), {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    return c.text('Not found', 404);
  });

  return app;
}
