import type { DatabaseSync } from 'node:sqlite';
import { type AppPaths, resolveAppPaths } from './config/paths.js';
import { AssetsRepo } from './db/assets.repo.js';
import { CardsRepo } from './db/cards.repo.js';
import { openDatabase } from './db/database.js';
import { DeploymentsRepo } from './db/deployments.repo.js';
import { ReadingNotesRepo } from './db/reading-notes.repo.js';
import { seedInitialDataIfEmpty } from './db/seed.js';
import { SettingsRepo } from './db/settings.repo.js';
import { KoboSyncService } from './device/kobo-sync.js';
import { DeviceWatcher } from './device/watcher.js';
import { RenderEngine } from './render/engine.js';
import { FontManager } from './render/fonts.js';

export interface AppContext {
  paths: AppPaths;
  db: DatabaseSync;
  cardsRepo: CardsRepo;
  assetsRepo: AssetsRepo;
  deploymentsRepo: DeploymentsRepo;
  readingNotesRepo: ReadingNotesRepo;
  settingsRepo: SettingsRepo;
  fontManager: FontManager;
  renderEngine: RenderEngine;
  koboSync: KoboSyncService;
  deviceWatcher: DeviceWatcher;
  close: () => void;
}

export interface CreateAppContextOptions {
  homeDir?: string;
  volumesRoot?: string;
  seed?: boolean;
  startWatcher?: boolean;
}

export async function createAppContext(opts: CreateAppContextOptions = {}): Promise<AppContext> {
  const paths = resolveAppPaths(opts.homeDir);
  const db = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
  const cardsRepo = new CardsRepo(db);
  const assetsRepo = new AssetsRepo(db, paths.assetsDir);
  const deploymentsRepo = new DeploymentsRepo(db);
  const readingNotesRepo = new ReadingNotesRepo(db);
  const settingsRepo = new SettingsRepo(db);

  if (opts.seed !== false) {
    await seedInitialDataIfEmpty(cardsRepo, assetsRepo);
  }

  const fontManager = new FontManager(paths.fontsDir);
  const renderEngine = new RenderEngine(fontManager, {
    resolveAssetPath: (assetId) => assetsRepo.getStoragePath(assetId)?.path ?? null,
  });
  const koboSync = new KoboSyncService({
    volumesRoot: opts.volumesRoot,
    backupRoot: paths.backupsDir,
  });
  const deviceWatcher = new DeviceWatcher(koboSync, deploymentsRepo);

  if (opts.startWatcher !== false) {
    deviceWatcher.start();
  }

  return {
    paths,
    db,
    cardsRepo,
    assetsRepo,
    deploymentsRepo,
    readingNotesRepo,
    settingsRepo,
    fontManager,
    renderEngine,
    koboSync,
    deviceWatcher,
    close() {
      deviceWatcher.stop();
      db.close();
    },
  };
}
