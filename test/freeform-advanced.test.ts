import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { createAppContext, type AppContext } from '../server/context.js';
import { KOBO_MODELS_BY_CODE, PREVIEW_DEVICES } from '../server/device/kobo-models.js';
import { freeformCardSchema } from '../server/templates/registry.js';
import {
  exportCardHtml,
  exportCardMarkdown,
  exportLibraryHtml,
  exportLibraryMarkdownZip,
} from '../server/transfer/human-export.js';
import {
  createDefaultFreeformPage,
  createFreeformBlock,
  createFreeformPresetData,
} from '../shared/freeform.js';
import type { AssetRecord, CardRecord, FreeformCardData } from '../shared/types.js';
import { FreeformEditor } from '../web/src/components/editors/FreeformEditor.js';

(globalThis as Record<string, unknown>).React = React;

async function makeTestPng(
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

describe('M4-2 Freeform Image Block & Advanced Layout Components (callout / kv / barcode / qrcode)', () => {
  let tmpHome: string;
  let ctx: AppContext;
  const clara2e = KOBO_MODELS_BY_CODE['386'];

  before(async () => {
    tmpHome = mkdtempSync(join(tmpdir(), 'eink-board-m42-test-'));
    ctx = await createAppContext({
      homeDir: tmpHome,
      seed: false,
      startWatcher: false,
    });
  });

  after(() => {
    ctx.close();
    rmSync(tmpHome, { recursive: true, force: true });
  });

  it('validates and loosely degrades callout, kv, barcode, and qrcode schemas', () => {
    const parsed = freeformCardSchema.parse({
      schemaVersion: 1,
      page: createDefaultFreeformPage(),
      blocks: [
        { id: 'c1', type: 'callout', label: 'TIP', content: '慢火收汁', font: 'invalid', size: 'huge', align: 'center' },
        { id: 'k1', type: 'kv', style: 'invalid-style', font: 'mono', items: [{ key: '水溫', value: '91°C' }, null, { key: '粉量' }] },
        { id: 'b1', type: 'barcode', barcodeType: 'tw-carrier', value: '/ABC123+', caption: '載具', align: 'right' },
        { id: 'b2', type: 'barcode', barcodeType: 'unknown-type', value: '123' },
        { id: 'q1', type: 'qrcode', content: 'https://example.com', size: 'xl', ecLevel: 'Z', align: 'left' },
      ],
    });

    assert.equal(parsed.blocks.length, 5);

    const c1 = parsed.blocks[0] as { type: string; font: string; size: string; align: string; label: string };
    assert.equal(c1.type, 'callout');
    assert.equal(c1.font, 'serif');
    assert.equal(c1.size, 'md');
    assert.equal(c1.align, 'center');
    assert.equal(c1.label, 'TIP');

    const k1 = parsed.blocks[1] as { type: string; style: string; font: string; items: Array<{ key: string; value: string }> };
    assert.equal(k1.type, 'kv');
    assert.equal(k1.style, 'ruled');
    assert.equal(k1.font, 'mono');
    assert.equal(k1.items.length, 2);
    assert.deepEqual(k1.items[1], { key: '粉量', value: '' });

    const b1 = parsed.blocks[2] as { barcodeType: string; value: string; align: string };
    assert.equal(b1.barcodeType, 'tw-carrier');
    assert.equal(b1.value, '/ABC123+');
    assert.equal(b1.align, 'right');

    const b2 = parsed.blocks[3] as { barcodeType: string };
    assert.equal(b2.barcodeType, 'decorative');

    const q1 = parsed.blocks[4] as { size: string; ecLevel: string; align: string };
    assert.equal(q1.size, 'md');
    assert.equal(q1.ecLevel, 'M');
    assert.equal(q1.align, 'left');
  });

  it('renders multi-image + callout + kv + barcode + qrcode freeform cards cleanly across all 4 Kobo sizes', async () => {
    const imgA = await ctx.assetsRepo.saveBuffer(
      await makeTestPng(240, 180, { r: 40, g: 40, b: 40 }),
      'm42-photo-a.png',
    );
    const imgB = await ctx.assetsRepo.saveBuffer(
      await makeTestPng(240, 180, { r: 175, g: 175, b: 175 }),
      'm42-photo-b.png',
    );

    const multiImageCard: FreeformCardData = {
      schemaVersion: 1,
      page: createDefaultFreeformPage({
        frame: 'corners',
        margin: 'compact',
        verticalAlign: 'top',
        header: { enabled: true, left: 'STUDIO BOARD', center: '', right: 'V0.4', divider: true },
        footer: { enabled: true, left: 'EINK PRESS', center: '', right: '300 PPI', divider: true },
      }),
      blocks: [
        {
          id: 'img-1',
          type: 'image',
          assetId: imgA.id,
          widthPct: 60,
          aspect: '16:9',
          align: 'center',
          imageStyle: 'atkinson',
          cropPosition: 'attention',
          contrast: 1.06,
          whiteClipEnabled: false,
          whiteClip: 248,
          caption: '圖一：1-bit Atkinson',
        },
        {
          id: 'kv-1',
          type: 'kv',
          style: 'dotted',
          font: 'sans',
          size: 'sm',
          items: [
            { key: '粉量 / 水量', value: '15g / 240ml' },
            { key: '水溫', value: '91°C' },
          ],
        },
        {
          id: 'callout-1',
          type: 'callout',
          label: 'MEMO',
          content: '左直線提示框：適合放置沖煮備忘、課表附註或訪客須知。',
          font: 'serif',
          size: 'sm',
          align: 'left',
        },
        {
          id: 'img-2',
          type: 'image',
          assetId: imgB.id,
          widthPct: 40,
          aspect: '16:9',
          align: 'center',
          imageStyle: 'grayscale-16',
          cropPosition: 'centre',
          contrast: 1.08,
          whiteClipEnabled: true,
          whiteClip: 245,
          caption: '圖二：16 階灰階',
        },
      ],
    };

    const codesAndSpecsCard: FreeformCardData = {
      schemaVersion: 1,
      page: createDefaultFreeformPage({
        frame: 'thin',
        margin: 'compact',
        verticalAlign: 'top',
        header: { enabled: true, left: 'GUEST PASS', center: '', right: 'FREEFORM', divider: true },
      }),
      blocks: [
        {
          id: 'kv-wifi',
          type: 'kv',
          style: 'ruled',
          font: 'mono',
          size: 'sm',
          items: [
            { key: 'NETWORK', value: 'QuietStudio' },
            { key: 'PASS', value: 'eink300ppi' },
          ],
        },
        {
          id: 'callout-wifi',
          type: 'callout',
          label: 'WELCOME',
          content: '掃描下方 QR Code 自動連線，結帳時出示手機載具條碼。',
          font: 'sans',
          size: 'sm',
          align: 'left',
        },
        {
          id: 'qr-1',
          type: 'qrcode',
          content: 'WIFI:T:WPA;S:QuietStudio;P:eink300ppi;;',
          caption: '掃描連線 Wi-Fi',
          size: 'sm',
          ecLevel: 'M',
          align: 'center',
        },
        {
          id: 'bc-1',
          type: 'barcode',
          barcodeType: 'tw-carrier',
          value: '/ABC123+',
          caption: '手機載具',
          align: 'center',
        },
      ],
    };

    for (const device of PREVIEW_DEVICES) {
      for (const [label, cardData] of [
        ['multi-image+kv+callout', multiImageCard],
        ['kv+callout+qrcode+barcode', codesAndSpecsCard],
      ] as const) {
        const rendered = await ctx.renderEngine.render({
          templateId: 'freeform',
          data: cardData as unknown as Record<string, unknown>,
          device,
          useCache: false,
        });
        assert.equal(rendered.meta.pages, 1, `${label} should fit 1 page on ${device.name}`);
        assert.equal(rendered.meta.overflow, false, `no overflow for ${label} on ${device.name}`);

        const meta = await sharp(rendered.pngBuffer).metadata();
        assert.equal(meta.width, device.width);
        assert.equal(meta.height, device.height);
        assert.equal(meta.channels, 1);
      }
    }

    // Verify all style variants (kv plain/ruled, barcode code128/decorative/none/invalid, qrcode invalid)
    const variantsCard: FreeformCardData = {
      schemaVersion: 1,
      page: createDefaultFreeformPage({ margin: 'compact' }),
      blocks: [
        {
          id: 'kv-plain',
          type: 'kv',
          style: 'plain',
          font: 'mono',
          size: 'sm',
          items: [{ key: '09:00', value: '深度工作' }],
        },
        {
          id: 'kv-ruled',
          type: 'kv',
          style: 'ruled',
          font: 'serif',
          size: 'sm',
          items: [
            { key: '14:00', value: '閱讀時間' },
            { key: '16:30', value: '出門散步' },
          ],
        },
        {
          id: 'bc-128',
          type: 'barcode',
          barcodeType: 'code128',
          value: 'EINK-2026',
          caption: '會員條碼',
          align: 'left',
        },
        {
          id: 'bc-dec',
          type: 'barcode',
          barcodeType: 'decorative',
          value: '2026 1224',
          caption: '',
          align: 'right',
        },
        {
          id: 'bc-none',
          type: 'barcode',
          barcodeType: 'none',
          value: '',
          caption: '',
          align: 'center',
        },
        {
          id: 'bc-bad',
          type: 'barcode',
          barcodeType: 'tw-carrier',
          value: 'INVALID',
          caption: '',
          align: 'center',
        },
        {
          id: 'qr-bad',
          type: 'qrcode',
          content: 'X'.repeat(400),
          caption: '',
          size: 'sm',
          ecLevel: 'Q',
          align: 'center',
        },
      ],
    };
    const varRes = await ctx.renderEngine.render({
      templateId: 'freeform',
      data: variantsCard as unknown as Record<string, unknown>,
      device: clara2e,
      useCache: false,
    });
    assert.equal(varRes.meta.pages, 1);
    assert.equal(varRes.meta.overflow, false);

    // Verify brew-spec preset fits cleanly across all 4 Kobo sizes
    const brewPreset = createFreeformPresetData('brew-spec', new Date(2026, 11, 24));
    for (const device of PREVIEW_DEVICES) {
      const presetRes = await ctx.renderEngine.render({
        templateId: 'freeform',
        data: brewPreset as unknown as Record<string, unknown>,
        device,
        useCache: false,
      });
      assert.equal(presetRes.meta.pages, 1, `brew-spec preset on ${device.name}`);
      assert.equal(presetRes.meta.overflow, false);
    }

    // Verify vector PDF export works for both M4-2 compositions
    const pdfRes = await ctx.renderEngine.renderPdf({
      templateId: 'freeform',
      data: multiImageCard as unknown as Record<string, unknown>,
      device: clara2e,
    });
    assert.equal(pdfRes.pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(pdfRes.meta.pages, 1);

    const pdfCodesRes = await ctx.renderEngine.renderPdf({
      templateId: 'freeform',
      data: codesAndSpecsCard as unknown as Record<string, unknown>,
      device: clara2e,
    });
    assert.equal(pdfCodesRes.pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(pdfCodesRes.meta.pages, 1);

    ctx.assetsRepo.delete(imgA.id);
    ctx.assetsRepo.delete(imgB.id);
  });

  it('exports multi-image and advanced freeform blocks to Markdown, Markdown zip (with relative ../assets/), standalone HTML, and library HTML', async () => {
    const img1 = await ctx.assetsRepo.saveBuffer(
      await makeTestPng(120, 90, { r: 30, g: 30, b: 30 }),
      'export-img-1.png',
    );
    const img2 = await ctx.assetsRepo.saveBuffer(
      await makeTestPng(120, 90, { r: 190, g: 190, b: 190 }),
      'export-img-2.png',
    );

    const card = ctx.cardsRepo.create({
      kind: 'library',
      templateId: 'freeform',
      title: '圖文進階自由版型卡',
      tags: ['自由版型', '手沖'],
      data: {
        schemaVersion: 1,
        page: createDefaultFreeformPage({ frame: 'thin' }),
        blocks: [
          {
            ...createFreeformBlock('image'),
            id: 'e-img-1',
            assetId: img1.id,
            caption: '第一張實拍',
          },
          {
            ...createFreeformBlock('image'),
            id: 'e-img-2',
            assetId: img2.id,
            caption: '第二張實拍',
          },
          {
            ...createFreeformBlock('image'),
            id: 'e-img-missing',
            assetId: 'deleted-asset-id',
            caption: '已移除圖',
          },
          {
            id: 'e-callout',
            type: 'callout',
            label: 'NOTE <script>',
            content: '引文內含 <b>HTML</b> 應安全跳脫',
            font: 'serif',
            size: 'md',
            align: 'left',
          },
          {
            id: 'e-kv',
            type: 'kv',
            style: 'dotted',
            font: 'sans',
            size: 'md',
            items: [
              { key: '粉水比', value: '1:16' },
              { key: '水溫', value: '91°C' },
            ],
          },
          {
            id: 'e-bc',
            type: 'barcode',
            barcodeType: 'tw-carrier',
            value: '/ABC123+',
            caption: '電子發票載具',
            align: 'center',
          },
          {
            id: 'e-qr',
            type: 'qrcode',
            content: 'https://eink-board.example/brew',
            caption: '線上食譜',
            size: 'md',
            ecLevel: 'M',
            align: 'center',
          },
        ],
      },
      notesMarkdown: '自由版型完整備註。',
    });

    // 1. Single-card Markdown
    const singleMd = exportCardMarkdown(ctx, card).content;
    assert.ok(singleMd.includes('export-img-1.png'));
    assert.ok(singleMd.includes('export-img-2.png'));
    assert.ok(singleMd.includes('圖片已移除'));
    assert.ok(singleMd.includes('> **NOTE <script>**'));
    assert.ok(singleMd.includes('| 粉水比 | 1:16 |'));
    assert.ok(singleMd.includes('**電子發票載具**：`/ABC123+`'));
    assert.ok(singleMd.includes('**QR Code（線上食譜）**：`https://eink-board.example/brew`'));

    // 2. Whole-library Markdown zip includes both freeform images in assets/ and links them via ../assets/
    const libZip = exportLibraryMarkdownZip(ctx, new Date('2026-12-24T08:00:00.000Z'));
    const unzipped = unzipSync(new Uint8Array(libZip.buffer));
    const ffMdPath = Object.keys(unzipped).find((p) => p.startsWith('07-自由版型/') && p.endsWith('.md'));
    assert.ok(ffMdPath, 'Expected freeform markdown file in 07-自由版型/');
    const ffMd = strFromU8(unzipped[ffMdPath!]);

    const imgMatches = Array.from(ffMd.matchAll(/!\[[^\]]*\]\(\.\.\/(assets\/[^)]+)\)/g));
    assert.equal(imgMatches.length, 2, 'Both freeform images should use relative ../assets/ links');
    for (const m of imgMatches) {
      const assetPath = decodeURIComponent(m[1]);
      assert.ok(unzipped[assetPath] && unzipped[assetPath].length > 50, `Expected ${assetPath} inside zip`);
    }

    // 3. Single-card standalone HTML embeds base64 data URIs, inline barcode/QR SVGs, and escapes XSS
    const singleHtml = exportCardHtml(ctx, card).content;
    const dataUriMatches = singleHtml.match(/src="data:image\/png;base64,/g) ?? [];
    assert.equal(dataUriMatches.length, 2, 'Both freeform images should be embedded as base64 data URIs');
    assert.ok(singleHtml.includes('IMAGE REMOVED'));
    assert.ok(singleHtml.includes('freeform-callout'));
    assert.ok(singleHtml.includes('freeform-kv style-dotted'));
    assert.ok(singleHtml.includes('aria-label="/ABC123+"'));
    assert.ok(singleHtml.includes('aria-label="線上食譜"'));
    assert.ok(!singleHtml.includes('<script>'));
    assert.ok(singleHtml.includes('&lt;script&gt;'));
    assert.ok(singleHtml.includes('&lt;b&gt;HTML&lt;/b&gt;'));

    // 4. Whole-library standalone HTML also embeds freeform multi-images
    const libHtml = exportLibraryHtml(ctx, new Date('2026-12-24T08:00:00.000Z'));
    assert.ok(libHtml.counts.assets >= 2);
    assert.ok(libHtml.html.includes('圖文進階自由版型卡'));
    assert.ok(libHtml.html.includes('aria-label="線上食譜"'));
    assert.ok((libHtml.html.match(/src="data:image\/png;base64,/g) ?? []).length >= 2);

    ctx.cardsRepo.delete(card.id);
    ctx.assetsRepo.delete(img1.id);
    ctx.assetsRepo.delete(img2.id);
  });

  it('renders FreeformEditor UI for image, callout, kv, barcode, and qrcode blocks plus all 10 add-block controls', () => {
    const sampleAssets: AssetRecord[] = [
      {
        id: 'asset-a',
        filename: 'desk-photo.jpg',
        mimeType: 'image/jpeg',
        width: 800,
        height: 600,
        sizeBytes: 64_000,
        createdAt: '2026-12-24T00:00:00.000Z',
        url: '/api/assets/asset-a/file',
      },
    ];
    const dummyCards: CardRecord[] = [];

    const renderSingleExpandedBlock = (block: FreeformCardData['blocks'][number]) =>
      renderToStaticMarkup(
        createElement(FreeformEditor, {
          data: {
            schemaVersion: 1,
            page: createDefaultFreeformPage(),
            blocks: [block],
          },
          setField: () => {},
          setFields: () => {},
          assets: sampleAssets,
          cards: dummyCards,
          defaultBarcode: { type: 'tw-carrier', value: '/XYZ987-' },
          previewDevice: clara2e,
        }),
      );

    // 1. Image block (valid asset) + add-block menu has all 10 types
    const imgHtml = renderSingleExpandedBlock({
      ...createFreeformBlock('image'),
      id: 'ui-img-1',
      assetId: 'asset-a',
      caption: '書桌晨光',
    });
    assert.ok(imgHtml.includes('圖片選擇與電子紙抖動風格'));
    assert.ok(imgHtml.includes('圖片寬度比例'));
    assert.ok(imgHtml.includes('裁切長寬比'));
    assert.ok(imgHtml.includes('白底吸白無框融合'));
    assert.ok(imgHtml.includes('desk-photo.jpg'));
    for (const label of ['文字', '圖片', '引文框', '鍵值列', '清單', '日期時間', '條碼', 'QR Code', '分隔線', '留白']) {
      assert.ok(imgHtml.includes(label), `Expected add-block label "${label}"`);
    }

    // 1b. Image block with missing asset shows warning banner
    const missingImgHtml = renderSingleExpandedBlock({
      ...createFreeformBlock('image'),
      id: 'ui-img-missing',
      assetId: 'gone-asset',
    });
    assert.ok(missingImgHtml.includes('此圖片資產已遭移除'));
    assert.ok(missingImgHtml.includes('清除引用'));

    // 2. Callout block
    const calloutHtml = renderSingleExpandedBlock({
      id: 'ui-callout',
      type: 'callout',
      label: 'TIP',
      content: '保持專注',
      font: 'serif',
      size: 'md',
      align: 'left',
    });
    assert.ok(calloutHtml.includes('小標籤（選填）'));
    assert.ok(calloutHtml.includes('引文／提示內容（支援換行）'));

    // 3. KV block
    const kvHtml = renderSingleExpandedBlock({
      id: 'ui-kv',
      type: 'kv',
      style: 'dotted',
      font: 'sans',
      size: 'md',
      items: [{ key: '水溫', value: '91°C' }],
    });
    assert.ok(kvHtml.includes('列分隔樣式'));
    assert.ok(kvHtml.includes('細線分隔'));
    assert.ok(kvHtml.includes('點線導引'));
    assert.ok(kvHtml.includes('鍵值列項目（1 列）'));

    // 4. Barcode block with scannable feedback & apply-default button
    const bcHtml = renderSingleExpandedBlock({
      id: 'ui-bc',
      type: 'barcode',
      barcodeType: 'tw-carrier',
      value: '/ABC123+',
      caption: '手機載具',
      align: 'center',
    });
    assert.ok(bcHtml.includes('套用預設條碼'));
    assert.ok(bcHtml.includes('已達實掃規格'));
    assert.ok(bcHtml.includes('Code 39'));

    // 5. QR Code block (scannable + invalid)
    const qrHtml = renderSingleExpandedBlock({
      id: 'ui-qr',
      type: 'qrcode',
      content: 'WIFI:T:WPA;S:Studio;P:12345678;;',
      caption: '訪客 Wi-Fi',
      size: 'md',
      ecLevel: 'M',
      align: 'center',
    });
    assert.ok(qrHtml.includes('QR Code 內容'));
    assert.ok(qrHtml.includes('已達實掃規格'));
    assert.ok(qrHtml.includes('容錯等級'));

    const qrErrHtml = renderSingleExpandedBlock({
      id: 'ui-qr-err',
      type: 'qrcode',
      content: 'X'.repeat(350),
      caption: '',
      size: 'md',
      ecLevel: 'Q',
      align: 'center',
    });
    assert.ok(qrErrHtml.includes('內容過長'));
  });
});
