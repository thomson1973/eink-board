import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import { BARCODE_TYPES, type StorageDirectoryStats, type StorageOverview } from '../../shared/types.js';
import type { AppContext } from '../context.js';
import {
  backupDatabase,
  CURRENT_SCHEMA_VERSION,
  getDatabaseVersion,
  listDatabaseBackups,
} from '../db/database.js';
import {
  MAX_DB_BACKUPS,
  MAX_DEFAULT_BARCODE_VALUE_LEN,
  MIN_DB_BACKUPS,
  VALID_DEVICE_IDS,
} from '../db/settings.repo.js';

const updateSettingsSchema = z.object({
  defaultDeviceId: z
    .string()
    .trim()
    .min(1)
    .refine((id) => VALID_DEVICE_IDS.has(id), '不支援的 Kobo 裝置型號 ID')
    .optional(),
  ejectAfterDeploy: z.boolean().optional(),
  maxDbBackups: z.number().int().min(MIN_DB_BACKUPS).max(MAX_DB_BACKUPS).optional(),
  notesDefaultAlign: z.enum(['left', 'center']).optional(),
  notesDefaultFrame: z.enum(['corners', 'notched', 'minimal']).optional(),
  defaultBarcodeType: z.enum(BARCODE_TYPES).optional(),
  defaultBarcodeValue: z.string().max(MAX_DEFAULT_BARCODE_VALUE_LEN).optional(),
});

function inspectDirectory(dirPath: string): { exists: boolean; fileCount: number; sizeBytes: number } {
  if (!existsSync(dirPath)) {
    return { exists: false, fileCount: 0, sizeBytes: 0 };
  }

  let fileCount = 0;
  let sizeBytes = 0;

  const stack: string[] = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = join(current, entry.name);
      let st;
      try {
        st = lstatSync(fullPath);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) {
        continue;
      }
      if (st.isDirectory()) {
        stack.push(fullPath);
      } else if (st.isFile()) {
        fileCount += 1;
        sizeBytes += st.size;
      }
    }
  }

  return { exists: true, fileCount, sizeBytes };
}

function getFileSize(filePath: string): number {
  try {
    const st = statSync(filePath);
    return st.isFile() ? st.size : 0;
  } catch {
    return 0;
  }
}

function queryTableCount(ctx: AppContext, table: 'cards' | 'assets' | 'reading_notes' | 'deployments'): number {
  const row = ctx.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as
    | { count?: number }
    | undefined;
  return typeof row?.count === 'number' ? row.count : 0;
}

function detectHomeDirSource(homeDir: string): StorageOverview['homeDirSource'] {
  const resolvedHome = resolve(homeDir);
  const envHome = process.env.EINK_BOARD_HOME?.trim();
  if (envHome && resolve(envHome) === resolvedHome) {
    return 'env';
  }
  const defaultHome = resolve(join(homedir(), '.eink-board'));
  if (resolvedHome === defaultHome) {
    return 'default';
  }
  return 'custom';
}

export function buildStorageOverview(ctx: AppContext): StorageOverview {
  const { paths } = ctx;
  const homeStats = inspectDirectory(paths.homeDir);
  const assetsStats = inspectDirectory(paths.assetsDir);
  const fontsStats = inspectDirectory(paths.fontsDir);
  const backupsStats = inspectDirectory(paths.backupsDir);
  const dbBackupsStats = inspectDirectory(paths.dbBackupsDir);

  const directories: StorageDirectoryStats[] = [
    {
      key: 'assets',
      label: '圖片資產（assets）',
      path: paths.assetsDir,
      ...assetsStats,
    },
    {
      key: 'fonts',
      label: '開源字型包（fonts）',
      path: paths.fontsDir,
      ...fontsStats,
    },
    {
      key: 'backups',
      label: '全部備份（backups，含裝置與 DB）',
      path: paths.backupsDir,
      ...backupsStats,
    },
    {
      key: 'dbBackups',
      label: '資料庫自動備份（backups/db）',
      path: paths.dbBackupsDir,
      ...dbBackupsStats,
    },
  ];

  return {
    homeDir: paths.homeDir,
    homeDirSource: detectHomeDirSource(paths.homeDir),
    dbPath: paths.dbPath,
    assetsDir: paths.assetsDir,
    fontsDir: paths.fontsDir,
    backupsDir: paths.backupsDir,
    dbBackupsDir: paths.dbBackupsDir,
    dbSizeBytes: getFileSize(paths.dbPath),
    dbWalSizeBytes: getFileSize(`${paths.dbPath}-wal`) + getFileSize(`${paths.dbPath}-shm`),
    totalSizeBytes: homeStats.sizeBytes,
    totalFileCount: homeStats.fileCount,
    schemaVersion: getDatabaseVersion(ctx.db),
    currentSchemaVersion: CURRENT_SCHEMA_VERSION,
    counts: {
      cards: queryTableCount(ctx, 'cards'),
      assets: queryTableCount(ctx, 'assets'),
      readingNotes: queryTableCount(ctx, 'reading_notes'),
      deployments: queryTableCount(ctx, 'deployments'),
    },
    directories,
    dbBackups: listDatabaseBackups(paths.dbBackupsDir),
  };
}

export function createSettingsRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.get('/', (c) => {
    const settings = ctx.settingsRepo.getAll();
    return c.json({ settings });
  });

  app.patch('/', async (c) => {
    const body = await c.req.json();
    const parsed = updateSettingsSchema.parse(body);
    const settings = ctx.settingsRepo.update(parsed);
    return c.json({ settings });
  });

  app.get('/storage', (c) => {
    const storage = buildStorageOverview(ctx);
    return c.json({ storage });
  });

  app.post('/backups', (c) => {
    const settings = ctx.settingsRepo.getAll();
    const backup = backupDatabase(ctx.db, ctx.paths.dbPath, {
      backupDir: ctx.paths.dbBackupsDir,
      maxBackups: settings.maxDbBackups,
    });
    if (!backup) {
      return c.json({ error: '目前資料庫不支援建立檔案備份' }, 400);
    }
    const storage = buildStorageOverview(ctx);
    return c.json({ ok: true, backup, storage }, 201);
  });

  return app;
}
