import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function findPackageRoot(startDir: string): string {
  let dir = resolve(startDir);
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, 'package.json'))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(startDir, '../..');
}

export const PACKAGE_ROOT = findPackageRoot(__dirname);

function readPackageVersion(): string {
  try {
    const raw = readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : '0.4.0';
  } catch {
    return '0.4.0';
  }
}

export const APP_VERSION = readPackageVersion();
export const TYPST_TEMPLATES_DIR = join(PACKAGE_ROOT, 'server', 'templates', 'typst');
export const BUNDLED_ASSETS_DIR = join(PACKAGE_ROOT, 'assets');
export const WEB_DIST_DIR = join(PACKAGE_ROOT, 'dist', 'web');
export const LEGACY_POC_BACKUP_DIR = join(PACKAGE_ROOT, '.kobo-backup');

export interface AppPaths {
  homeDir: string;
  dbPath: string;
  fontsDir: string;
  assetsDir: string;
  backupsDir: string;
  dbBackupsDir: string;
}

export function resolveAppPaths(customHome?: string): AppPaths {
  const homeDir = resolve(
    customHome || process.env.EINK_BOARD_HOME || join(homedir(), '.eink-board'),
  );
  const paths: AppPaths = {
    homeDir,
    dbPath: join(homeDir, 'data.db'),
    fontsDir: join(homeDir, 'fonts'),
    assetsDir: join(homeDir, 'assets'),
    backupsDir: join(homeDir, 'backups'),
    dbBackupsDir: join(homeDir, 'backups', 'db'),
  };

  mkdirSync(paths.homeDir, { recursive: true });
  mkdirSync(paths.fontsDir, { recursive: true });
  mkdirSync(paths.assetsDir, { recursive: true });
  mkdirSync(paths.backupsDir, { recursive: true });
  mkdirSync(paths.dbBackupsDir, { recursive: true });

  return paths;
}
