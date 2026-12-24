import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import sharp from 'sharp';
import { createApp } from '../server/app.js';
import { createAppContext, type AppContext } from '../server/context.js';
import { CURRENT_SCHEMA_VERSION, listDatabaseBackups, openDatabase } from '../server/db/database.js';
import {
  ArchiveValidationError,
  exportPortableArchive,
  importPortableArchive,
  previewPortableArchiveImport,
} from '../server/transfer/portable-archive.js';
import type { ArchiveImportResult, ArchivePreviewResult } from '../shared/types.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeTestPng(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: { r, g, b },
    },
  })
    .png()
    .toBuffer();
}

async function seedRichContext(ctx: AppContext) {
  const imgA = await makeTestPng(30, 80, 120);
  const imgB = await makeTestPng(200, 150, 90);
  const assetA = await ctx.assetsRepo.saveBuffer(imgA, 'matcha-roll.png');
  const assetB = await ctx.assetsRepo.saveBuffer(imgB, 'autumn-leaf.png');

  ctx.readingNotesRepo.upsertFromKobo('device-secret-serial-xyz', [
    {
      bookmarkId: 'kobo-bm-001',
      type: 'highlight',
      bookTitle: '陰翳禮讚',
      author: '谷崎潤一郎',
      chapterTitle: '第一章',
      chapterProgress: 24,
      quoteText: '美不存在於物體之中，而存在於物體與物體產生的陰翳與明暗之間。',
      annotation: '非常適合做成極簡活版書摘卡',
      highlightedAt: '2026-12-20T08:00:00.000Z',
    },
    {
      bookmarkId: 'kobo-bm-002',
      type: 'note',
      bookTitle: '設計中的設計',
      author: '原研哉',
      chapterTitle: '白',
      chapterProgress: 65,
      quoteText: '白並非色彩本身，而是感受色彩的容器。',
      annotation: '留白哲學',
      highlightedAt: '2026-12-21T09:30:00.000Z',
    },
  ]);

  const notes = ctx.readingNotesRepo.list();
  const note1 = notes.find((n) => n.sourceId === 'kobo-bm-001')!;
  ctx.readingNotesRepo.update(note1.id, { tags: ['美學', '日本'], starred: true });

  const card1 = ctx.cardsRepo.create({
    kind: 'library',
    templateId: 'recipe-kitchen',
    title: '小山園抹茶生乳捲',
    tags: ['甜點', '常備'],
    data: { title: '小山園抹茶生乳捲', subtitle: '低糖配方', steps: ['打發鮮奶油', '捲起冷藏'] },
    notesMarkdown: '# 詳細備註\n記得使用冰盆。',
    assetId: assetA.id,
    pinned: true,
    inDeck: true,
  });

  const card2 = ctx.cardsRepo.create({
    kind: 'library',
    templateId: 'reading-excerpt',
    title: '《陰翳禮讚》陰翳與明暗',
    tags: ['閱讀', '陰翳禮讚'],
    data: { quote: note1.quoteText, bookTitle: note1.bookTitle, align: 'center', frameStyle: 'notched' },
    notesMarkdown: '來自 Kobo 書摘庫',
    sourceNoteId: note1.id,
    pinned: false,
    inDeck: true,
  });

  const card3 = ctx.cardsRepo.create({
    kind: 'memo',
    templateId: 'botanical-poster',
    title: '秋日銀杏標本',
    tags: ['植物'],
    data: { title: 'Ginkgo Biloba' },
    assetId: assetB.id,
    pinned: false,
    inDeck: true,
  });

  // 故意自訂非建立順序的輪播順序，驗證 deckOrder 100% 保留
  ctx.cardsRepo.reorderDeck([card3.id, card1.id, card2.id]);
  ctx.cardsRepo.markPrinted([card1.id]);

  // 設定可攜偏好 + 故意寫入一個非可攜本機欄位，驗證匯出時會隔離
  ctx.settingsRepo.update({
    defaultDeviceId: 'kobo-sage',
    ejectAfterDeploy: false,
    maxDbBackups: 15,
    notesDefaultAlign: 'center',
    notesDefaultFrame: 'notched',
  });
  ctx.settingsRepo.setRaw('localSyncFolder', '/Users/secret/iCloud/eink');

  return { assetA, assetB, imgA, imgB, note1, card1, card2, card3 };
}

