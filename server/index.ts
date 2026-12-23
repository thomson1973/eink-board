import { createServer } from 'node:net';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createAppContext } from './context.js';

async function findAvailablePort(startPort: number, host: string): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    const ok = await new Promise<boolean>((resolve) => {
      const srv = createServer();
      srv.once('error', () => resolve(false));
      srv.once('listening', () => {
        srv.close(() => resolve(true));
      });
      srv.listen(port, host);
    });
    if (ok) return port;
  }
  throw new Error(`無法在 ${startPort}–${startPort + 19} 找到可用連接埠`);
}

export interface StartServerOptions {
  port?: number;
  host?: string;
  homeDir?: string;
  autoInstallFonts?: boolean;
}

export async function startServer(opts: StartServerOptions = {}) {
  const host = opts.host ?? '127.0.0.1';
  const requestedPort = opts.port ?? Number(process.env.PORT || 3210);
  const port = await findAvailablePort(requestedPort, host);

  const ctx = await createAppContext({ homeDir: opts.homeDir });
  const app = createApp(ctx);

  const server = serve({
    fetch: app.fetch,
    hostname: host,
    port,
  });

  const url = `http://${host}:${port}`;

  // 首次啟動且字型包未完整時，背景靜默補齊開源字型包（絕不阻塞啟動）
  if (opts.autoInstallFonts !== false && ctx.fontManager.getStatus().mode !== 'curated') {
    void ctx.fontManager.installCuratedFonts(() => {
      ctx.renderEngine.reloadCompiler();
    });
  }

  return {
    url,
    port,
    host,
    ctx,
    close() {
      ctx.close();
      server.close();
    },
  };
}

// 直接執行 server/index.ts（開發模式）
const isDirect =
  process.argv[1] &&
  (process.argv[1].endsWith('server/index.ts') || process.argv[1].endsWith('server/index.js'));

if (isDirect) {
  const started = await startServer({ autoInstallFonts: false });
  console.log(`\n🖋️  eink-board 印刷台已啟動 → ${started.url}`);
  console.log(`   資料目錄：${started.ctx.paths.homeDir}`);
  console.log(`   字型狀態：${started.ctx.fontManager.getStatus().mode}\n`);

  const shutdown = () => {
    started.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
