import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server/app.js';
import { resolveAppPaths } from '../server/config/paths.js';
import { type AppContext, createAppContext } from '../server/context.js';
import { CURRENT_SCHEMA_VERSION, openDatabase } from '../server/db/database.js';
import { DEFAULT_APP_SETTINGS, SettingsRepo } from '../server/db/settings.repo.js';
import type { AppSettings, DbBackupRecord, StorageOverview } from '../shared/types.js';

describe('SettingsRepo Persistence & Resilience', () => {
  let tmpHome: string;

  before(() => {
    tmpHome = mkdtempSync(join(tmpdir(), 'eink-board-settings-repo-'));
  });

  after(() => {
    rmSync(tmpHome, { recursive: true, force: true });
  });

  it('returns defaults initially and persists updates across database reopen', () => {
    const paths = resolveAppPaths(join(tmpHome, 'persist-case'));
    const db1 = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    const repo1 = new SettingsRepo(db1);

    assert.deepEqual(repo1.getAll(), DEFAULT_APP_SETTINGS);

    const updated = repo1.update({
      defaultDeviceId: 'kobo-libra-2',
      ejectAfterDeploy: false,
      maxDbBackups: 15,
      notesDefaultAlign: 'center',
      notesDefaultFrame: 'notched',
      defaultBarcodeType: 'tw-carrier',
      defaultBarcodeValue: '/ABC123+',
    });

    assert.deepEqual(updated, {
      defaultDeviceId: 'kobo-libra-2',
      ejectAfterDeploy: false,
      maxDbBackups: 15,
      notesDefaultAlign: 'center',
      notesDefaultFrame: 'notched',
      defaultBarcodeType: 'tw-carrier',
      defaultBarcodeValue: '/ABC123+',
    });
    db1.close();

    // 重新開啟資料庫驗證持久化
    const db2 = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    const repo2 = new SettingsRepo(db2);
    assert.deepEqual(repo2.getAll(), updated);
    db2.close();
  });

  it('degrades gracefully on corrupt JSON or invalid stored values and isolates non-portable keys', () => {
    const paths = resolveAppPaths(join(tmpHome, 'corrupt-case'));
    const db = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    const repo = new SettingsRepo(db);

    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('defaultDeviceId', '{bad-json');
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('maxDbBackups', '999');
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('ejectAfterDeploy', '"not-bool"');
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('notesDefaultAlign', '"center"');

    // 模擬未來 v0.5.0 本機同步設定
    repo.setRaw('sync.folderPath', '/Users/example/iCloud/eink-sync');

    const loaded = repo.getAll();
    assert.equal(loaded.defaultDeviceId, DEFAULT_APP_SETTINGS.defaultDeviceId);
    assert.equal(loaded.maxDbBackups, DEFAULT_APP_SETTINGS.maxDbBackups);
    assert.equal(loaded.ejectAfterDeploy, DEFAULT_APP_SETTINGS.ejectAfterDeploy);
    assert.equal(loaded.notesDefaultAlign, 'center');

    // 可攜設定不包含機器專屬 sync.folderPath
    const portable = repo.getPortableSettings();
    assert.equal('sync.folderPath' in portable, false);
    assert.equal(repo.getRaw<string>('sync.folderPath'), '/Users/example/iCloud/eink-sync');

    const rawAll = repo.listRaw();
    assert.equal(rawAll['sync.folderPath'], '/Users/example/iCloud/eink-sync');

    assert.equal(repo.deleteKey('sync.folderPath'), true);
    assert.equal(repo.getRaw('sync.folderPath'), undefined);
    assert.equal(repo.deleteKey('sync.folderPath'), false);

    db.close();
  });
});

