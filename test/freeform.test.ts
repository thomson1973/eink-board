import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { createApp } from '../server/app.js';
import { type AppContext, createAppContext } from '../server/context.js';
import { KOBO_MODELS_BY_CODE, PREVIEW_DEVICES } from '../server/device/kobo-models.js';
import { freeformCardSchema, TEMPLATE_PLUGINS } from '../server/templates/registry.js';
import { exportCardHtml, exportCardMarkdown } from '../server/transfer/human-export.js';
import {
  createFreeformPresetData,
  formatFreeformDateTime,
  FREEFORM_STARTER_PRESETS,
} from '../shared/freeform.js';
import type {
  CardRecord,
  FreeformCardData,
  FreeformFrame,
  FreeformMargin,
  FreeformVerticalAlign,
} from '../shared/types.js';
import { FreeformEditor } from '../web/src/components/editors/FreeformEditor.js';

(globalThis as Record<string, unknown>).React = React;

const RICH_FREEFORM_DATA: FreeformCardData = {
  schemaVersion: 1,
  page: {
    frame: 'double',
    margin: 'normal',
    verticalAlign: 'top',
    header: {
      enabled: true,
      left: 'STUDIO',
      center: 'PHASE 1',
      right: '300 PPI',
      divider: true,
    },
    footer: {
      enabled: true,
      left: 'EINK PRESS',
      center: 'FREEFORM',
      right: 'NO. 07',
      divider: true,
    },
  },
  blocks: [
    {
      id: 'b-dt-hero',
      type: 'datetime',
      isoDate: '2026-12-24 09:30',
      display: 'calendar-hero',
      align: 'left',
    },
    {
      id: 'b-div-1',
      type: 'divider',
      style: 'solid',
      widthPct: 100,
      align: 'left',
    },
    {
      id: 'b-title',
      type: 'text',
      content: '晨間手沖與閱讀計畫',
      font: 'serif',
      weight: 'bold',
      size: 'lg',
      tone: 'black',
      align: 'left',
    },
    {
      id: 'b-subtitle-italic',
      type: 'text',
      content: 'Morning Pour-Over & Slow Reading',
      font: 'latin-serif',
      weight: 'regular',
      italic: true,
      size: 'sm',
      tone: 'secondary',
      align: 'left',
    },
    {
      id: 'b-list-check',
      type: 'list',
      style: 'checkbox',
      font: 'sans',
      size: 'sm',
      align: 'left',
      items: [
        { text: '溫杯與手沖衣索比亞日曬', checked: true },
        { text: '閱讀《陰翳禮讚》第二節', checked: false },
      ],
    },
    {
      id: 'b-div-2',
      type: 'divider',
      style: 'ornament',
      widthPct: 60,
      align: 'center',
    },
    {
      id: 'b-list-num',
      type: 'list',
      style: 'number',
      font: 'mono',
      size: 'sm',
      align: 'left',
      items: [
        { text: '粉水比 1:15' },
        { text: '水溫 91°C' },
      ],
    },
    {
      id: 'b-spacer-flex',
      type: 'spacer',
      mode: 'flex',
      heightPt: 12,
    },
    {
      id: 'b-dt-inline',
      type: 'datetime',
      isoDate: '2026-12-24 09:30',
      display: 'datetime',
      align: 'right',
    },
  ],
};

