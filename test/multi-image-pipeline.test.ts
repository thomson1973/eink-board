import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { createApp } from '../server/app.js';
import { createAppContext, type AppContext } from '../server/context.js';
import { KOBO_MODELS_BY_CODE, PREVIEW_DEVICES } from '../server/device/kobo-models.js';
import { RenderEngine } from '../server/render/engine.js';
import { FontManager } from '../server/render/fonts.js';
import { TEMPLATE_PLUGINS } from '../server/templates/registry.js';
import { exportPortableArchive, importPortableArchive } from '../server/transfer/portable-archive.js';
import { extractCardAssetIds, remapCardDataAssetIds } from '../shared/card-assets.js';
import { createDefaultFreeformPage } from '../shared/freeform.js';
import type { CardRecord, FreeformCardData, FreeformImageBlock } from '../shared/types.js';
import { AssetPickerPanel } from '../web/src/components/editors/AssetPickerPanel.js';

(globalThis as Record<string, unknown>).React = React;

async function makeSolidPng(
  width: number,
  height: number,
  rgb: { r: number; g: number; b: number },
): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: rgb },
  })
    .png()
    .toBuffer();
}

async function makeGradientPng(width: number, height: number, darkTop: boolean): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const ratio = y / Math.max(1, height - 1);
    const val = darkTop ? Math.round(ratio * 240) : Math.round((1 - ratio) * 240);
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      raw[idx] = val;
      raw[idx + 1] = val;
      raw[idx + 2] = val;
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

async function meanRegionLuminance(
  pngBuffer: Buffer,
  region: { left: number; top: number; width: number; height: number },
): Promise<number> {
  const { data } = await sharp(pngBuffer)
    .extract(region)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i];
  return sum / Math.max(1, data.length);
}

function makeImageBlock(overrides: Partial<FreeformImageBlock> & { id: string }): FreeformImageBlock {
  return {
    type: 'image',
    assetId: null,
    widthPct: 80,
    aspect: '16:9',
    align: 'center',
    imageStyle: 'atkinson',
    cropPosition: 'centre',
    contrast: 1.06,
    whiteClipEnabled: false,
    whiteClip: 248,
    dotScale: 1,
    normalize: false,
    caption: '',
    ...overrides,
  };
}

