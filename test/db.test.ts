import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { reorderArray } from '../shared/reorder.js';
import { resolveAppPaths } from '../server/config/paths.js';
import { AssetsRepo } from '../server/db/assets.repo.js';
import { CardsRepo } from '../server/db/cards.repo.js';
import { openDatabase } from '../server/db/database.js';
import { DeploymentsRepo } from '../server/db/deployments.repo.js';
import { seedInitialDataIfEmpty } from '../server/db/seed.js';

describe('SQLite Data Layer', () => {
  let tmpHome: string;
  let db: ReturnType<typeof openDatabase>;
  let cardsRepo: CardsRepo;
  let assetsRepo: AssetsRepo;
  let deploymentsRepo: DeploymentsRepo;

  before(async () => {
    tmpHome = mkdtempSync(join(tmpdir(), 'eink-board-db-test-'));
    const paths = resolveAppPaths(tmpHome);
    db = openDatabase(paths.dbPath);
    cardsRepo = new CardsRepo(db);
    assetsRepo = new AssetsRepo(db, paths.assetsDir);
    deploymentsRepo = new DeploymentsRepo(db);
    await seedInitialDataIfEmpty(cardsRepo, assetsRepo);
  });

  after(() => {
    db.close();
    rmSync(tmpHome, { recursive: true, force: true });
  });

  it('seeds 5 curated cards and 2 bundled assets on first run', () => {
    const all = cardsRepo.list();
    assert.equal(all.length, 5);
    assert.equal(cardsRepo.list({ kind: 'library' }).length, 3);
    assert.equal(cardsRepo.list({ kind: 'memo' }).length, 2);
    assert.equal(cardsRepo.list({ pinned: true }).length, 2);
    assert.equal(cardsRepo.list({ inDeck: true }).length, 2);
    assert.equal(assetsRepo.list().length, 2);
  });

  it('supports pinning and unpinning cards', () => {
    const card = cardsRepo.create({
      kind: 'library',
      templateId: 'recipe-kitchen',
      title: '可釘選測試食譜',
      data: { title: '可釘選測試食譜' },
    });
    assert.equal(card.pinned, false);

    const pinned = cardsRepo.update(card.id, { pinned: true });
    assert.ok(pinned);
    assert.equal(pinned.pinned, true);

    const unpinned = cardsRepo.update(card.id, { pinned: false });
    assert.ok(unpinned);
    assert.equal(unpinned.pinned, false);
  });

  it('supports Memo -> Library promotion and full notes preservation', () => {
    const memo = cardsRepo.create({
      kind: 'memo',
      templateId: 'market-receipt',
      title: '週三補貨清單',
      data: { storeName: 'LOCAL GROCER' },
      notesMarkdown: '記得買鮮奶與濾紙',
    });
    assert.equal(memo.kind, 'memo');
    assert.equal(memo.notesMarkdown, '記得買鮮奶與濾紙');

    const promoted = cardsRepo.promoteToLibrary(memo.id);
    assert.ok(promoted);
    assert.equal(promoted.kind, 'library');
    assert.equal(promoted.notesMarkdown, '記得買鮮奶與濾紙');
  });

  it('supports Deck toggle and deterministic reordering', () => {
    const deckBefore = cardsRepo.list({ inDeck: true });
    assert.equal(deckBefore.length, 2);

    const reversedIds = [...deckBefore].reverse().map((c) => c.id);
    const deckAfter = cardsRepo.reorderDeck(reversedIds);
    assert.deepEqual(
      deckAfter.map((c) => c.id),
      reversedIds,
    );
  });

  it('deduplicates identical uploaded images by SHA-256', async () => {
    const pngBuf = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 220, g: 220, b: 220 } },
    })
      .png()
      .toBuffer();

    const first = await assetsRepo.saveBuffer(pngBuf, 'a.png');
    const second = await assetsRepo.saveBuffer(pngBuf, 'b.png');
    assert.equal(first.id, second.id);
    assert.equal(first.width, 64);
    assert.equal(first.height, 64);
  });

  it('deletes uploaded asset file and clears referencing cards', async () => {
    const pngBuf = await sharp({
      create: { width: 48, height: 48, channels: 3, background: { r: 100, g: 120, b: 140 } },
    })
      .png()
      .toBuffer();

    const asset = await assetsRepo.saveBuffer(pngBuf, 'deletable.png');
    const storage = assetsRepo.getStoragePath(asset.id);
    assert.ok(storage);
    assert.equal(existsSync(storage.path), true);

    const card = cardsRepo.create({
      kind: 'library',
      templateId: 'gallery-poster',
      title: '引用測試海報',
      data: { title: '引用測試海報' },
      assetId: asset.id,
    });

    const refs = assetsRepo.getReferencingCards(asset.id);
    assert.deepEqual(refs.map((r) => r.id), [card.id]);

    const res = assetsRepo.delete(asset.id);
    assert.equal(res.deleted, true);
    assert.deepEqual(res.clearedCardIds, [card.id]);
    assert.equal(assetsRepo.getById(asset.id), null);
    assert.equal(existsSync(storage.path), false);
    assert.equal(cardsRepo.getById(card.id)?.assetId, null);

    // 再次刪除應回傳 deleted: false
    assert.deepEqual(assetsRepo.delete(asset.id), { deleted: false, clearedCardIds: [] });
  });

  it('reorders list items accurately for before/after drop positions', () => {
    const items = ['A', 'B', 'C', 'D'];
    assert.deepEqual(reorderArray(items, 0, 2, 'before'), ['B', 'A', 'C', 'D']);
    assert.deepEqual(reorderArray(items, 0, 2, 'after'), ['B', 'C', 'A', 'D']);
    assert.deepEqual(reorderArray(items, 3, 1, 'before'), ['A', 'D', 'B', 'C']);
    assert.deepEqual(reorderArray(items, 3, 1, 'after'), ['A', 'B', 'D', 'C']);
    // Dropping on adjacent no-op slots keeps original order
    assert.deepEqual(reorderArray(items, 1, 0, 'after'), ['A', 'B', 'C', 'D']);
    assert.deepEqual(reorderArray(items, 1, 2, 'before'), ['A', 'B', 'C', 'D']);
  });

  it('records and queries latest device deployment', () => {
    const rec = deploymentsRepo.record({
      deviceKey: 'kobo-clara-2e-test0001',
      deviceName: 'Kobo Clara 2E',
      mode: 'single',
      cardIds: ['card-1'],
      files: [{ name: 'eink-board-test.png', size: 12345, sha256: 'abc' }],
    });
    const latest = deploymentsRepo.getLatestForDevice('kobo-clara-2e-test0001');
    assert.ok(latest);
    assert.equal(latest.id, rec.id);
    assert.equal(latest.mode, 'single');
  });
});