describe('Settings & Storage REST API', () => {
  let tmpRoot: string;
  let homeDir: string;
  let ctx: AppContext;
  let app: ReturnType<typeof createApp>;

  before(async () => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'eink-board-settings-api-'));
    homeDir = join(tmpRoot, 'home');
    ctx = await createAppContext({ homeDir, seed: true, startWatcher: false });
    app = createApp(ctx);
  });

  after(() => {
    ctx.close();
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('GET and PATCH /api/settings persist preferences and validate inputs', async () => {
    const get1 = await app.request('/api/settings');
    assert.equal(get1.status, 200);
    const body1 = (await get1.json()) as { settings: AppSettings };
    assert.deepEqual(body1.settings, DEFAULT_APP_SETTINGS);

    const patchRes = await app.request('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        defaultDeviceId: 'kobo-sage',
        ejectAfterDeploy: false,
        maxDbBackups: 3,
        notesDefaultAlign: 'center',
        notesDefaultFrame: 'minimal',
        defaultBarcodeType: 'tw-carrier',
        defaultBarcodeValue: '/ABC123+',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as { settings: AppSettings };
    assert.equal(patched.settings.defaultDeviceId, 'kobo-sage');
    assert.equal(patched.settings.ejectAfterDeploy, false);
    assert.equal(patched.settings.maxDbBackups, 3);
    assert.equal(patched.settings.notesDefaultAlign, 'center');
    assert.equal(patched.settings.notesDefaultFrame, 'minimal');
    assert.equal(patched.settings.defaultBarcodeType, 'tw-carrier');
    assert.equal(patched.settings.defaultBarcodeValue, '/ABC123+');

    // 新建空白採買便條時，應自動帶入設定中心的預設條碼類型與內容
    const createReceiptRes = await app.request('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'memo', templateId: 'market-receipt' }),
    });
    assert.equal(createReceiptRes.status, 201);
    const createdReceipt = (await createReceiptRes.json()) as {
      card: { id: string; data: Record<string, unknown> };
    };
    assert.equal(createdReceipt.card.data.barcodeType, 'tw-carrier');
    assert.equal(createdReceipt.card.data.barcodeLabel, '/ABC123+');

    // 清理此測試卡片，避免影響後續 storage 測試的初始 5 張卡片計數
    const delReceiptRes = await app.request(`/api/cards/${createdReceipt.card.id}`, {
      method: 'DELETE',
    });
    assert.equal(delReceiptRes.status, 200);

    const get2 = await app.request('/api/settings');
    assert.equal(get2.status, 200);
    const body2 = (await get2.json()) as { settings: AppSettings };
    assert.deepEqual(body2.settings, patched.settings);

    // 驗證非法輸入回傳 HTTP 400
    const badDevice = await app.request('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultDeviceId: 'non-existent-kobo' }),
    });
    assert.equal(badDevice.status, 400);

    const badLimit = await app.request('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxDbBackups: 0 }),
    });
    assert.equal(badLimit.status, 400);
  });

  it('GET /api/settings/storage reports paths, directory stats, schema version, and EINK_BOARD_HOME source', async () => {
    // 放入已知大小的測試檔案以驗證容量與檔案數統計
    writeFileSync(join(ctx.paths.fontsDir, 'sample-font.ttf'), Buffer.alloc(2048, 65));
    mkdirSync(join(ctx.paths.backupsDir, 'kobo-device-demo'), { recursive: true });
    writeFileSync(join(ctx.paths.backupsDir, 'kobo-device-demo', 'orig.png'), Buffer.alloc(1024, 66));

    const prevEnv = process.env.EINK_BOARD_HOME;
    try {
      process.env.EINK_BOARD_HOME = homeDir;
      const res = await app.request('/api/settings/storage');
      assert.equal(res.status, 200);
      const { storage } = (await res.json()) as { storage: StorageOverview };

      assert.equal(storage.homeDir, ctx.paths.homeDir);
      assert.equal(storage.homeDirSource, 'env');
      assert.equal(storage.dbPath, ctx.paths.dbPath);
      assert.equal(storage.assetsDir, ctx.paths.assetsDir);
      assert.equal(storage.fontsDir, ctx.paths.fontsDir);
      assert.equal(storage.backupsDir, ctx.paths.backupsDir);
      assert.equal(storage.dbBackupsDir, ctx.paths.dbBackupsDir);
      assert.equal(storage.schemaVersion, CURRENT_SCHEMA_VERSION);
      assert.equal(storage.currentSchemaVersion, CURRENT_SCHEMA_VERSION);
      assert.ok(storage.dbSizeBytes > 0);
      assert.equal(storage.counts.cards, 5);
      assert.equal(storage.counts.assets, 2);

      const fontsStat = storage.directories.find((d) => d.key === 'fonts');
      assert.ok(fontsStat);
      assert.equal(fontsStat.fileCount, 1);
      assert.equal(fontsStat.sizeBytes, 2048);

      const backupsStat = storage.directories.find((d) => d.key === 'backups');
      assert.ok(backupsStat);
      assert.ok(backupsStat.fileCount >= 1);
      assert.ok(backupsStat.sizeBytes >= 1024);

      assert.ok(storage.totalSizeBytes >= storage.dbSizeBytes + 2048 + 1024);
    } finally {
      if (prevEnv === undefined) {
        delete process.env.EINK_BOARD_HOME;
      } else {
        process.env.EINK_BOARD_HOME = prevEnv;
      }
    }
  });

  it('POST /api/settings/backups creates readable standalone backups and honors maxDbBackups', async () => {
    // 將保留上限設為 2 份
    const patchRes = await app.request('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxDbBackups: 2 }),
    });
    assert.equal(patchRes.status, 200);

    let lastBackup: DbBackupRecord | null = null;
    let lastStorage: StorageOverview | null = null;

    for (let i = 0; i < 3; i += 1) {
      const res = await app.request('/api/settings/backups', { method: 'POST' });
      assert.equal(res.status, 201);
      const body = (await res.json()) as {
        ok: boolean;
        backup: DbBackupRecord;
        storage: StorageOverview;
      };
      assert.equal(body.ok, true);
      assert.equal(existsSync(body.backup.path), true);
      lastBackup = body.backup;
      lastStorage = body.storage;
    }

    assert.ok(lastBackup);
    assert.ok(lastStorage);
    // 超過 maxDbBackups=2 時應自動裁剪為 2 份
    assert.equal(lastStorage.dbBackups.length, 2);
    assert.equal(lastStorage.dbBackups[0].filename, lastBackup.filename);

    // 驗證備份檔為獨立可讀取的 SQLite 資料庫
    const backupDb = new DatabaseSync(lastBackup.path, { readOnly: true });
    try {
      const row = backupDb.prepare('SELECT COUNT(*) AS count FROM cards').get() as { count: number };
      assert.equal(row.count, 5);
    } finally {
      backupDb.close();
    }
  });
});