describe('M4-1 Multi-Image Render Pipeline, Dither LRU Cache & card_assets Tracking', () => {
  let tmpHome: string;
  let ctx: AppContext;
  let app: ReturnType<typeof createApp>;
  const clara2e = KOBO_MODELS_BY_CODE['386'];

  before(async () => {
    tmpHome = mkdtempSync(join(tmpdir(), 'eink-board-m41-test-'));
    ctx = await createAppContext({
      homeDir: tmpHome,
      seed: false,
      startWatcher: false,
    });
    app = createApp(ctx);
  });

  after(() => {
    ctx.close();
    rmSync(tmpHome, { recursive: true, force: true });
  });

  it('extracts and remaps assetIds cleanly across top-level assetId and freeform image blocks', () => {
    const ids = extractCardAssetIds({
      assetId: 'asset-top',
      data: {
        blocks: [
          { id: 't1', type: 'text', content: 'hello' },
          { id: 'i1', type: 'image', assetId: 'asset-a' },
          { id: 'i2', type: 'image', assetId: 'asset-top' }, // duplicate
          { id: 'i3', type: 'image', assetId: '  asset-b  ' },
          { id: 'i4', type: 'image', assetId: '' },
          { id: 'i5', type: 'image', assetId: null },
        ],
      },
    });
    assert.deepEqual(ids, ['asset-top', 'asset-a', 'asset-b']);

    const origData = {
      blocks: [
        { id: 'i1', type: 'image', assetId: 'old-a' },
        { id: 'i2', type: 'image', assetId: 'keep-b' },
      ],
    };
    const remapped = remapCardDataAssetIds(origData, new Map([['old-a', 'new-a']]));
    assert.notEqual(remapped, origData);
    assert.deepEqual(extractCardAssetIds({ data: remapped }), ['new-a', 'keep-b']);
    assert.deepEqual(extractCardAssetIds({ data: origData }), ['old-a', 'keep-b']);
  });

  it('synchronizes card_assets on create/update/delete and covers both cards.asset_id and card_assets in AssetsRepo', async () => {
    const assetDark = await ctx.assetsRepo.saveBuffer(
      await makeSolidPng(160, 120, { r: 25, g: 25, b: 25 }),
      'dark.png',
    );
    const assetMid = await ctx.assetsRepo.saveBuffer(
      await makeSolidPng(160, 120, { r: 130, g: 130, b: 130 }),
      'mid.png',
    );
    const assetLight = await ctx.assetsRepo.saveBuffer(
      await makeSolidPng(160, 120, { r: 210, g: 210, b: 210 }),
      'light.png',
    );

    // 1. 建立單圖海報卡與多圖自由版型卡（同時共用 assetDark）
    const posterCard = ctx.cardsRepo.create({
      kind: 'library',
      templateId: 'gallery-poster',
      title: '單圖海報',
      data: { title: '單圖海報' },
      assetId: assetDark.id,
    });

    const freeformData: FreeformCardData = {
      schemaVersion: 1,
      page: createDefaultFreeformPage(),
      blocks: [
        makeImageBlock({ id: 'img-1', assetId: assetDark.id }),
        makeImageBlock({ id: 'img-2', assetId: assetMid.id }),
        makeImageBlock({ id: 'img-dup', assetId: assetDark.id }), // 重複引用應自動去重
      ],
    };
    const multiCard = ctx.cardsRepo.create({
      kind: 'library',
      templateId: 'freeform',
      title: '雙圖自由版型',
      data: freeformData as unknown as Record<string, unknown>,
    });

    assert.deepEqual(ctx.cardsRepo.getAssetIds(posterCard.id), [assetDark.id]);
    assert.deepEqual(ctx.cardsRepo.getAssetIds(multiCard.id).sort(), [assetDark.id, assetMid.id].sort());

    // AssetsRepo.getReferencingCards 必須同時涵蓋 cards.asset_id 與 card_assets（去重）
    const darkRefs = ctx.assetsRepo.getReferencingCards(assetDark.id).map((c) => c.id).sort();
    assert.deepEqual(darkRefs, [multiCard.id, posterCard.id].sort());
    assert.deepEqual(
      ctx.assetsRepo.getReferencingCards(assetMid.id).map((c) => c.id),
      [multiCard.id],
    );

    // 2. 更新多圖自由版型卡：把 assetMid 替換成 assetLight，card_assets 應即時同步
    const updatedBlocks = [
      makeImageBlock({ id: 'img-1', assetId: assetDark.id }),
      makeImageBlock({ id: 'img-2', assetId: assetLight.id }),
    ];
    ctx.cardsRepo.update(multiCard.id, {
      data: { ...freeformData, blocks: updatedBlocks },
    });
    assert.deepEqual(ctx.cardsRepo.getAssetIds(multiCard.id).sort(), [assetDark.id, assetLight.id].sort());
    assert.deepEqual(ctx.assetsRepo.getReferencingCards(assetMid.id), []);
    assert.deepEqual(
      ctx.assetsRepo.getReferencingCards(assetLight.id).map((c) => c.id),
      [multiCard.id],
    );

    // 3. 刪除 assetDark：單圖卡 asset_id 歸 null、多圖卡 card_assets 級聯移除但 data_json 保留供 Typst 顯示佔位框
    const delRes = ctx.assetsRepo.delete(assetDark.id);
    assert.equal(delRes.deleted, true);
    assert.deepEqual(delRes.clearedCardIds.sort(), [multiCard.id, posterCard.id].sort());
    assert.equal(ctx.cardsRepo.getById(posterCard.id)?.assetId, null);
    assert.deepEqual(ctx.cardsRepo.getAssetIds(posterCard.id), []);
    assert.deepEqual(ctx.cardsRepo.getAssetIds(multiCard.id), [assetLight.id]);

    // 4. 即使多圖卡的 data_json 仍殘留已刪除的 assetDark.id，編輯文字儲存絕不觸發 FK 失敗
    const afterTextEdit = ctx.cardsRepo.update(multiCard.id, {
      title: '已刪圖後仍可正常存檔',
      data: {
        ...freeformData,
        blocks: [
          {
            id: 't1',
            type: 'text',
            content: '補上一段說明文字',
            font: 'serif',
            weight: 'regular',
            size: 'md',
            tone: 'black',
            align: 'left',
          },
          ...updatedBlocks,
        ],
      },
    });
    assert.equal(afterTextEdit?.title, '已刪圖後仍可正常存檔');
    assert.deepEqual(ctx.cardsRepo.getAssetIds(multiCard.id), [assetLight.id]);

    // 5. 刪除卡片應透過 ON DELETE CASCADE 自動清理 card_assets
    assert.equal(ctx.cardsRepo.delete(multiCard.id), true);
    assert.deepEqual(ctx.assetsRepo.getReferencingCards(assetLight.id), []);
    const remainingLinks = ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM card_assets WHERE card_id = ?')
      .get(multiCard.id) as { cnt: number };
    assert.equal(remainingLinks.cnt, 0);

    // 清理本測試卡片與資產
    ctx.cardsRepo.delete(posterCard.id);
    ctx.assetsRepo.delete(assetMid.id);
    ctx.assetsRepo.delete(assetLight.id);
  });

  it('renders multiple distinct images in a single freeform card without shadow collision and degrades gracefully when an asset is deleted', async () => {
    const darkAsset = await ctx.assetsRepo.saveBuffer(
      await makeSolidPng(240, 160, { r: 15, g: 15, b: 15 }),
      'slot-dark.png',
    );
    const lightAsset = await ctx.assetsRepo.saveBuffer(
      await makeSolidPng(240, 160, { r: 225, g: 225, b: 225 }),
      'slot-light.png',
    );

    const multiData: FreeformCardData = {
      schemaVersion: 1,
      page: createDefaultFreeformPage({
        frame: 'thin',
        margin: 'normal',
        verticalAlign: 'top',
      }),
      blocks: [
        {
          id: 'h1',
          type: 'text',
          content: '雙圖對照實驗',
          font: 'serif',
          weight: 'bold',
          size: 'lg',
          tone: 'black',
          align: 'center',
        },
        makeImageBlock({
          id: 'img-top',
          assetId: darkAsset.id,
          widthPct: 80,
          aspect: '16:9',
          imageStyle: 'atkinson',
          caption: '上方深色圖（Atkinson）',
        }),
        makeImageBlock({
          id: 'img-bottom',
          assetId: lightAsset.id,
          widthPct: 80,
          aspect: '16:9',
          imageStyle: 'grayscale-16',
          caption: '下方淺色圖（16 階灰階）',
        }),
        makeImageBlock({
          id: 'img-empty',
          assetId: null,
          widthPct: 60,
          aspect: '1:1',
        }),
      ],
    };

    // 1. 驗證 4 種 Kobo 螢幕尺寸皆可單頁無溢位渲染雙圖
    for (const device of PREVIEW_DEVICES) {
      const rendered = await ctx.renderEngine.render({
        templateId: 'freeform',
        data: multiData as unknown as Record<string, unknown>,
        device,
        useCache: false,
      });
      assert.equal(rendered.meta.pages, 1, `multi-image freeform on ${device.name}`);
      assert.equal(rendered.meta.overflow, false, `no overflow on ${device.name}`);
      const meta = await sharp(rendered.pngBuffer).metadata();
      assert.equal(meta.width, device.width);
      assert.equal(meta.height, device.height);
      assert.equal(meta.channels, 1);
    }

    // 2. 在 Clara 2E 檢查上下兩圖區域亮度確實顯著不同（證明兩張圖各自 mapShadow 成功無互蓋）
    const bothRendered = await ctx.renderEngine.render({
      templateId: 'freeform',
      data: multiData as unknown as Record<string, unknown>,
      device: clara2e,
    });
    const topLuma = await meanRegionLuminance(bothRendered.pngBuffer, {
      left: 250,
      top: 230,
      width: 560,
      height: 220,
    });
    const bottomLuma = await meanRegionLuminance(bothRendered.pngBuffer, {
      left: 250,
      top: 660,
      width: 560,
      height: 220,
    });
    assert.ok(topLuma < 80, `Expected dark top image region (< 80), got ${topLuma.toFixed(1)}`);
    assert.ok(bottomLuma > 180, `Expected light bottom image region (> 180), got ${bottomLuma.toFixed(1)}`);

    // 3. 亦支援多圖輸出向量 PDF
    const pdfOk = await ctx.renderEngine.renderPdf({
      templateId: 'freeform',
      data: multiData as unknown as Record<string, unknown>,
      device: clara2e,
    });
    assert.equal(pdfOk.pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(pdfOk.meta.pages, 1);

    // 4. 刪除 darkAsset 後再渲染：不得拋錯，上方應優雅降級為「圖片已移除」極簡虛線佔位框（白底），而非深黑圖
    ctx.assetsRepo.delete(darkAsset.id);
    ctx.renderEngine.invalidateAsset(darkAsset.id);

    const degraded = await ctx.renderEngine.render({
      templateId: 'freeform',
      data: multiData as unknown as Record<string, unknown>,
      device: clara2e,
    });
    assert.equal(degraded.meta.pages, 1);
    assert.equal(degraded.meta.overflow, false);
    assert.notEqual(Buffer.compare(bothRendered.pngBuffer, degraded.pngBuffer), 0);

    // 原先深色圖區域現在變為白底極簡虛線佔位框（平均亮度遠高於原深色圖）
    const degradedTopLuma = await meanRegionLuminance(degraded.pngBuffer, {
      left: 250,
      top: 230,
      width: 560,
      height: 180,
    });
    assert.ok(
      degradedTopLuma > 200,
      `Expected bright placeholder box after asset deletion (> 200), got ${degradedTopLuma.toFixed(1)}`,
    );

    // PDF 渲染亦能優雅處理已刪圖片而不崩潰
    const pdfDegraded = await ctx.renderEngine.renderPdf({
      templateId: 'freeform',
      data: multiData as unknown as Record<string, unknown>,
      device: clara2e,
    });
    assert.equal(pdfDegraded.pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(pdfDegraded.meta.pages, 1);

    ctx.assetsRepo.delete(lightAsset.id);
  });

  it('hits per-image dithering LRU cache when editing text, misses on image parameter changes, and enforces LRU eviction', async () => {
    const tmpFonts = mkdtempSync(join(tmpdir(), 'eink-board-dither-lru-'));
    try {
      const gradA = await ctx.assetsRepo.saveBuffer(await makeGradientPng(200, 150, true), 'grad-a.png');
      const gradB = await ctx.assetsRepo.saveBuffer(await makeGradientPng(200, 150, false), 'grad-b.png');
      const gradC = await ctx.assetsRepo.saveBuffer(
        await makeSolidPng(200, 150, { r: 90, g: 100, b: 110 }),
        'grad-c.png',
      );

      const engine = new RenderEngine(new FontManager(tmpFonts), {
        resolveAssetPath: (id) => ctx.assetsRepo.getStoragePath(id)?.path ?? null,
        maxDitherCacheEntries: 2,
      });

      const baseGallery = TEMPLATE_PLUGINS['gallery-poster'].meta.defaultData;

      // 1. 首次渲染：dither miss
      const r1 = await engine.render({
        templateId: 'gallery-poster',
        data: { ...baseGallery, title: '第一版標題', contrast: 1.06, imageStyle: 'atkinson' },
        device: clara2e,
        assetCacheKey: gradA.id,
      });
      assert.equal(r1.meta.cached, false);
      assert.ok(r1.meta.ditherMs > 0);
      assert.deepEqual(engine.getDitherCacheStats(), { size: 1, maxEntries: 2, hits: 0, misses: 1 });

      // 2. 只編輯文字標題：整卡快取 miss，但單圖 dither 快取應直接命中（ditherMs === 0）
      const r2 = await engine.render({
        templateId: 'gallery-poster',
        data: { ...baseGallery, title: '修改後的標題', contrast: 1.06, imageStyle: 'atkinson' },
        device: clara2e,
        assetCacheKey: gradA.id,
      });
      assert.equal(r2.meta.cached, false);
      assert.equal(r2.meta.ditherMs, 0);
      assert.deepEqual(engine.getDitherCacheStats(), { size: 1, maxEntries: 2, hits: 1, misses: 1 });

      // 3. 調整對比度（contrast）：應為 dither miss 並寫入第 2 筆快取
      const r3 = await engine.render({
        templateId: 'gallery-poster',
        data: { ...baseGallery, title: '修改後的標題', contrast: 1.24, imageStyle: 'atkinson' },
        device: clara2e,
        assetCacheKey: gradA.id,
      });
      assert.equal(r3.meta.cached, false);
      assert.ok(r3.meta.ditherMs > 0);
      assert.deepEqual(engine.getDitherCacheStats(), { size: 2, maxEntries: 2, hits: 1, misses: 2 });

      // 4. 再次命中第 1 組參數（contrast: 1.06，換另一段文字），將其刷新為 MRU
      const r4 = await engine.render({
        templateId: 'gallery-poster',
        data: { ...baseGallery, title: '第三版標題', contrast: 1.06, imageStyle: 'atkinson' },
        device: clara2e,
        assetCacheKey: gradA.id,
      });
      assert.equal(r4.meta.ditherMs, 0);
      assert.deepEqual(engine.getDitherCacheStats(), { size: 2, maxEntries: 2, hits: 2, misses: 2 });

      // 5. 加入第 3 張圖（gradB）：超過 maxDitherCacheEntries=2，應淘汰 LRU（contrast: 1.24），保留 MRU（contrast: 1.06）
      const r5 = await engine.render({
        templateId: 'gallery-poster',
        data: { ...baseGallery, title: '圖 B', contrast: 1.06, imageStyle: 'atkinson' },
        device: clara2e,
        assetCacheKey: gradB.id,
      });
      assert.ok(r5.meta.ditherMs > 0);
      assert.deepEqual(engine.getDitherCacheStats(), { size: 2, maxEntries: 2, hits: 2, misses: 3 });

      // 驗證剛剛被保留的 gradA (contrast: 1.06) 仍命中快取
      const r6 = await engine.render({
        templateId: 'gallery-poster',
        data: { ...baseGallery, title: '第四版標題', contrast: 1.06, imageStyle: 'atkinson' },
        device: clara2e,
        assetCacheKey: gradA.id,
      });
      assert.equal(r6.meta.ditherMs, 0);
      assert.deepEqual(engine.getDitherCacheStats(), { size: 2, maxEntries: 2, hits: 3, misses: 3 });

      // 6. 精準 invalidateAsset(gradA.id) 只清除 gradA 條目，保留 gradB 的快取熱度
      engine.invalidateAsset(gradA.id);
      assert.equal(engine.getDitherCacheStats().size, 1);

      const r7 = await engine.render({
        templateId: 'gallery-poster',
        data: { ...baseGallery, title: '圖 B 文字更新', contrast: 1.06, imageStyle: 'atkinson' },
        device: clara2e,
        assetCacheKey: gradB.id,
      });
      assert.equal(r7.meta.ditherMs, 0);
      assert.equal(engine.getDitherCacheStats().hits, 4);

      // 7. 多圖自由版型同時編輯文字：兩張圖皆命中快取，且僅調其中一張的 whiteClip 時只有該張重算
      const freeformEngine = new RenderEngine(new FontManager(tmpFonts), {
        resolveAssetPath: (id) => ctx.assetsRepo.getStoragePath(id)?.path ?? null,
        maxDitherCacheEntries: 16,
      });
      const ffBase: FreeformCardData = {
        schemaVersion: 1,
        page: createDefaultFreeformPage(),
        blocks: [
          {
            id: 'txt-1',
            type: 'text',
            content: '原始文字',
            font: 'serif',
            weight: 'regular',
            size: 'md',
            tone: 'black',
            align: 'left',
          },
          makeImageBlock({ id: 'ff-img-1', assetId: gradB.id, whiteClipEnabled: false }),
          makeImageBlock({ id: 'ff-img-2', assetId: gradC.id, whiteClipEnabled: false }),
        ],
      };

      await freeformEngine.render({
        templateId: 'freeform',
        data: ffBase as unknown as Record<string, unknown>,
        device: clara2e,
      });
      assert.deepEqual(freeformEngine.getDitherCacheStats(), { size: 2, maxEntries: 16, hits: 0, misses: 2 });

      // 編輯文字：兩張圖皆命中快取（+2 hits, +0 misses, ditherMs === 0）
      const ffTextEdit = await freeformEngine.render({
        templateId: 'freeform',
        data: {
          ...ffBase,
          blocks: [
            { ...ffBase.blocks[0], content: '編輯後的文字' },
            ffBase.blocks[1],
            ffBase.blocks[2],
          ],
        },
        device: clara2e,
      });
      assert.equal(ffTextEdit.meta.cached, false);
      assert.equal(ffTextEdit.meta.ditherMs, 0);
      assert.deepEqual(freeformEngine.getDitherCacheStats(), { size: 2, maxEntries: 16, hits: 2, misses: 2 });

      // 僅修改第 2 張圖的 whiteClip：第 1 張命中 (+1 hit)，第 2 張重算 (+1 miss)
      await freeformEngine.render({
        templateId: 'freeform',
        data: {
          ...ffBase,
          blocks: [
            ffBase.blocks[0],
            ffBase.blocks[1],
            { ...(ffBase.blocks[2] as FreeformImageBlock), whiteClipEnabled: true, whiteClip: 235 },
          ],
        },
        device: clara2e,
      });
      assert.deepEqual(freeformEngine.getDitherCacheStats(), { size: 3, maxEntries: 16, hits: 3, misses: 3 });

      ctx.assetsRepo.delete(gradA.id);
      ctx.assetsRepo.delete(gradB.id);
      ctx.assetsRepo.delete(gradC.id);
    } finally {
      rmSync(tmpFonts, { recursive: true, force: true });
    }
  });

  it('restores card_assets accurately on portable archive export/import and exposes /api/assets/:id/references + delete', async () => {
    const img1 = await ctx.assetsRepo.saveBuffer(
      await makeSolidPng(96, 96, { r: 60, g: 60, b: 60 }),
      'api-ref-1.png',
    );
    const img2 = await ctx.assetsRepo.saveBuffer(
      await makeSolidPng(96, 96, { r: 170, g: 170, b: 170 }),
      'api-ref-2.png',
    );

    // 透過 REST API 建立含 2 張圖片積木的自由版型卡片
    const createRes = await app.request('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'library',
        templateId: 'freeform',
        title: 'API 多圖卡片',
        data: {
          schemaVersion: 1,
          page: createDefaultFreeformPage(),
          blocks: [
            makeImageBlock({ id: 'api-i1', assetId: img1.id }),
            makeImageBlock({ id: 'api-i2', assetId: img2.id }),
          ],
        },
      }),
    });
    assert.equal(createRes.status, 201);
    const { card } = (await createRes.json()) as { card: CardRecord };

    // 驗證 GET /api/assets/:id/references 正確回傳該自由版型卡
    const refRes = await app.request(`/api/assets/${img1.id}/references`);
    assert.equal(refRes.status, 200);
    const refJson = (await refRes.json()) as {
      assetId: string;
      cards: Array<{ id: string; title: string }>;
    };
    assert.equal(refJson.assetId, img1.id);
    assert.deepEqual(
      refJson.cards.map((c) => c.id),
      [card.id],
    );

    // 驗證前端 AssetPickerPanel 預設引用偵測已涵蓋自由版型多圖積木
    const pickerHtml = renderToStaticMarkup(
      createElement(AssetPickerPanel, {
        selectedAssetId: img1.id,
        assets: [img1, img2],
        cards: [card],
        onSelectAsset: () => {},
        onUploadImage: async () => {},
        onDeleteAsset: async () => {},
        initialConfirmDeleteAsset: img1,
      }),
    );
    assert.ok(pickerHtml.includes('目前有 1 張卡片正在使用此圖片'));
    assert.ok(pickerHtml.includes('API 多圖卡片'));

    // 驗證封存匯出 → 匯入空庫能完整還原 card_assets
    const dstHome = mkdtempSync(join(tmpdir(), 'eink-board-m41-import-'));
    const dstCtx = await createAppContext({ homeDir: dstHome, seed: false, startWatcher: false });
    try {
      const archive = exportPortableArchive(ctx);
      await importPortableArchive(dstCtx, archive.buffer);
      assert.deepEqual(dstCtx.cardsRepo.getAssetIds(card.id).sort(), [img1.id, img2.id].sort());
      assert.deepEqual(
        dstCtx.assetsRepo.getReferencingCards(img1.id).map((c) => c.id),
        [card.id],
      );
    } finally {
      dstCtx.close();
      rmSync(dstHome, { recursive: true, force: true });
    }

    // 透過 POST /api/render/preview 預覽雙圖卡片
    const previewBefore = await app.request('/api/render/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: 'freeform',
        deviceId: 'kobo-clara-2e',
        data: card.data,
      }),
    });
    assert.equal(previewBefore.status, 200);
    assert.equal(previewBefore.headers.get('X-Eink-Pages'), '1');

    // 透過 DELETE /api/assets/:id 刪除 img1：應回傳 clearedCardIds 含該自由版型卡，且重新預覽不報錯
    const delRes = await app.request(`/api/assets/${img1.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as { ok: boolean; clearedCardIds: string[] };
    assert.equal(delJson.ok, true);
    assert.deepEqual(delJson.clearedCardIds, [card.id]);

    const previewAfter = await app.request('/api/render/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: 'freeform',
        deviceId: 'kobo-clara-2e',
        data: card.data,
      }),
    });
    assert.equal(previewAfter.status, 200);
    assert.equal(previewAfter.headers.get('X-Eink-Pages'), '1');

    ctx.cardsRepo.delete(card.id);
    ctx.assetsRepo.delete(img2.id);
  });
});
