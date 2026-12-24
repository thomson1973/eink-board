#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST_SERVER = resolve(ROOT, 'dist', 'server');

if (!existsSync(resolve(DIST_SERVER, 'index.js'))) {
  console.error('❌ 尚未建置伺服器產物（dist/server/index.js）。請先執行：npm run build');
  process.exit(1);
}

const [
  { startServer },
  { createAppContext },
  { resolveAppPaths },
  { KoboSyncService },
  { FontManager },
  { exportPortableArchive, importPortableArchive, previewPortableArchiveImport },
] = await Promise.all([
  import(pathToFileURL(resolve(DIST_SERVER, 'index.js')).href),
  import(pathToFileURL(resolve(DIST_SERVER, 'context.js')).href),
  import(pathToFileURL(resolve(DIST_SERVER, 'config', 'paths.js')).href),
  import(pathToFileURL(resolve(DIST_SERVER, 'device', 'kobo-sync.js')).href),
  import(pathToFileURL(resolve(DIST_SERVER, 'render', 'fonts.js')).href),
  import(pathToFileURL(resolve(DIST_SERVER, 'transfer', 'portable-archive.js')).href),
]);

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin'
      ? 'open'
      : process.platform === 'win32'
        ? 'cmd'
        : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } catch {
    // ignore if browser launch fails
  }
}

const args = process.argv.slice(2);
const cmd = args[0] && !args[0].startsWith('-') ? args[0] : 'serve';
const flags = new Set(args.filter((a) => a.startsWith('--')));
const positional = args.slice(cmd === 'serve' ? 0 : 1).filter((a) => !a.startsWith('--'));

