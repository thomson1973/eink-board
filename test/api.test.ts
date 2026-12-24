import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { createApp } from '../server/app.js';
import { type AppContext, createAppContext } from '../server/context.js';

describe('Hono REST API Integration', () => {
  let tmpRoot: string;
  let ctx: AppContext;
  let app: ReturnType<typeof createApp>;

  before(async () => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'eink-board-api-test-'));
    const homeDir = join(tmpRoot, 'home');
    const volumesRoot = join(tmpRoot, 'Volumes');
    const koboDir = join(volumesRoot, 'KOBOeReader', '.kobo');
    mkdirSync(join(koboDir, 'Kobo'), { recursive: true });
    mkdirSync(join(koboDir, 'screensaver'), { recursive: true });
    writeFileSync(
      join(koboDir, 'version'),
      'N506API00001,4.1.15,4.38.23852,4.1.15,4.1.15,00000000-0000-0000-0000-000000000386',
    );
    writeFileSync(
      join(koboDir, 'Kobo', 'Kobo eReader.conf'),
      '[PowerOptions]\nShowBookCover=true\nFullscreenCoverInfoPanel=false\nFullscreenCoverStretch=true\n',
    );
    const koboDb = new DatabaseSync(join(koboDir, 'KoboReader.sqlite'));
    koboDb.exec(`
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
      INSERT INTO content VALUES ('b1', '6', '陰翳禮讚', '谷崎潤一郎', 1, 'true');
      INSERT INTO Bookmark VALUES ('bm-1', 'b1', 'b1', '美存在於陰翳之中。', '測試筆記', NULL, 0.42, '2026-12-23T06:25:00', NULL, 'false', 'note');
    `);
    koboDb.close();

    ctx = await createAppContext({ homeDir, volumesRoot, startWatcher: false });
    app = createApp(ctx);
  });

  after(() => {
    ctx.close();
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('GET /api/templates returns all 6 templates with categoryLabel and preview devices', async () => {
    const res = await app.request('/api/templates');
    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      templates: Array<{ id: string; categoryLabel: string }>;
      devices: unknown[];
    };
    assert.equal(json.templates.length, 6);
    assert.ok(json.templates.every((t) => typeof t.categoryLabel === 'string' && t.categoryLabel.length > 0));
    assert.ok(json.devices.length >= 4);
  });

  it('PATCH /api/cards/:id toggles pinned status and GET /api/cards?pinned=true filters it', async () => {
    const createRes = await app.request('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: 'focus-card',
        title: '釘選 API 測試卡',
      }),
    });
    assert.equal(createRes.status, 201);
    const { card } = (await createRes.json()) as { card: { id: string; pinned: boolean } };
    assert.equal(card.pinned, false);

    const pinRes = await app.request(`/api/cards/${card.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: true }),
    });
    assert.equal(pinRes.status, 200);
    const { card: pinnedCard } = (await pinRes.json()) as { card: { id: string; pinned: boolean } };
    assert.equal(pinnedCard.pinned, true);

    const listPinnedRes = await app.request('/api/cards?pinned=true');
    assert.equal(listPinnedRes.status, 200);
    const { cards: pinnedCards } = (await listPinnedRes.json()) as { cards: Array<{ id: string }> };
    assert.ok(pinnedCards.some((c) => c.id === card.id));
  });

  it('POST /api/render/preview returns 1ch PNG with X-Eink metadata headers', async () => {
    const res = await app.request('/api/render/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: 'focus-card',
        deviceId: 'kobo-clara-2e',
        data: { day: '23', title: 'Test' },
      }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'image/png');
    assert.equal(res.headers.get('X-Eink-Pages'), '1');
    assert.equal(res.headers.get('X-Eink-Overflow'), 'false');

    const buf = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(buf).metadata();
    assert.equal(meta.width, 1072);
    assert.equal(meta.height, 1448);
    assert.equal(meta.channels, 1);
  });

  it('POST /api/device/deploy renders and deploys single card and deck cleanly', async () => {
    const cardsRes = await app.request('/api/cards');
    const { cards } = (await cardsRes.json()) as { cards: Array<{ id: string; inDeck: boolean }> };
    const firstCard = cards[0];

    const singleRes = await app.request('/api/device/deploy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'single', cardId: firstCard.id, ejectAfter: false }),
    });
    assert.equal(singleRes.status, 200);
    const singleJson = (await singleRes.json()) as { ok: boolean; sync: { files: unknown[]; remainingJunk: number } };
    assert.equal(singleJson.ok, true);
    assert.equal(singleJson.sync.files.length, 1);
    assert.equal(singleJson.sync.remainingJunk, 0);

    const deckRes = await app.request('/api/device/deploy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'deck', ejectAfter: false }),
    });
    assert.equal(deckRes.status, 200);
    const deckJson = (await deckRes.json()) as { ok: boolean; sync: { files: unknown[]; remainingJunk: number } };
    assert.equal(deckJson.ok, true);
    assert.equal(deckJson.sync.files.length, 2);
    assert.equal(deckJson.sync.remainingJunk, 0);
  });

  it('POST /api/device/deploy blocks overflowing card with HTTP 422', async () => {
    const res = await app.request('/api/device/deploy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'single',
        templateId: 'recipe-kitchen',
        data: {
          title: '溢位測試',
          steps: Array.from({ length: 12 }, (_, i) => ({
            title: `步驟 ${i + 1}`,
            time: '10m',
            body: '這是一段很長的測試文字用來確保超過單頁高度，驗證部署 API 會主動攔截。',
          })),
        },
        ejectAfter: false,
      }),
    });
    assert.equal(res.status, 422);
    const json = (await res.json()) as { overflow: boolean };
    assert.equal(json.overflow, true);
  });

  it('syncs Kobo reading notes idempotently, exports Markdown, and converts notes into excerpt cards', async () => {
    const sync1 = await app.request('/api/notes/sync-kobo', { method: 'POST' });
    assert.equal(sync1.status, 200);
    const s1 = (await sync1.json()) as {
      sync: { created: number; updated: number; unchanged: number };
      notes: Array<{ id: string; quoteText: string; annotation: string }>;
    };
    assert.equal(s1.sync.created, 1);
    assert.equal(s1.notes.length, 1);

    // 再次同步應冪等不重複建立
    const sync2 = await app.request('/api/notes/sync-kobo', { method: 'POST' });
    const s2 = (await sync2.json()) as { sync: { created: number; unchanged: number } };
    assert.equal(s2.sync.created, 0);
    assert.equal(s2.sync.unchanged, 1);

    // 匯出 Markdown
    const mdRes = await app.request('/api/notes/export/markdown');
    assert.equal(mdRes.status, 200);
    const mdText = await mdRes.text();
    assert.ok(mdText.includes('# 《陰翳禮讚》'));
    assert.ok(mdText.includes('> 美存在於陰翳之中。'));
    assert.ok(mdText.includes('測試筆記'));

    // 轉製成活版書摘卡並加入輪播組
    const convRes = await app.request('/api/notes/to-cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noteIds: [s1.notes[0].id],
        inDeck: true,
        align: 'center',
        frameStyle: 'notched',
      }),
    });
    assert.equal(convRes.status, 201);
    const conv = (await convRes.json()) as {
      cards: Array<{ id: string; templateId: string; inDeck: boolean; sourceNoteId: string }>;
    };
    assert.equal(conv.cards.length, 1);
    assert.equal(conv.cards[0].templateId, 'reading-excerpt');
    assert.equal(conv.cards[0].inDeck, true);
    assert.equal(conv.cards[0].sourceNoteId, s1.notes[0].id);
  });

  it('uploads and deletes an image asset while clearing referencing card assetId', async () => {
    const pngBuf = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 180, g: 180, b: 180 } },
    })
      .png()
      .toBuffer();

    const form = new FormData();
    form.append('file', new File([new Uint8Array(pngBuf)], 'api-delete-test.png', { type: 'image/png' }));

    const uploadRes = await app.request('/api/assets', { method: 'POST', body: form });
    assert.equal(uploadRes.status, 201);
    const { asset } = (await uploadRes.json()) as { asset: { id: string } };

    const cardRes = await app.request('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'library',
        templateId: 'gallery-poster',
        title: '圖片刪除整合測試卡',
        assetId: asset.id,
      }),
    });
    assert.equal(cardRes.status, 201);
    const { card } = (await cardRes.json()) as { card: { id: string; assetId: string | null } };
    assert.equal(card.assetId, asset.id);

    const delRes = await app.request(`/api/assets/${asset.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as { ok: boolean; id: string; clearedCardIds: string[] };
    assert.equal(delJson.ok, true);
    assert.equal(delJson.id, asset.id);
    assert.deepEqual(delJson.clearedCardIds, [card.id]);

    const getAssetAfter = await app.request(`/api/assets/${asset.id}`);
    assert.equal(getAssetAfter.status, 404);

    const getCardAfter = await app.request(`/api/cards/${card.id}`);
    assert.equal(getCardAfter.status, 200);
    const { card: updatedCard } = (await getCardAfter.json()) as { card: { assetId: string | null } };
    assert.equal(updatedCard.assetId, null);

    const delAgain = await app.request(`/api/assets/${asset.id}`, { method: 'DELETE' });
    assert.equal(delAgain.status, 404);
  });
});
