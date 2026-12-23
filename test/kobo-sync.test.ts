import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import {
  buildWindowsEjectScript,
  extractWindowsDriveLetter,
  KoboSyncService,
  parseKoboVersion,
  readKoboBookmarks,
  readKoboReadingStatus,
  readPowerOptions,
} from '../server/device/kobo-sync.js';

describe('Kobo USB Sync Service (Simulated Volume)', () => {
  let tmpRoot: string;
  let volumesRoot: string;
  let backupRoot: string;
  let screensaverDir: string;
  let sync: KoboSyncService;

  before(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'eink-board-kobo-test-'));
    volumesRoot = join(tmpRoot, 'Volumes');
    backupRoot = join(tmpRoot, 'backups');

    const koboMount = join(volumesRoot, 'KOBOeReader');
    const koboDir = join(koboMount, '.kobo');
    const confDir = join(koboDir, 'Kobo');
    screensaverDir = join(koboDir, 'screensaver');
    mkdirSync(confDir, { recursive: true });
    mkdirSync(screensaverDir, { recursive: true });

    writeFileSync(
      join(koboDir, 'version'),
      'N506TEST99999,4.1.15,4.38.23852,4.1.15,4.1.15,00000000-0000-0000-0000-000000000386',
      'utf8',
    );
    writeFileSync(
      join(confDir, 'Kobo eReader.conf'),
      '[PowerOptions]\nShowBookCover=true\nFullscreenCoverInfoPanel=false\nFullscreenCoverStretch=true\n',
      'utf8',
    );

    // 原始待機圖 + 模擬 macOS Finder 遺留的 AppleDouble 垃圾檔
    writeFileSync(join(screensaverDir, 'orig-1.png'), Buffer.from('ORIG-IMAGE-1'));
    writeFileSync(join(screensaverDir, 'orig-2.png'), Buffer.from('ORIG-IMAGE-2'));
    writeFileSync(join(screensaverDir, '._orig-1.png'), Buffer.from('APPLEDOUBLE'));
    writeFileSync(join(screensaverDir, '._orphan.png'), Buffer.from('ORPHAN'));
    writeFileSync(join(screensaverDir, '.DS_Store'), Buffer.from('DSSTORE'));

    sync = new KoboSyncService({ volumesRoot, backupRoot });
  });

  after(() => {
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('parses Kobo Clara 2E model metadata and masks serial number', () => {
    const parsed = parseKoboVersion(
      'N506TEST99999,4.1.15,4.38.23852,4.1.15,4.1.15,00000000-0000-0000-0000-000000000386',
    );
    assert.equal(parsed.model.id, 'kobo-clara-2e');
    assert.equal(parsed.model.width, 1072);
    assert.equal(parsed.model.height, 1448);
    assert.equal(parsed.firmware, '4.38.23852');
    assert.equal(parsed.serialMasked, 'N506***999');
  });

  it('detects device, PowerOptions health, valid images, and macOS junk files', () => {
    const devices = sync.detectDevices();
    assert.equal(devices.length, 1);
    const dev = devices[0];
    assert.equal(dev.model.name, 'Kobo Clara 2E');
    assert.equal(dev.powerOptions.warnings.length, 0);
    assert.equal(dev.screensaver.images.length, 2);
    assert.equal(dev.screensaver.junkCount, 3);
    assert.equal(dev.hasOriginalBackup, false);
  });

  it('performs idempotent backup, clean single & deck deploy, zero junk verification, and full restore', () => {
    const dev = sync.detectDevices()[0];

    // 1. 首次備份 + 冪等驗證
    const b1 = sync.backupOriginal(dev);
    assert.equal(b1.alreadyBackedUp, false);
    assert.equal(b1.manifest.files.length, 2);
    assert.equal(b1.manifest.skippedJunkFiles.length, 3);

    const b2 = sync.backupOriginal(dev);
    assert.equal(b2.alreadyBackedUp, true);

    // 2. 單卡部署（清空舊圖與所有垃圾檔）
    const d1 = sync.deployBuffers(dev, [
      { filename: 'eink-board-recipe.png', buffer: Buffer.from('NEW-RECIPE-CARD') },
    ]);
    assert.equal(d1.remainingJunk, 0);
    assert.equal(d1.files.length, 1);
    assert.deepEqual(readdirSync(screensaverDir), ['eink-board-recipe.png']);

    // 3. 多卡輪播組部署
    const d2 = sync.deployBuffers(dev, [
      { filename: '01-gallery.png', buffer: Buffer.from('POSTER-1') },
      { filename: '02-botanical.png', buffer: Buffer.from('POSTER-2') },
    ]);
    assert.equal(d2.files.length, 2);
    assert.equal(d2.remainingJunk, 0);
    assert.deepEqual(readdirSync(screensaverDir).sort(), ['01-gallery.png', '02-botanical.png']);

    // 4. 一鍵還原並驗證內容完全一致且無垃圾檔
    const r = sync.restoreOriginal(dev);
    assert.equal(r.restored.length, 2);
    assert.equal(r.remainingJunk, 0);
    assert.deepEqual(readdirSync(screensaverDir).sort(), ['orig-1.png', 'orig-2.png']);
    assert.equal(readFileSync(join(screensaverDir, 'orig-1.png'), 'utf8'), 'ORIG-IMAGE-1');
    assert.equal(existsSync(join(screensaverDir, '._orphan.png')), false);
  });

  it('warns when ShowBookCover or full-screen cover option is missing or disabled', () => {
    const mockKoboDir = join(tmpRoot, 'mock-power-options');
    const mockConfDir = join(mockKoboDir, 'Kobo');
    mkdirSync(mockConfDir, { recursive: true });
    const confPath = join(mockConfDir, 'Kobo eReader.conf');

    writeFileSync(confPath, '[PowerOptions]\nShowBookCover=false\n', 'utf8');
    const missingBoth = readPowerOptions(mockKoboDir);
    assert.equal(missingBoth.warnings.length, 2);
    assert.ok(missingBoth.warnings.some((w) => w.includes('顯示目前正在閱讀')));
    assert.ok(missingBoth.warnings.some((w) => w.includes('顯示全螢幕書封')));

    writeFileSync(
      confPath,
      '[PowerOptions]\nShowBookCover=true\nFullScreenBookCover=true\nFullscreenCoverInfoPanel=true\n',
      'utf8',
    );
    const infoPanelOnly = readPowerOptions(mockKoboDir);
    assert.equal(infoPanelOnly.warnings.length, 1);
    assert.ok(infoPanelOnly.warnings[0].includes('顯示資訊面板'));
  });

  it('retries eject when volume is transiently busy and reports holding process on persistent failure', async () => {
    const dev = sync.detectDevices()[0];

    // 1. 模擬前兩次因 Spotlight / Finder 忙碌失敗，第三次成功
    let calls = 0;
    let mounted = true;
    const res = await sync.eject(dev, {
      settleMs: 0,
      maxAttempts: 3,
      retryDelaysMs: [5, 5],
      checkMounted: () => mounted,
      execCommand: async (cmd) => {
        if (cmd === 'diskutil') {
          calls += 1;
          if (calls < 3) {
            throw Object.assign(new Error('Command failed'), {
              stderr: 'Unmount of disk13 failed: at least one volume could not be unmounted',
            });
          }
          mounted = false;
          return { stdout: 'Disk /Volumes/KOBOeReader ejected', stderr: '' };
        }
        return { stdout: '', stderr: '' };
      },
    });
    assert.equal(res.unmounted, true);
    assert.equal(res.attempts, 3);

    // 2. 持續佔用時應回報佔用程序名稱
    await assert.rejects(
      () =>
        sync.eject(dev, {
          settleMs: 0,
          maxAttempts: 2,
          retryDelaysMs: [5],
          checkMounted: () => true,
          execCommand: async (cmd) => {
            if (cmd === 'diskutil') {
              throw Object.assign(new Error('Command failed'), {
                stderr: 'Unmount of disk13 failed: at least one volume could not be unmounted',
              });
            }
            if (cmd === 'lsof') {
              return { stdout: 'p123\ncFinder\np456\nczsh\n', stderr: '' };
            }
            return { stdout: '', stderr: '' };
          },
        }),
      /磁碟正被 Finder、zsh 佔用/,
    );
  });

  it('detects downloaded currently-reading books from KoboReader.sqlite read-only', () => {
    const mockKoboDir = join(tmpRoot, 'mock-kobo-sqlite');
    mkdirSync(mockKoboDir, { recursive: true });
    const dbPath = join(mockKoboDir, 'KoboReader.sqlite');

    // 建立僅含未下載閱讀中書籍與未讀預覽書的資料庫（模擬清空所有下載書籍的 Kobo）
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE content (
        ContentID TEXT PRIMARY KEY,
        ContentType TEXT,
        ReadStatus INTEGER,
        IsDownloaded TEXT
      );
      INSERT INTO content VALUES ('cloud-1', '6', 1, 'false');
      INSERT INTO content VALUES ('preview-1', '6', 0, 'true');
      INSERT INTO content VALUES ('finished-1', '6', 2, 'true');
    `);
    db.close();

    const emptyStatus = readKoboReadingStatus(mockKoboDir);
    assert.equal(emptyStatus.checked, true);
    assert.equal(emptyStatus.activeBookCount, 0);

    // 新增一本已下載且閱讀中的書籍
    const db2 = new DatabaseSync(dbPath);
    db2.exec(`INSERT INTO content VALUES ('local-reading', '6', 1, 'true');`);
    db2.close();

    const activeStatus = readKoboReadingStatus(mockKoboDir);
    assert.equal(activeStatus.checked, true);
    assert.equal(activeStatus.activeBookCount, 1);
  });

  it('reads Kobo notes, highlights, and dogear context from Bookmark table while skipping hidden rows', () => {
    const mockKoboDir = join(tmpRoot, 'mock-kobo-bookmarks');
    mkdirSync(mockKoboDir, { recursive: true });
    const dbPath = join(mockKoboDir, 'KoboReader.sqlite');

    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE content (
        ContentID TEXT PRIMARY KEY,
        ContentType TEXT,
        Title TEXT,
        Attribution TEXT,
        ReadStatus INTEGER,
        IsDownloaded TEXT
      );
      CREATE TABLE Bookmark (
        BookmarkID TEXT PRIMARY KEY,
        VolumeID TEXT,
        ContentID TEXT,
        Text TEXT,
        Annotation TEXT,
        ContextString TEXT,
        ChapterProgress REAL,
        DateCreated TEXT,
        DateModified TEXT,
        Hidden TEXT,
        Type TEXT
      );
      INSERT INTO content VALUES ('book-1', '6', '陰翳禮讚', '谷崎潤一郎', 1, 'true');
      INSERT INTO content VALUES ('ch-1', '9', 'xhtml/p-001.xhtml', NULL, 0, 'true');
      INSERT INTO Bookmark VALUES ('bm-note', 'book-1', 'ch-1', '美存在於陰翳之中。', '很有畫面感', NULL, 0.42, '2026-12-23T06:25:00', NULL, 'false', 'note');
      INSERT INTO Bookmark VALUES ('bm-hl', 'book-1', 'ch-1', '紙面在自然光下柔和。', NULL, NULL, 0.55, '2026-12-23T06:20:00', NULL, 'false', 'highlight');
      INSERT INTO Bookmark VALUES ('bm-dogear', 'book-1', 'ch-1', NULL, NULL, '這是折角頁首的摘錄文字。', 0.12, '2026-12-23T06:10:00', NULL, 'false', 'dogear');
      INSERT INTO Bookmark VALUES ('bm-hidden', 'book-1', 'ch-1', '已刪除的劃線', NULL, NULL, 0.80, '2026-12-23T06:00:00', NULL, 'true', 'highlight');
    `);
    db.close();

    const bookmarks = readKoboBookmarks(mockKoboDir);
    assert.equal(bookmarks.length, 3);
    const byId = new Map(bookmarks.map((b) => [b.bookmarkId, b]));
    assert.equal(byId.get('bm-note')?.type, 'note');
    assert.equal(byId.get('bm-note')?.annotation, '很有畫面感');
    assert.equal(byId.get('bm-note')?.bookTitle, '陰翳禮讚');
    assert.equal(byId.get('bm-note')?.author, '谷崎潤一郎');
    assert.equal(byId.get('bm-note')?.chapterTitle, '');
    assert.equal(byId.get('bm-note')?.chapterProgress, 42);
    assert.equal(byId.get('bm-dogear')?.type, 'dogear');
    assert.equal(byId.get('bm-dogear')?.quoteText, '這是折角頁首的摘錄文字。…');
    assert.equal(byId.has('bm-hidden'), false);
  });

  it('extracts Windows drive letters safely and builds PowerShell Shell.Application eject script', () => {
    assert.equal(extractWindowsDriveLetter('E:\\'), 'E:');
    assert.equal(extractWindowsDriveLetter('f:'), 'F:');
    assert.equal(extractWindowsDriveLetter('g:/subdir'), 'G:');
    assert.equal(extractWindowsDriveLetter('/Volumes/KOBOeReader'), null);

    const script = buildWindowsEjectScript('E:');
    assert.ok(script.includes("$drive = 'E:'"));
    assert.ok(script.includes('Shell.Application'));
    assert.ok(script.includes("InvokeVerb('Eject')"));
    assert.throws(() => buildWindowsEjectScript('E:\\; calc'), /無效的 Windows 磁碟機代號/);
  });

  it('supports Windows drive mount candidates and PowerShell eject with retry and Windows error hints', async () => {
    const winSync = new KoboSyncService({
      backupRoot,
      platform: 'win32',
      listMountCandidates: () => [
        { volumeName: 'E:', mountPoint: join(volumesRoot, 'KOBOeReader') },
      ],
    });

    const detected = winSync.detectDevices();
    assert.equal(detected.length, 1);
    assert.equal(detected[0].volumeName, 'E:');

    const fakeWinDevice = { ...detected[0], volumeName: 'E:', mountPoint: 'E:\\' };
    let attempts = 0;
    let mounted = true;
    const seenCmds: Array<{ file: string; args: string[] }> = [];

    const ejectRes = await winSync.eject(fakeWinDevice, {
      settleMs: 0,
      maxAttempts: 3,
      retryDelaysMs: [5, 5],
      checkMounted: () => mounted,
      execCommand: async (file, args) => {
        seenCmds.push({ file, args });
        attempts += 1;
        if (attempts < 2) {
          throw Object.assign(new Error('Command failed'), {
            stderr: 'Drive E: is still mounted',
          });
        }
        mounted = false;
        return { stdout: 'Ejected E:\r\n', stderr: '' };
      },
    });

    assert.equal(ejectRes.unmounted, true);
    assert.equal(ejectRes.attempts, 2);
    assert.equal(seenCmds[0].file, 'powershell.exe');
    assert.ok(seenCmds[0].args.includes('-STA'));
    assert.ok(seenCmds[0].args.some((a) => a.includes("InvokeVerb('Eject')")));

    await assert.rejects(
      () =>
        winSync.eject(fakeWinDevice, {
          settleMs: 0,
          maxAttempts: 2,
          retryDelaysMs: [5],
          checkMounted: () => true,
          execCommand: async () => {
            throw Object.assign(new Error('Command failed'), {
              stderr: 'Drive E: is still mounted',
            });
          },
        }),
      /安全地移除硬體並退出媒體/,
    );
  });
});