describe('M2-3 Portable Archive (Export / Preview / Import / API / CLI)', () => {
  after(() => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exports a portable zip archive excluding machine-local secrets and restores 100% into an empty DB', async () => {
    const srcHome = makeTempDir('eink-archive-src-');
    const dstHome = makeTempDir('eink-archive-dst-');
    const srcCtx = await createAppContext({ homeDir: srcHome, seed: false, startWatcher: false });
    const dstCtx = await createAppContext({ homeDir: dstHome, seed: false, startWatcher: false });

    try {
      const seeded = await seedRichContext(srcCtx);
      const exported = exportPortableArchive(srcCtx);

      assert.match(exported.filename, /^eink-board-backup-\d{8}-\d{6}\.zip$/);
      assert.equal(exported.manifest.formatVersion, 1);
      assert.equal(exported.manifest.schemaVersion, CURRENT_SCHEMA_VERSION);
      assert.equal(exported.manifest.counts.cards, 3);
      assert.equal(exported.manifest.counts.readingNotes, 2);
      assert.equal(exported.manifest.counts.assets, 2);
      assert.equal(exported.manifest.counts.settings, 7);

      // 驗證 ZIP 內部結構與本機機密隔離
      const unzipped = unzipSync(exported.buffer);
      assert.ok(unzipped['manifest.json']);
      assert.ok(unzipped['cards.json']);
      assert.ok(unzipped['reading-notes.json']);
      assert.ok(unzipped['settings.json']);
      assert.ok(unzipped['assets.json']);
      assert.ok(unzipped[`assets/${seeded.assetA.id}.png`]);
      assert.ok(unzipped[`assets/${seeded.assetB.id}.png`]);

      const exportedSettings = JSON.parse(strFromU8(unzipped['settings.json'])) as Record<string, unknown>;
      assert.equal(exportedSettings.defaultDeviceId, 'kobo-sage');
      assert.equal(exportedSettings.ejectAfterDeploy, false);
      assert.equal(exportedSettings.maxDbBackups, 15);
      assert.equal('localSyncFolder' in exportedSettings, false);

      const exportedNotes = JSON.parse(strFromU8(unzipped['reading-notes.json'])) as Array<Record<string, unknown>>;
      for (const n of exportedNotes) {
        assert.equal('sourceDeviceKey' in n, false);
      }

      // 1. Dry-run 預覽不應改動空庫或建立備份
      const preview = await previewPortableArchiveImport(dstCtx, exported.buffer);
      assert.equal(preview.summary.assets.create, 2);
      assert.equal(preview.summary.readingNotes.create, 2);
      assert.equal(preview.summary.cards.create, 3);
      assert.equal(preview.summary.cards.conflict, 0);
      assert.equal(preview.summary.settings.willApply, true);
      assert.equal(dstCtx.cardsRepo.count(), 0);
      assert.equal(listDatabaseBackups(dstCtx.paths.dbBackupsDir).length, 0);

      // 2. 實際匯入空庫
      const imported = await importPortableArchive(dstCtx, exported.buffer);
      assert.equal(imported.ok, true);
      assert.ok(imported.backup, '匯入前必須強制建立一次 SQLite 備份');
      assert.equal(listDatabaseBackups(dstCtx.paths.dbBackupsDir).length, 1);
      assert.equal(imported.applied.assets.created, 2);
      assert.equal(imported.applied.readingNotes.created, 2);
      assert.equal(imported.applied.cards.created, 3);

      // 3. 驗證 100% 還原（卡片、圖片位元組、書摘、書摘關聯、釘選、輪播順序與設定）
      const dstDeck = dstCtx.cardsRepo.list({ inDeck: true });
      assert.deepEqual(
        dstDeck.map((c) => c.id),
        [seeded.card3.id, seeded.card1.id, seeded.card2.id],
      );
      assert.deepEqual(
        dstDeck.map((c) => c.deckOrder),
        [1, 2, 3],
      );

      const restoredCard1 = dstCtx.cardsRepo.getById(seeded.card1.id)!;
      assert.equal(restoredCard1.title, '小山園抹茶生乳捲');
      assert.equal(restoredCard1.pinned, true);
      assert.equal(restoredCard1.assetId, seeded.assetA.id);
      assert.equal(restoredCard1.notesMarkdown, '# 詳細備註\n記得使用冰盆。');
      assert.ok(restoredCard1.lastPrintedAt);

      const restoredCard2 = dstCtx.cardsRepo.getById(seeded.card2.id)!;
      assert.equal(restoredCard2.sourceNoteId, seeded.note1.id);

      const restoredNote1 = dstCtx.readingNotesRepo.getById(seeded.note1.id)!;
      assert.equal(restoredNote1.starred, true);
      assert.deepEqual(restoredNote1.tags, ['美學', '日本']);
      assert.equal(restoredNote1.linkedCardCount, 1);

      const restoredAssetPath = dstCtx.assetsRepo.getStoragePath(seeded.assetA.id);
      assert.ok(restoredAssetPath && existsSync(restoredAssetPath.path));
      assert.equal(
        Buffer.compare(readFileSync(restoredAssetPath.path), seeded.imgA),
        0,
        '還原後的圖片位元組必須完全一致',
      );

      const restoredSettings = dstCtx.settingsRepo.getAll();
      assert.equal(restoredSettings.defaultDeviceId, 'kobo-sage');
      assert.equal(restoredSettings.ejectAfterDeploy, false);
      assert.equal(restoredSettings.maxDbBackups, 15);
      assert.equal(restoredSettings.notesDefaultAlign, 'center');
      assert.equal(restoredSettings.notesDefaultFrame, 'notched');

      // 4. 重複合併匯入必須 100% 冪等（即使指定 cardConflict: 'duplicate'）
      const repeatKeepNewer = await importPortableArchive(dstCtx, exported.buffer, {
        mode: 'merge',
        cardConflict: 'keep-newer',
      });
      assert.equal(repeatKeepNewer.applied.assets.created, 0);
      assert.equal(repeatKeepNewer.applied.assets.skipped, 2);
      assert.equal(repeatKeepNewer.applied.readingNotes.created, 0);
      assert.equal(repeatKeepNewer.applied.readingNotes.skipped, 2);
      assert.equal(repeatKeepNewer.applied.cards.created, 0);
      assert.equal(repeatKeepNewer.applied.cards.updated, 0);
      assert.equal(repeatKeepNewer.applied.cards.skipped, 3);

      const repeatDup = await importPortableArchive(dstCtx, exported.buffer, {
        mode: 'merge',
        cardConflict: 'duplicate',
      });
      assert.equal(repeatDup.applied.cards.duplicated, 0);
      assert.equal(repeatDup.applied.cards.skipped, 3);
      assert.equal(dstCtx.cardsRepo.count(), 3);
      assert.equal(dstCtx.readingNotesRepo.count(), 2);
      assert.equal(dstCtx.assetsRepo.list().length, 2);
    } finally {
      srcCtx.close();
      dstCtx.close();
    }
  });

  it('handles card conflict strategies (keep-newer, skip, duplicate) and remaps sourceNoteId by Kobo source_id', async () => {
    const srcHome = makeTempDir('eink-conflict-src-');
    const dstHome = makeTempDir('eink-conflict-dst-');
    const srcCtx = await createAppContext({ homeDir: srcHome, seed: false, startWatcher: false });
    const dstCtx = await createAppContext({ homeDir: dstHome, seed: false, startWatcher: false });

    try {
      // 兩台機器各自同步同一則 Kobo BookmarkID（因此本機 note.id 不同，但 source_id 相同）
      srcCtx.readingNotesRepo.upsertFromKobo('dev-a', [
        {
          bookmarkId: 'shared-kobo-bm-99',
          type: 'highlight',
          bookTitle: '活版印刷手記',
          author: '林職人',
          chapterTitle: '鉛字',
          chapterProgress: 42,
          quoteText: '每一枚鉛字都有重量。',
          annotation: 'A 機筆記',
          highlightedAt: '2026-12-22T10:00:00.000Z',
        },
      ]);
      dstCtx.readingNotesRepo.upsertFromKobo('dev-b', [
        {
          bookmarkId: 'shared-kobo-bm-99',
          type: 'highlight',
          bookTitle: '活版印刷手記',
          author: '林職人',
          chapterTitle: '鉛字',
          chapterProgress: 42,
          quoteText: '每一枚鉛字都有重量。',
          annotation: 'A 機筆記',
          highlightedAt: '2026-12-22T10:00:00.000Z',
        },
      ]);
      const srcNote = srcCtx.readingNotesRepo.list()[0]!;
      const dstNote = dstCtx.readingNotesRepo.list()[0]!;
      assert.notEqual(srcNote.id, dstNote.id);

      const cardNewerIncoming = srcCtx.cardsRepo.create({
        kind: 'library',
        templateId: 'reading-excerpt',
        title: '封存檔較新標題',
        data: { quote: '封存檔較新內文' },
        sourceNoteId: srcNote.id,
      });
      const cardOlderIncoming = srcCtx.cardsRepo.create({
        kind: 'library',
        templateId: 'focus-card',
        title: '封存檔較舊標題',
        data: { headline: '舊版內容' },
      });

      // 手動控制 updated_at 時間序
      srcCtx.db
        .prepare('UPDATE cards SET updated_at = ? WHERE id = ?')
        .run('2026-12-24T12:00:00.000Z', cardNewerIncoming.id);
      srcCtx.db
        .prepare('UPDATE cards SET updated_at = ? WHERE id = ?')
        .run('2026-12-20T12:00:00.000Z', cardOlderIncoming.id);

      // 先匯入至 dst，然後在 dst 製造兩筆衝突
      const archive = exportPortableArchive(srcCtx).buffer;
      await importPortableArchive(dstCtx, archive);

      // 驗證 sourceNoteId 已被自動重映射至 dstNote.id，且書摘沒重複
      assert.equal(dstCtx.readingNotesRepo.count(), 1);
      assert.equal(dstCtx.cardsRepo.getById(cardNewerIncoming.id)?.sourceNoteId, dstNote.id);

      // 修改 dst 卡片內容與時間：cardNewerIncoming 本機較舊、cardOlderIncoming 本機較新
      dstCtx.db
        .prepare('UPDATE cards SET title = ?, updated_at = ? WHERE id = ?')
        .run('本機較舊標題', '2026-12-23T12:00:00.000Z', cardNewerIncoming.id);
      dstCtx.db
        .prepare('UPDATE cards SET title = ?, updated_at = ? WHERE id = ?')
        .run('本機較新標題', '2026-12-25T12:00:00.000Z', cardOlderIncoming.id);

      // 策略 1: skip（dry-run 驗證）
      const skipPreview = await previewPortableArchiveImport(dstCtx, archive, {
        mode: 'merge',
        cardConflict: 'skip',
      });
      assert.equal(skipPreview.summary.cards.conflict, 2);
      assert.equal(skipPreview.summary.cards.skip, 2);
      assert.equal(skipPreview.summary.cards.update, 0);

      // 策略 2: duplicate（另存為新副本）
      const dupRes = await importPortableArchive(dstCtx, archive, {
        mode: 'merge',
        cardConflict: 'duplicate',
      });
      assert.equal(dupRes.applied.cards.duplicated, 2);
      assert.equal(dstCtx.cardsRepo.count(), 4);
      const dupCards = dstCtx.cardsRepo.list().filter((c) => c.title.endsWith('（匯入副本）'));
      assert.equal(dupCards.length, 2);

      // 策略 3: keep-newer（封存檔較新者覆寫，本機較新者保留）
      const keepNewerRes = await importPortableArchive(dstCtx, archive, {
        mode: 'merge',
        cardConflict: 'keep-newer',
      });
      assert.equal(keepNewerRes.applied.cards.updated, 1);
      assert.equal(keepNewerRes.applied.cards.skipped, 1);
      assert.equal(dstCtx.cardsRepo.getById(cardNewerIncoming.id)?.title, '封存檔較新標題');
      assert.equal(dstCtx.cardsRepo.getById(cardOlderIncoming.id)?.title, '本機較新標題');
    } finally {
      srcCtx.close();
      dstCtx.close();
    }
  });

  it('replace mode replaces all portable data, cleans stale local assets, preserves deployments, and keeps pre-import DB backup', async () => {
    const srcHome = makeTempDir('eink-replace-src-');
    const dstHome = makeTempDir('eink-replace-dst-');
    const srcCtx = await createAppContext({ homeDir: srcHome, seed: false, startWatcher: false });
    const dstCtx = await createAppContext({ homeDir: dstHome, seed: false, startWatcher: false });

    try {
      const srcImg = await makeTestPng(10, 20, 30);
      const srcAsset = await srcCtx.assetsRepo.saveBuffer(srcImg, 'src-only.png');
      const srcCard = srcCtx.cardsRepo.create({
        kind: 'library',
        templateId: 'gallery-poster',
        title: '還原目標卡片',
        data: { title: 'Target' },
        assetId: srcAsset.id,
      });
      const archive = exportPortableArchive(srcCtx).buffer;

      // 在目標庫建立舊資料與一筆本機部署紀錄
      const staleImg = await makeTestPng(220, 40, 40);
      const staleAsset = await dstCtx.assetsRepo.saveBuffer(staleImg, 'stale.png');
      const staleAssetPath = dstCtx.assetsRepo.getStoragePath(staleAsset.id)!.path;
      const staleCard = dstCtx.cardsRepo.create({
        kind: 'library',
        templateId: 'focus-card',
        title: '即將被取代的舊卡',
        data: { headline: 'Old' },
        assetId: staleAsset.id,
      });
      dstCtx.deploymentsRepo.record({
        deviceKey: 'kobo-local-1',
        deviceName: 'Kobo Clara 2E',
        mode: 'single',
        cardIds: [staleCard.id],
        files: [{ name: '01.png', size: 1234, sha256: 'abc' }],
      });

      const res = await importPortableArchive(dstCtx, archive, { mode: 'replace' });
      assert.equal(res.mode, 'replace');
      assert.ok(res.backup);
      assert.equal(dstCtx.cardsRepo.count(), 1);
      assert.equal(dstCtx.cardsRepo.getById(srcCard.id)?.title, '還原目標卡片');
      assert.equal(dstCtx.cardsRepo.getById(staleCard.id), null);
      assert.equal(dstCtx.assetsRepo.list().length, 1);
      assert.equal(existsSync(staleAssetPath), false, 'replace 模式成功後應清理舊孤兒圖片檔');

      // 本機部署紀錄不受 replace 影響
      assert.equal(dstCtx.deploymentsRepo.getLatestForDevice('kobo-local-1')?.deviceName, 'Kobo Clara 2E');

      // 驗證匯入前自動備份的 SQLite 仍完整保留舊卡片
      const backupDb = openDatabase(res.backup.path);
      try {
        const oldRow = backupDb.prepare('SELECT title FROM cards WHERE id = ?').get(staleCard.id) as
          | { title: string }
          | undefined;
        assert.equal(oldRow?.title, '即將被取代的舊卡');
      } finally {
        backupDb.close();
      }
    } finally {
      srcCtx.close();
      dstCtx.close();
    }
  });

  it('rejects corrupt archives, path traversal, and future format versions, while allowing assets without assets.json', async () => {
    const home = makeTempDir('eink-validate-');
    const ctx = await createAppContext({ homeDir: home, seed: false, startWatcher: false });

    try {
      await assert.rejects(
        () => previewPortableArchiveImport(ctx, new Uint8Array(Buffer.from('not-a-zip'))),
        ArchiveValidationError,
      );

      const noManifestZip = zipSync({ 'cards.json': strToU8('[]') });
      await assert.rejects(
        () => previewPortableArchiveImport(ctx, noManifestZip),
        /manifest\.json/,
      );

      const futureVersionZip = zipSync({
        'manifest.json': strToU8(JSON.stringify({ formatVersion: 99, appVersion: '9.9.9', schemaVersion: 9 })),
        'cards.json': strToU8('[]'),
        'reading-notes.json': strToU8('[]'),
      });
      await assert.rejects(
        () => previewPortableArchiveImport(ctx, futureVersionZip),
        /高於目前應用程式支援的版本/,
      );

      const traversalZip = zipSync({
        '../escape.txt': strToU8('evil'),
        'manifest.json': strToU8(JSON.stringify({ formatVersion: 1 })),
      });
      await assert.rejects(
        () => previewPortableArchiveImport(ctx, traversalZip),
        /不安全的檔案路徑/,
      );

      // 沒有 assets.json 但有 assets/<id>.png 時仍應透過 sharp 自動解析並匯入
      const png = await makeTestPng(90, 120, 60);
      const minimalZip = zipSync({
        'manifest.json': strToU8(JSON.stringify({ formatVersion: 1, appVersion: '0.1.0', schemaVersion: 1 })),
        'cards.json': strToU8('[]'),
        'reading-notes.json': strToU8('[]'),
        'assets/custom-img.png': [new Uint8Array(png), { level: 0 }],
      });
      const res = await importPortableArchive(ctx, minimalZip);
      assert.equal(res.applied.assets.created, 1);
      assert.equal(ctx.assetsRepo.list().length, 1);
    } finally {
      ctx.close();
    }
  });

  it('serves /api/transfer export, preview, and import endpoints end-to-end', async () => {
    const srcHome = makeTempDir('eink-api-src-');
    const dstHome = makeTempDir('eink-api-dst-');
    const srcCtx = await createAppContext({ homeDir: srcHome, seed: false, startWatcher: false });
    const dstCtx = await createAppContext({ homeDir: dstHome, seed: false, startWatcher: false });

    try {
      await seedRichContext(srcCtx);
      const srcApp = createApp(srcCtx);
      const dstApp = createApp(dstCtx);

      // Export
      const exportRes = await srcApp.request('/api/transfer/export-archive');
      assert.equal(exportRes.status, 200);
      assert.equal(exportRes.headers.get('content-type'), 'application/zip');
      assert.match(
        exportRes.headers.get('content-disposition') ?? '',
        /attachment; filename="eink-board-backup-\d{8}-\d{6}\.zip"/,
      );
      const zipBuf = Buffer.from(await exportRes.arrayBuffer());
      assert.ok(zipBuf.length > 100);

      // Preview (Dry-run)
      const previewForm = new FormData();
      previewForm.append('file', new File([zipBuf], 'backup.zip', { type: 'application/zip' }));
      previewForm.append('mode', 'merge');
      previewForm.append('cardConflict', 'keep-newer');
      const previewRes = await dstApp.request('/api/transfer/import-archive/preview', {
        method: 'POST',
        body: previewForm,
      });
      assert.equal(previewRes.status, 200);
      const previewBody = (await previewRes.json()) as ArchivePreviewResult;
      assert.equal(previewBody.summary.cards.create, 3);
      assert.equal(previewBody.summary.readingNotes.create, 2);
      assert.equal(previewBody.summary.assets.create, 2);
      assert.equal(dstCtx.cardsRepo.count(), 0);

      // Import
      const importForm = new FormData();
      importForm.append('file', new File([zipBuf], 'backup.zip', { type: 'application/zip' }));
      importForm.append('mode', 'merge');
      importForm.append('includeSettings', 'true');
      const importRes = await dstApp.request('/api/transfer/import-archive', {
        method: 'POST',
        body: importForm,
      });
      assert.equal(importRes.status, 200);
      const importBody = (await importRes.json()) as ArchiveImportResult;
      assert.equal(importBody.ok, true);
      assert.equal(importBody.applied.cards.created, 3);
      assert.equal(dstCtx.cardsRepo.count(), 3);

      // Bad zip returns 400
      const badForm = new FormData();
      badForm.append('file', new File([Buffer.from('broken')], 'bad.zip', { type: 'application/zip' }));
      const badRes = await dstApp.request('/api/transfer/import-archive/preview', {
        method: 'POST',
        body: badForm,
      });
      assert.equal(badRes.status, 400);
    } finally {
      srcCtx.close();
      dstCtx.close();
    }
  });

  it('supports CLI export and import commands when dist/server is built', async () => {
    const distServerEntry = resolve(process.cwd(), 'dist', 'server', 'index.js');
    if (!existsSync(distServerEntry)) {
      return;
    }

    const srcHome = makeTempDir('eink-cli-src-');
    const dstHome = makeTempDir('eink-cli-dst-');
    const outZip = join(makeTempDir('eink-cli-out-'), 'cli-backup.zip');

    const srcCtx = await createAppContext({ homeDir: srcHome, seed: false, startWatcher: false });
    try {
      await seedRichContext(srcCtx);
    } finally {
      srcCtx.close();
    }

    const cliBin = resolve(process.cwd(), 'bin', 'eink-board.mjs');

    const exportOut = execFileSync(process.execPath, [cliBin, 'export', outZip], {
      env: { ...process.env, EINK_BOARD_HOME: srcHome },
      encoding: 'utf8',
    });
    assert.ok(exportOut.includes('已匯出完整封存檔'));
    assert.ok(existsSync(outZip));

    const dryRunOut = execFileSync(
      process.execPath,
      [cliBin, 'import', outZip, '--mode=merge', '--dry-run'],
      {
        env: { ...process.env, EINK_BOARD_HOME: dstHome },
        encoding: 'utf8',
      },
    );
    assert.ok(dryRunOut.includes('封存檔匯入預覽'));

    const importOut = execFileSync(
      process.execPath,
      [cliBin, 'import', outZip, '--mode=replace'],
      {
        env: { ...process.env, EINK_BOARD_HOME: dstHome },
        encoding: 'utf8',
      },
    );
    assert.ok(importOut.includes('封存檔匯入完成'));

    const verifyCtx = await createAppContext({ homeDir: dstHome, seed: false, startWatcher: false });
    try {
      assert.equal(verifyCtx.cardsRepo.count(), 3);
      assert.equal(verifyCtx.readingNotesRepo.count(), 2);
      assert.equal(verifyCtx.assetsRepo.list().length, 2);
      assert.equal(verifyCtx.settingsRepo.getAll().defaultDeviceId, 'kobo-sage');
    } finally {
      verifyCtx.close();
    }
  });
});