describe('M3-2 Freeform Core Engine, Typst Rendering, Export & Editor', () => {
  let tmpHome: string;
  let ctx: AppContext;
  let app: ReturnType<typeof createApp>;
  const clara2e = KOBO_MODELS_BY_CODE['386'];

  before(async () => {
    tmpHome = mkdtempSync(join(tmpdir(), 'eink-board-freeform-test-'));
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

  it('parses partial, invalid, and future-version freeform data gracefully without throwing', () => {
    // 1. Completely empty object
    const fromEmpty = freeformCardSchema.parse({});
    assert.equal(fromEmpty.schemaVersion, 1);
    assert.equal(fromEmpty.page.frame, 'none');
    assert.equal(fromEmpty.page.margin, 'normal');
    assert.equal(fromEmpty.page.verticalAlign, 'top');
    assert.deepEqual(fromEmpty.blocks, []);

    // 2. Partial page + invalid enum values + unknown future block + corrupt entries
    const parsed = freeformCardSchema.parse({
      schemaVersion: 2,
      page: {
        frame: 'future-frame-style',
        margin: 'generous',
        header: { enabled: true, left: 'HI' },
      },
      blocks: [
        null,
        'corrupt-entry',
        { id: 't1', type: 'text', content: 'Hello', font: 'invalid-font', size: '9xl' },
        { id: 'sp1', type: 'spacer', mode: 'fixed', heightPt: 9999 },
        {
          id: 'future-img',
          type: 'image',
          assetId: 'sha256-future',
          widthPct: 80,
          aspect: '4:3',
        },
        { type: 'list', style: 'checkbox', items: ['純字串項目', { text: '物件項目', checked: true }] },
      ],
    });

    assert.equal(parsed.schemaVersion, 2);
    assert.equal(parsed.page.frame, 'none'); // invalid enum degrades safely
    assert.equal(parsed.page.margin, 'generous'); // valid sibling preserved
    assert.equal(parsed.page.header.enabled, true);
    assert.equal(parsed.page.header.left, 'HI');
    assert.equal(parsed.page.header.right, '');

    assert.equal(parsed.blocks.length, 4);
    assert.equal(parsed.blocks[0].type, 'text');
    assert.equal((parsed.blocks[0] as { font: string }).font, 'serif');
    assert.equal((parsed.blocks[0] as { size: string }).size, 'md');

    assert.equal(parsed.blocks[1].type, 'spacer');
    assert.equal((parsed.blocks[1] as { heightPt: number }).heightPt, 240); // clamped

    // Unknown future block preserved intact
    assert.equal(parsed.blocks[2].id, 'future-img');
    assert.equal(parsed.blocks[2].type, 'image');
    assert.equal((parsed.blocks[2] as Record<string, unknown>).assetId, 'sha256-future');

    // Auto-generated id & normalized list items
    assert.equal(parsed.blocks[3].type, 'list');
    assert.ok(parsed.blocks[3].id.length > 0);
  });

  it('formats freeform datetime blocks across all 4 display modes and invalid fallback', () => {
    const hero = formatFreeformDateTime('2026-12-24', 'calendar-hero');
    assert.equal(hero.valid, true);
    assert.equal(hero.day, '24');
    assert.equal(hero.monthYear, 'DEC 2026');
    assert.equal(hero.weekdayEn, 'THURSDAY');
    assert.equal(hero.weekdayZh, '星期四');

    assert.equal(formatFreeformDateTime('2026-12-24', 'inline-date').inlineText, '2026.12.24');
    assert.equal(
      formatFreeformDateTime('2026-12-24', 'date-weekday').inlineText,
      '2026.12.24 · 星期四',
    );
    assert.equal(
      formatFreeformDateTime('2026-12-24 09:30', 'datetime').inlineText,
      '2026.12.24  09:30',
    );

    const fallback = formatFreeformDateTime('WINTER 2026', 'inline-date');
    assert.equal(fallback.valid, false);
    assert.equal(fallback.inlineText, 'WINTER 2026');
  });

  it('renders all 3 starter presets and rich 5-block composition cleanly across all 4 Kobo sizes', async () => {
    const fixedDate = new Date(2026, 11, 24, 9, 30);
    const datasets: Array<{ label: string; data: FreeformCardData }> = [
      ...FREEFORM_STARTER_PRESETS.map((p) => ({
        label: `preset:${p.id}`,
        data: p.createData(fixedDate),
      })),
      { label: 'rich-5-blocks', data: RICH_FREEFORM_DATA },
    ];

    for (const device of PREVIEW_DEVICES) {
      for (const ds of datasets) {
        const res = await ctx.renderEngine.render({
          templateId: 'freeform',
          data: ds.data as unknown as Record<string, unknown>,
          device,
          useCache: false,
        });

        assert.equal(
          res.meta.pages,
          1,
          `freeform ${ds.label} on ${device.name} should fit on 1 page`,
        );
        assert.equal(
          res.meta.overflow,
          false,
          `freeform ${ds.label} on ${device.name} should not overflow`,
        );

        const imgMeta = await sharp(res.pngBuffer).metadata();
        assert.equal(imgMeta.width, device.width);
        assert.equal(imgMeta.height, device.height);
        assert.equal(imgMeta.channels, 1);
      }
    }
  });

  it('renders all frame styles, margins, vertical alignments, divider styles, datetime modes, and unknown blocks without error', async () => {
    const frames: FreeformFrame[] = ['none', 'thin', 'double', 'corners', 'notched'];
    const margins: FreeformMargin[] = ['compact', 'normal', 'generous'];
    const vAligns: FreeformVerticalAlign[] = ['top', 'middle', 'bottom'];

    for (const frame of frames) {
      for (const margin of margins) {
        const verticalAlign = vAligns[(frames.indexOf(frame) + margins.indexOf(margin)) % 3];
        const res = await ctx.renderEngine.render({
          templateId: 'freeform',
          data: {
            schemaVersion: 1,
            page: {
              frame,
              margin,
              verticalAlign,
              header: { enabled: true, left: 'L', center: 'C', right: 'R', divider: true },
              footer: { enabled: true, left: 'FL', center: '', right: 'FR', divider: true },
            },
            blocks: [
              {
                id: 't1',
                type: 'text',
                content: `${frame} / ${margin} / ${verticalAlign}`,
                font: 'serif',
                weight: 'bold',
                size: 'md',
                tone: 'black',
                align: 'center',
              },
              { id: 'd1', type: 'divider', style: 'dashed', widthPct: 30, align: 'center' },
              { id: 'd2', type: 'divider', style: 'double', widthPct: 60, align: 'right' },
              { id: 'u1', type: 'future-callout', text: 'kept safely' },
            ],
          },
          device: clara2e,
          useCache: false,
        });

        assert.equal(res.meta.pages, 1, `${frame}/${margin}/${verticalAlign} should fit on 1 page`);
        assert.equal(res.meta.overflow, false);
      }
    }

    // Verify centered and right-aligned lists + calendar-hero variants
    const alignedRes = await ctx.renderEngine.render({
      templateId: 'freeform',
      data: {
        schemaVersion: 1,
        page: createFreeformPresetData('blank').page,
        blocks: [
          { id: 'dt-c', type: 'datetime', isoDate: '2026-12-24 14:00', display: 'calendar-hero', align: 'center' },
          { id: 'dt-r', type: 'datetime', isoDate: '2026-12-24', display: 'calendar-hero', align: 'right' },
          { id: 'dt-w', type: 'datetime', isoDate: '2026-12-24', display: 'date-weekday', align: 'center' },
          { id: 'dt-i', type: 'datetime', isoDate: '2026-12-24', display: 'inline-date', align: 'right' },
          {
            id: 'l-c',
            type: 'list',
            style: 'checkbox',
            font: 'serif',
            size: 'sm',
            align: 'center',
            items: [{ text: '置中勾選項目', checked: true }],
          },
          {
            id: 'l-r',
            type: 'list',
            style: 'bullet',
            font: 'sans',
            size: 'sm',
            align: 'right',
            items: [{ text: '靠右圓點項目' }],
          },
        ],
      },
      device: clara2e,
      useCache: false,
    });
    assert.equal(alignedRes.meta.pages, 1);
    assert.equal(alignedRes.meta.overflow, false);
  });

  it('detects single-page overflow accurately for long freeform stacks', async () => {
    const longBlocks = Array.from({ length: 18 }, (_, i) => ({
      id: `overflow-${i}`,
      type: 'text' as const,
      content: `第 ${i + 1} 段溢位測試文字：用來確認自由版型在積木累積超出單頁高度時，仍能準確回報 overflow=true 並保留第 1 頁預覽圖。`,
      font: 'serif' as const,
      weight: 'regular' as const,
      size: 'md' as const,
      tone: 'black' as const,
      align: 'left' as const,
    }));

    const res = await ctx.renderEngine.render({
      templateId: 'freeform',
      data: {
        schemaVersion: 1,
        page: createFreeformPresetData('blank').page,
        blocks: longBlocks,
      },
      device: clara2e,
      useCache: false,
    });

    assert.equal(res.meta.overflow, true);
    assert.ok(res.meta.pages >= 2);
    const meta = await sharp(res.pngBuffer).metadata();
    assert.equal(meta.width, clara2e.width);
    assert.equal(meta.height, clara2e.height);
  });

  it('exports freeform cards to Markdown, standalone HTML (with XSS escaping), and PDF', async () => {
    const card: CardRecord = {
      id: 'ff-export-1',
      kind: 'library',
      templateId: 'freeform',
      title: '自由版型測試卡',
      tags: ['自由版型'],
      data: {
        ...RICH_FREEFORM_DATA,
        blocks: [
          ...RICH_FREEFORM_DATA.blocks,
          { id: 'xss-blk', type: 'text', content: '<script>alert(1)</script>', font: 'sans', weight: 'regular', size: 'sm', tone: 'black', align: 'left' },
          { id: 'future-blk', type: 'future-barcode', value: '1234' },
        ],
      },
      notesMarkdown: '自由版型詳細備忘。',
      assetId: null,
      sourceNoteId: null,
      pinned: false,
      inDeck: false,
      deckOrder: 0,
      createdAt: '2026-12-24T00:00:00.000Z',
      updatedAt: '2026-12-24T00:00:00.000Z',
      lastPrintedAt: null,
    };

    const md = exportCardMarkdown(ctx, card).content;
    assert.ok(md.includes('template: "freeform"'));
    assert.ok(md.includes('STUDIO · PHASE 1 · 300 PPI'));
    assert.ok(md.includes('晨間手沖與閱讀計畫'));
    assert.ok(md.includes('*Morning Pour-Over & Slow Reading*'));
    assert.ok(md.includes('- [x] 溫杯與手沖衣索比亞日曬'));
    assert.ok(md.includes('- [ ] 閱讀《陰翳禮讚》第二節'));
    assert.ok(md.includes('1. 粉水比 1:15'));
    assert.ok(md.includes('<!-- unsupported freeform block: future-barcode -->'));
    assert.ok(md.includes('## 詳細筆記'));

    const html = exportCardHtml(ctx, card).content;
    assert.ok(html.includes('data-template="freeform"'));
    assert.ok(html.includes('freeform-canvas frame-double'));
    assert.ok(html.includes('晨間手沖與閱讀計畫'));
    assert.ok(html.includes('font-style:italic'));
    assert.ok(html.includes('UNSUPPORTED BLOCK · future-barcode'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

    const pdf = await ctx.renderEngine.renderPdf({
      templateId: 'freeform',
      data: RICH_FREEFORM_DATA as unknown as Record<string, unknown>,
      device: clara2e,
    });
    assert.equal(pdf.pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(pdf.meta.pages, 1);
    assert.equal(pdf.meta.overflow, false);
  });

  it('supports creating, previewing, and exporting freeform cards via REST API', async () => {
    const createRes = await app.request('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: 'freeform',
        useSample: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const { card } = (await createRes.json()) as { card: CardRecord };
    assert.equal(card.templateId, 'freeform');
    assert.equal(card.title, TEMPLATE_PLUGINS.freeform.meta.defaultTitle);

    const previewRes = await app.request('/api/render/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: 'freeform',
        deviceId: 'kobo-clara-2e',
        data: card.data,
      }),
    });
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.headers.get('X-Eink-Pages'), '1');
    assert.equal(previewRes.headers.get('X-Eink-Overflow'), 'false');

    const mdRes = await app.request(`/api/transfer/cards/${card.id}/export/markdown`);
    assert.equal(mdRes.status, 200);
    assert.ok((await mdRes.text()).includes('少即是多'));
  });

  it('renders FreeformEditor UI with presets, page settings, sortable blocks, unknown block notice, and add-block menu', () => {
    const html = renderToStaticMarkup(
      createElement(FreeformEditor, {
        data: {
          ...RICH_FREEFORM_DATA,
          blocks: [
            { id: 'future-only', type: 'future-widget', foo: 'bar' },
            ...RICH_FREEFORM_DATA.blocks,
          ],
        },
        setField: () => {},
        setFields: () => {},
      }),
    );

    assert.ok(html.includes('起始範本（快速起手）'));
    assert.ok(html.includes('空白畫布'));
    assert.ok(html.includes('極簡座右銘'));
    assert.ok(html.includes('極簡每日清單'));
    assert.ok(html.includes('頁面設定（紙面、框線、邊距、對齊與頁首頁尾）'));
    assert.ok(html.includes('積木清單'));
    assert.ok(html.includes('未知積木'));
    assert.ok(html.includes('future-widget'));
    assert.ok(html.includes('＋ 新增積木'));
    assert.ok(html.includes('分隔線'));
    assert.ok(html.includes('日期時間'));

    // Verify italic toggle is disabled for non-latin-serif fonts and enabled for latin-serif
    const serifHtml = renderToStaticMarkup(
      createElement(FreeformEditor, {
        data: {
          schemaVersion: 1,
          page: createFreeformPresetData('blank').page,
          blocks: [
            {
              id: 't-serif',
              type: 'text',
              content: '明體文字',
              font: 'serif',
              weight: 'regular',
              italic: false,
              size: 'md',
              tone: 'black',
              align: 'left',
            },
          ],
        },
        setField: () => {},
        setFields: () => {},
      }),
    );
    assert.ok(serifHtml.includes('字重／字樣'));
    assert.ok(serifHtml.includes('斜體僅適用於「西文襯線（EB Garamond）」'));
    assert.ok(serifHtml.includes('disabled=""'));

    const latinHtml = renderToStaticMarkup(
      createElement(FreeformEditor, {
        data: {
          schemaVersion: 1,
          page: createFreeformPresetData('blank').page,
          blocks: [
            {
              id: 't-latin',
              type: 'text',
              content: 'EB Garamond Italic',
              font: 'latin-serif',
              weight: 'regular',
              italic: true,
              size: 'sm',
              tone: 'secondary',
              align: 'center',
            },
          ],
        },
        setField: () => {},
        setFields: () => {},
      }),
    );
    assert.ok(latinHtml.includes('EB Garamond Italic（英文副標斜體）'));

    const darkHandwritingHtml = renderToStaticMarkup(
      createElement(FreeformEditor, {
        data: createFreeformPresetData('dark-slogan'),
        setField: () => {},
        setFields: () => {},
      }),
    );
    assert.ok(darkHandwritingHtml.includes('深墨反白'));
    assert.ok(darkHandwritingHtml.includes('反白明度'));
    assert.ok(darkHandwritingHtml.includes('手寫體僅提供單一自然筆觸'));
  });

  it('renders dark-slogan preset with dark paper background, handwriting blocks, and dark HTML theme class', async () => {
    const darkData = createFreeformPresetData('dark-slogan');
    assert.equal(darkData.page.theme, 'dark');

    const res = await ctx.renderEngine.render({
      templateId: 'freeform',
      data: darkData as unknown as Record<string, unknown>,
      device: clara2e,
      useCache: false,
    });
    assert.equal(res.meta.pages, 1);
    assert.equal(res.meta.overflow, false);

    // 檢驗左上角背景為深墨底（luma <= 32）
    const { data: corner } = await sharp(res.pngBuffer)
      .extract({ left: 8, top: 8, width: 16, height: 16 })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const avgCorner = corner.reduce((sum, v) => sum + v, 0) / corner.length;
    assert.ok(avgCorner <= 32, `Expected dark paper corner pixel <= 32, got ${avgCorner}`);

    // 檢驗深墨紙模式下實掃條碼與 QR Code 仍可渲染且不中斷
    const darkCodeRes = await ctx.renderEngine.render({
      templateId: 'freeform',
      data: {
        schemaVersion: 1,
        page: { ...darkData.page, frame: 'notched' },
        blocks: [
          {
            id: 'c1',
            type: 'callout',
            label: 'NOTE',
            content: '手寫引文測試',
            font: 'handwriting',
            size: 'md',
            align: 'left',
          },
          {
            id: 'b1',
            type: 'barcode',
            barcodeType: 'tw-carrier',
            value: '/ABC123+',
            caption: 'CARRIER',
            align: 'center',
          },
          {
            id: 'q1',
            type: 'qrcode',
            content: 'https://github.com/thomson1973/eink-board',
            caption: 'REPO',
            size: 'sm',
            ecLevel: 'M',
            align: 'center',
          },
        ],
      },
      device: clara2e,
      useCache: false,
    });
    assert.equal(darkCodeRes.meta.pages, 1);
    assert.equal(darkCodeRes.meta.overflow, false);

    const card = ctx.cardsRepo.create({
      kind: 'library',
      templateId: 'freeform',
      title: '深墨手寫標語',
      data: darkData as unknown as Record<string, unknown>,
    });
    const html = exportCardHtml(ctx, card).content;
    assert.ok(html.includes('freeform-canvas frame-thin theme-dark'));
    assert.ok(html.includes('freeform-text handwriting'));
  });
});