function getOption(name) {
  const prefix = `--${name}=`;
  const found = args.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

if (cmd === 'help' || flags.has('--help') || flags.has('-h')) {
  console.log(`
eink-board — 電子紙桌卡印刷台（Kobo 零侵入同步）

用法：
  eink-board [--port=3210] [--no-open]   啟動本機 Web UI 印刷台
  eink-board status                      檢查已連接的 Kobo 閱讀器與待機設定
  eink-board deploy <png...> [--eject]   直接部署圖片至 Kobo .kobo/screensaver/
  eink-board restore [--eject]           一鍵還原首次備份的原始待機圖
  eink-board eject                       安全退片（macOS / Windows / Linux）
  eink-board fonts install               下載並驗證策展開源字型包至 ~/.eink-board/fonts
  eink-board export [path.zip]           匯出完整系統可讀封存檔（.zip）
  eink-board import <path.zip> [--mode=merge|replace] [--conflict=keep-newer|skip|duplicate] [--dry-run] [--no-settings]
                                         從封存檔匯入資料（預設安全合併，寫入前自動備份 DB）
`);
  process.exit(0);
}

if (cmd === 'serve') {
  const portOpt = getOption('port');
  const started = await startServer({
    port: portOpt ? Number(portOpt) : undefined,
    autoInstallFonts: !flags.has('--no-auto-fonts'),
  });

  console.log(`\n🖋️  eink-board 電子紙桌卡印刷台已啟動`);
  console.log(`   網址：${started.url}`);
  console.log(`   資料：${started.ctx.paths.homeDir}`);
  console.log(`   字型：${started.ctx.fontManager.getStatus().mode}\n`);

  if (!flags.has('--no-open')) {
    openBrowser(started.url);
  }

  const shutdown = () => {
    started.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} else if (cmd === 'status') {
  const paths = resolveAppPaths();
  const sync = new KoboSyncService({ backupRoot: paths.backupsDir });
  const devices = sync.detectDevices();
  if (devices.length === 0) {
    console.log('未偵測到已連接的 Kobo 閱讀器。');
    process.exit(0);
  }
  for (const d of devices) {
    console.log(`📱 ${d.model.name} (${d.model.width}×${d.model.height}, ${d.model.ppi} PPI)`);
    console.log(`   掛載：${d.mountPoint} | 韌體：${d.firmware} | 備份：${d.hasOriginalBackup ? '已建立' : '尚未建立'}`);
    console.log(`   待機圖：${d.screensaver.images.length} 張 | 垃圾檔：${d.screensaver.junkCount} 個`);
    for (const w of d.powerOptions.warnings) {
      console.log(`   ⚠️  ${w}`);
    }
  }
} else if (cmd === 'deploy') {
  const paths = resolveAppPaths();
  const sync = new KoboSyncService({ backupRoot: paths.backupsDir });
  const devices = sync.detectDevices();
  if (devices.length === 0) {
    console.error('❌ 未偵測到已連接的 Kobo 閱讀器。');
    process.exit(1);
  }
  if (positional.length === 0) {
    console.error('❌ 請指定至少一張 PNG/JPG 圖片路徑。');
    process.exit(1);
  }
  const items = positional.map((p) => {
    const abs = resolve(p);
    return { filename: basename(abs), buffer: readFileSync(abs) };
  });
  const res = sync.deployBuffers(devices[0], items);
  console.log(`✅ 已部署 ${res.files.length} 張至 ${devices[0].model.name}（${res.elapsedMs} ms，殘留垃圾檔 ${res.remainingJunk} 個）`);
  if (flags.has('--eject')) {
    const ej = await sync.eject(devices[0]);
    console.log(`🔌 安全退片完成（${ej.elapsedMs} ms）：${ej.output}`);
  }
} else if (cmd === 'restore') {
  const paths = resolveAppPaths();
  const sync = new KoboSyncService({ backupRoot: paths.backupsDir });
  const devices = sync.detectDevices();
  if (devices.length === 0) {
    console.error('❌ 未偵測到已連接的 Kobo 閱讀器。');
    process.exit(1);
  }
  const res = sync.restoreOriginal(devices[0]);
  console.log(`✅ 已還原 ${res.restored.length} 張原始待機圖（${res.elapsedMs} ms，殘留垃圾檔 ${res.remainingJunk} 個）`);
  if (flags.has('--eject')) {
    const ej = await sync.eject(devices[0]);
    console.log(`🔌 安全退片完成（${ej.elapsedMs} ms）：${ej.output}`);
  }
} else if (cmd === 'eject') {
  const paths = resolveAppPaths();
  const sync = new KoboSyncService({ backupRoot: paths.backupsDir });
  const devices = sync.detectDevices();
  if (devices.length === 0) {
    console.error('❌ 未偵測到已連接的 Kobo 閱讀器。');
    process.exit(1);
  }
  const ej = await sync.eject(devices[0]);
  console.log(`🔌 安全退片完成（${ej.elapsedMs} ms）：${ej.output}`);
} else if (cmd === 'fonts' && positional[0] === 'install') {
  const paths = resolveAppPaths();
  const fm = new FontManager(paths.fontsDir);
  console.log(`⬇️  下載策展開源字型包至 ${paths.fontsDir} ...`);
  const status = await fm.installCuratedFonts();
  if (status.error) {
    console.error(`❌ 下載失敗：${status.error}`);
    process.exit(1);
  }
  console.log(`✅ 字型包就緒（模式：${status.mode}，共 ${status.files.filter((f) => f.installed).length}/${status.files.length} 檔）`);
} else if (cmd === 'export') {
  const ctx = await createAppContext({ seed: false, startWatcher: false });
  try {
    const exported = exportPortableArchive(ctx);
    const outPath = resolve(positional[0] || exported.filename);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, exported.buffer);
    const { counts } = exported.manifest;
    console.log(`✅ 已匯出完整封存檔：${outPath}`);
    console.log(
      `   內容：卡片 ${counts.cards} 張、書摘 ${counts.readingNotes} 筆、圖片 ${counts.assets} 個、設定 ${counts.settings} 項（${exported.buffer.length} bytes）`,
    );
    for (const w of exported.warnings) {
      console.log(`   ⚠️  ${w}`);
    }
  } finally {
    ctx.close();
  }
} else if (cmd === 'import') {
  const archiveArg = positional[0];
  if (!archiveArg) {
    console.error('❌ 請指定封存檔路徑：eink-board import <path.zip> [--mode=merge|replace]');
    process.exit(1);
  }
  const archivePath = resolve(archiveArg);
  if (!existsSync(archivePath)) {
    console.error(`❌ 找不到封存檔：${archivePath}`);
    process.exit(1);
  }

  const modeOpt = getOption('mode') ?? 'merge';
  if (modeOpt !== 'merge' && modeOpt !== 'replace') {
    console.error(`❌ 不支援的 --mode 值：${modeOpt}（僅支援 merge 或 replace）`);
    process.exit(1);
  }

  const conflictOpt = getOption('conflict') ?? 'keep-newer';
  if (conflictOpt !== 'keep-newer' && conflictOpt !== 'skip' && conflictOpt !== 'duplicate') {
    console.error(
      `❌ 不支援的 --conflict 值：${conflictOpt}（僅支援 keep-newer、skip 或 duplicate）`,
    );
    process.exit(1);
  }

  const options = {
    mode: modeOpt,
    cardConflict: conflictOpt,
    includeSettings: !flags.has('--no-settings'),
  };

  const bytes = new Uint8Array(readFileSync(archivePath));
  const ctx = await createAppContext({ seed: false, startWatcher: false });
  try {
    if (flags.has('--dry-run')) {
      const preview = await previewPortableArchiveImport(ctx, bytes, options);
      const { cards, readingNotes, assets, settings } = preview.summary;
      console.log(`🔍 封存檔匯入預覽（${archivePath}）`);
      console.log(`   模式：${preview.options.mode} | 卡片衝突策略：${preview.options.cardConflict}`);
      console.log(
        `   圖片：新增 ${assets.create}、更新 ${assets.update}、略過 ${assets.skip}（共 ${assets.total}）`,
      );
      console.log(
        `   書摘：新增 ${readingNotes.create}、更新 ${readingNotes.update}、略過 ${readingNotes.skip}（共 ${readingNotes.total}）`,
      );
      console.log(
        `   卡片：新增 ${cards.create}、更新 ${cards.update}、副本 ${cards.duplicate}、略過 ${cards.skip}、衝突 ${cards.conflict}（共 ${cards.total}）`,
      );
      console.log(
        `   設定：${settings.willApply ? `將套用 ${settings.keys.length} 項（變更 ${settings.changedKeys.length} 項）` : '不套用'}`,
      );
      for (const w of preview.warnings) {
        console.log(`   ⚠️  ${w}`);
      }
    } else {
      const res = await importPortableArchive(ctx, bytes, options);
      console.log(`✅ 封存檔匯入完成（模式：${res.mode}）`);
      if (res.backup) {
        console.log(`   自動備份：${res.backup.path}`);
      }
      console.log(
        `   圖片：新增 ${res.applied.assets.created}、更新 ${res.applied.assets.updated}、略過 ${res.applied.assets.skipped}`,
      );
      console.log(
        `   書摘：新增 ${res.applied.readingNotes.created}、更新 ${res.applied.readingNotes.updated}、略過 ${res.applied.readingNotes.skipped}`,
      );
      console.log(
        `   卡片：新增 ${res.applied.cards.created}、更新 ${res.applied.cards.updated}、副本 ${res.applied.cards.duplicated}、略過 ${res.applied.cards.skipped}`,
      );
      console.log(
        `   設定：${res.applied.settings.appliedKeys.length > 0 ? `已套用 ${res.applied.settings.appliedKeys.join(', ')}` : '未變更'}`,
      );
      for (const w of res.warnings) {
        console.log(`   ⚠️  ${w}`);
      }
    }
  } catch (err) {
    console.error(`❌ 匯入失敗：${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  } finally {
    ctx.close();
  }
} else {
  console.error(`未知指令：${cmd}（請執行 eink-board --help 查看用法）`);
  process.exit(1);
}
