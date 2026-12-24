import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import type { CardRecord, TemplateId } from '../shared/types.js';
import { createApp } from '../server/app.js';
import { type AppContext, createAppContext } from '../server/context.js';
import { KOBO_MODELS_BY_CODE } from '../server/device/kobo-models.js';
import { TEMPLATE_PLUGINS } from '../server/templates/registry.js';
import {
  exportCardHtml,
  exportCardMarkdown,
  exportLibraryHtml,
  exportLibraryMarkdownZip,
  renderCardMarkdown,
} from '../server/transfer/human-export.js';

const ALL_TEMPLATES: TemplateId[] = [
  'recipe-kitchen',
  'focus-card',
  'market-receipt',
  'gallery-poster',
  'botanical-poster',
  'reading-excerpt',
  'freeform',
];

function countPdfPagesByTrailer(pdfBuffer: Buffer): number {
  const latin1 = pdfBuffer.toString('latin1');
  // Typst emits `/Type /Pages ... /Count N`
  const match = /\/Type\s*\/Pages[\s\S]{0,200}?\/Count\s+(\d+)/.exec(latin1);
  if (match?.[1]) {
    return Number.parseInt(match[1], 10);
  }
  const pageMatches = latin1.match(/\/Type\s*\/Page\b(?!s)/g);
  return pageMatches ? pageMatches.length : 0;
}

describe('M2-4 Human-Readable Export (Markdown / HTML / PDF)', () => {
  let tmpHome: string;
  let ctx: AppContext;
  let app: ReturnType<typeof createApp>;
  let cardsByTemplate: Map<TemplateId, CardRecord>;

  before(async () => {
    tmpHome = mkdtempSync(join(tmpdir(), 'eink-board-human-export-'));
    ctx = await createAppContext({
      homeDir: tmpHome,
      seed: true,
      startWatcher: false,
    });
    app = createApp(ctx);

    // 補齊第 6 款模板（reading-excerpt）卡片與一則書摘，讓 6 款模板全數覆蓋
    ctx.readingNotesRepo.upsertFromKobo('test-kobo', [
      {
        bookmarkId: 'bm-001',
        type: 'highlight',
        bookTitle: '陰翳禮讚',
        author: '谷崎潤一郎',
        chapterTitle: '第一章',
        chapterProgress: 42,
        quoteText: '美並不存在於物體之中，而存在於物體與物體之間所產生的陰翳波紋與明暗之中。',
        annotation: '非常適合做成電子紙書摘卡。',
        highlightedAt: '2026-12-23T08:00:00.000Z',
      },
      {
        bookmarkId: 'bm-002',
        type: 'note',
        bookTitle: '設計的心理學',
        author: 'Don Norman',
        chapterTitle: '日常事物的設計',
        chapterProgress: 18,
        quoteText: '好的設計是可視的，讓人一眼就能理解如何互動。',
        annotation: '印刷台 UI 的核心原則。',
        highlightedAt: '2026-12-24T09:00:00.000Z',
      },
    ]);

    const excerptPlugin = TEMPLATE_PLUGINS['reading-excerpt'];
    ctx.cardsRepo.create({
      kind: 'library',
      templateId: 'reading-excerpt',
      title: excerptPlugin.meta.defaultTitle,
      tags: ['設計美學', '日本文學'],
      data: excerptPlugin.meta.defaultData,
      notesMarkdown: '這段文字在無背光 Carta 1200 上讀起來特別平靜。',
      inDeck: true,
    });

    // 同分類同名卡片（驗證整庫 Markdown zip 檔名去重不覆蓋）
    const recipePlugin = TEMPLATE_PLUGINS['recipe-kitchen'];
    ctx.cardsRepo.create({
      kind: 'library',
      templateId: 'recipe-kitchen',
      title: recipePlugin.meta.defaultTitle,
      tags: ['變奏版'],
      data: {
        ...recipePlugin.meta.defaultData,
        cardNo: '015',
        tip: '第二份同名食譜的額外小提醒。',
      },
      notesMarkdown: '同名卡片測試筆記。',
    });

    // 補齊第 7 款模板（freeform）卡片
    const freeformPlugin = TEMPLATE_PLUGINS.freeform;
    ctx.cardsRepo.create({
      kind: 'library',
      templateId: 'freeform',
      title: freeformPlugin.meta.defaultTitle,
      tags: ['自由版型'],
      data: freeformPlugin.meta.defaultData,
      notesMarkdown: '自由版型卡片的額外長文筆記。',
    });

    cardsByTemplate = new Map<TemplateId, CardRecord>();
    for (const card of ctx.cardsRepo.list()) {
      if (!cardsByTemplate.has(card.templateId)) {
        cardsByTemplate.set(card.templateId, card);
      }
    }
    assert.equal(cardsByTemplate.size, 7, 'All 7 templates should be represented');
  });

  after(() => {
    ctx.close();
    rmSync(tmpHome, { recursive: true, force: true });
  });

  it('renders valid single-page vector PDFs for all 6 templates via RenderEngine.renderPdf()', async () => {
    const clara2e = KOBO_MODELS_BY_CODE['386'];

    for (const templateId of ALL_TEMPLATES) {
      const card = cardsByTemplate.get(templateId)!;
      const assetInfo = card.assetId ? ctx.assetsRepo.getStoragePath(card.assetId) : null;
      const res = await ctx.renderEngine.renderPdf({
        templateId,
        data: card.data,
        device: clara2e,
        assetFilePath: assetInfo?.path ?? null,
        assetCacheKey: card.assetId ?? null,
      });

      assert.equal(
        res.pdfBuffer.subarray(0, 5).toString('ascii'),
        '%PDF-',
        `${templateId} PDF should start with %PDF- header`,
      );
      assert.ok(
        res.pdfBuffer.toString('latin1').includes('%%EOF'),
        `${templateId} PDF should include %%EOF trailer`,
      );
      assert.equal(res.meta.pages, 1, `${templateId} PDF should be 1 page`);
      assert.equal(res.meta.overflow, false, `${templateId} PDF should not overflow`);
      assert.equal(res.meta.bytes, res.pdfBuffer.length);
      assert.equal(
        countPdfPagesByTrailer(res.pdfBuffer),
        1,
        `${templateId} PDF internal /Pages /Count should equal 1`,
      );
    }
  });

  it('reports multi-page PDF count accurately when a card overflows', async () => {
    const base = TEMPLATE_PLUGINS['recipe-kitchen'].meta.defaultData;
    const res = await ctx.renderEngine.renderPdf({
      templateId: 'recipe-kitchen',
      data: {
        ...base,
        steps: Array.from({ length: 12 }, (_, idx) => ({
          title: `多頁 PDF 測試步驟 ${idx + 1}`,
          time: '8m',
          body: '驗證 Typst 向量 PDF 在內容超出單頁時依然成功輸出所有頁面並正確回報頁數。',
        })),
      },
      device: KOBO_MODELS_BY_CODE['386'],
    });

    assert.equal(res.pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(res.meta.overflow, true);
    assert.ok(res.meta.pages >= 2);
    assert.equal(countPdfPagesByTrailer(res.pdfBuffer), res.meta.pages);
  });

  it('converts all 6 templates into structured Markdown with YAML frontmatter and notesMarkdown', () => {
    for (const templateId of ALL_TEMPLATES) {
      const card = cardsByTemplate.get(templateId)!;
      const exported = exportCardMarkdown(ctx, card);
      assert.ok(exported.filename.endsWith('.md'));
      assert.ok(exported.content.startsWith('---\n'), `${templateId} should start with YAML frontmatter`);
      assert.ok(exported.content.includes(`template: "${templateId}"`));
      assert.ok(exported.content.includes(`id: "${card.id}"`));
    }

    // 細部檢查每種模板結構
    const recipeMd = exportCardMarkdown(ctx, cardsByTemplate.get('recipe-kitchen')!).content;
    assert.ok(recipeMd.includes('## 食材'));
    assert.ok(recipeMd.includes('| 去骨雞腿肉 | 450g |'));
    assert.ok(recipeMd.includes('## 步驟'));
    assert.ok(recipeMd.includes('1. **煎脆雞皮**'));
    assert.ok(recipeMd.includes('## 詳細筆記'));

    const focusMd = exportCardMarkdown(ctx, cardsByTemplate.get('focus-card')!).content;
    assert.ok(focusMd.includes('## 今日任務'));
    assert.ok(focusMd.includes('- [x] ★ **完成 eink-board MVP 印刷台初版**'));
    assert.ok(focusMd.includes('- [ ] '));
    assert.ok(focusMd.includes('## 備忘'));

    const receiptMd = exportCardMarkdown(ctx, cardsByTemplate.get('market-receipt')!).content;
    assert.ok(receiptMd.includes('## 生鮮蔬果 · PRODUCE'));
    assert.ok(receiptMd.includes('- [ ] **黃洋蔥**（3 顆） — 挑飽滿硬實'));
    assert.ok(receiptMd.includes('> **採買提醒**：'));

    const galleryMd = renderCardMarkdown(cardsByTemplate.get('gallery-poster')!, {
      imageRelPath: '../assets/sample.jpg',
      imageFilename: 'sample.jpg',
    });
    assert.ok(galleryMd.includes('![冬日晨光與手沖器皿](../assets/sample.jpg)'));
    assert.ok(galleryMd.includes('EXHIBITION · NO. 07'));

    const botanicalMd = exportCardMarkdown(ctx, cardsByTemplate.get('botanical-poster')!).content;
    assert.ok(botanicalMd.includes('# 冬至 · WINTER SOLSTICE'));
    assert.ok(botanicalMd.includes('> 冬日愈短，愈要把光留在'));
    assert.ok(botanicalMd.includes('— 歲時記・茶花圖譜'));

    const excerptMd = exportCardMarkdown(ctx, cardsByTemplate.get('reading-excerpt')!).content;
    assert.ok(excerptMd.includes('《陰翳禮讚》'));
    assert.ok(excerptMd.includes('> 美並不存在於物體之中'));
    assert.ok(excerptMd.includes('## 個人筆記'));
    assert.ok(excerptMd.includes('## 詳細筆記'));
  });

  it('converts all 6 templates into standalone offline HTML with embedded images and XSS escaping', () => {
    for (const templateId of ALL_TEMPLATES) {
      const card = cardsByTemplate.get(templateId)!;
      const exported = exportCardHtml(ctx, card);
      assert.ok(exported.filename.endsWith('.html'));
      assert.ok(exported.content.startsWith('<!doctype html>'));
      assert.ok(exported.content.includes('<style>'));
      assert.ok(!exported.content.includes('https://'), `${templateId} HTML must not depend on external CDN`);
      assert.ok(!exported.content.includes('http://'), `${templateId} HTML must not depend on external URLs`);
      assert.ok(exported.content.includes(`data-template="${templateId}"`));
    }

    // 影像模板內嵌 base64 Data URI
    const galleryHtml = exportCardHtml(ctx, cardsByTemplate.get('gallery-poster')!).content;
    assert.ok(galleryHtml.includes('src="data:image/jpeg;base64,'));

    const botanicalHtml = exportCardHtml(ctx, cardsByTemplate.get('botanical-poster')!).content;
    assert.ok(botanicalHtml.includes('src="data:image/jpeg;base64,'));

    // XSS 防護驗證
    const maliciousCard: CardRecord = {
      ...cardsByTemplate.get('reading-excerpt')!,
      title: '<script>alert("xss")</script>',
      data: {
        ...cardsByTemplate.get('reading-excerpt')!.data,
        quote: '<img src=x onerror=alert(1)>',
      },
      notesMarkdown: '正常文字 <script>evil()</script> 與 **粗體**',
    };
    const safeHtml = exportCardHtml(ctx, maliciousCard).content;
    assert.ok(!safeHtml.includes('<script>alert'));
    assert.ok(!safeHtml.includes('<script>evil'));
    assert.ok(!safeHtml.includes('<img src=x'));
    assert.ok(safeHtml.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
    assert.ok(safeHtml.includes('<strong>粗體</strong>'));
  });

  it('exports whole-library Markdown zip organized by template folder with assets/ and reading notes', () => {
    const result = exportLibraryMarkdownZip(ctx, new Date('2026-12-24T02:30:00.000Z'));
    assert.equal(result.counts.cards, ctx.cardsRepo.count());
    assert.equal(result.counts.readingNotes, 2);
    assert.ok(result.counts.assets >= 2);
    assert.match(result.filename, /^eink-board-markdown-\d{8}-\d{6}\.zip$/);

    const unzipped = unzipSync(new Uint8Array(result.buffer));
    const paths = Object.keys(unzipped).sort();

    assert.ok(paths.includes('README.md'), 'Should include README.md index');
    const readme = strFromU8(unzipped['README.md']);
    assert.ok(readme.includes('Obsidian Vault'));
    assert.ok(readme.includes('焦糖洋蔥奶油燉雞'));
    assert.ok(readme.includes('閱讀書摘'));

    // 所有 7 種分類資料夾皆有檔案
    const expectedFolders = [
      '01-食譜/',
      '02-工作/',
      '03-採買便條/',
      '04-攝影海報/',
      '05-季節金句/',
      '06-活版書摘/',
      '07-自由版型/',
    ];
    for (const folder of expectedFolders) {
      const folderFiles = paths.filter((p) => p.startsWith(folder) && p.endsWith('.md'));
      assert.ok(folderFiles.length >= 1, `Expected at least 1 .md file in ${folder}`);
    }

    // 同名食譜卡應去重為 2 個獨立 .md 檔
    const recipeFiles = paths.filter((p) => p.startsWith('01-食譜/') && p.endsWith('.md'));
    assert.equal(recipeFiles.length, 2, 'Duplicate card titles should be disambiguated without overwrite');

    // 攝影海報 Markdown 內的 ../assets/... 相對路徑應對應到 zip 內的真實圖片檔
    const galleryMdPath = paths.find((p) => p.startsWith('04-攝影海報/') && p.endsWith('.md'))!;
    const galleryMd = strFromU8(unzipped[galleryMdPath]);
    const imgMatch = /!\[[^\]]*\]\(\.\.\/(assets\/[^)]+)\)/.exec(galleryMd);
    assert.ok(imgMatch?.[1], 'Gallery Markdown should embed relative ../assets/<file> image');
    const assetEntry = unzipped[decodeURIComponent(imgMatch[1])];
    assert.ok(assetEntry && assetEntry.length > 1000, 'Referenced asset should exist inside zip');

    // 書摘總表與依書分檔皆存在
    assert.ok(paths.includes('閱讀書摘/全部書摘.md'));
    const bookFiles = paths.filter(
      (p) => p.startsWith('閱讀書摘/') && p !== '閱讀書摘/全部書摘.md' && p.endsWith('.md'),
    );
    assert.equal(bookFiles.length, 2);
  });

  it('exports whole-library standalone offline HTML with TOC, all cards, embedded images, and reading notes', () => {
    const result = exportLibraryHtml(ctx, new Date('2026-12-24T02:30:00.000Z'));
    assert.equal(result.counts.cards, ctx.cardsRepo.count());
    assert.equal(result.counts.readingNotes, 2);
    assert.ok(result.counts.assets >= 2);
    assert.match(result.filename, /^eink-board-library-\d{8}-\d{6}\.html$/);

    assert.ok(result.html.startsWith('<!doctype html>'));
    assert.ok(result.html.includes('CONTENTS · 目錄'));
    assert.ok(result.html.includes('焦糖洋蔥奶油燉雞'));
    assert.ok(result.html.includes('冬日晨光與手沖器皿'));
    assert.ok(result.html.includes('閱讀書摘庫'));
    assert.ok(result.html.includes('《設計的心理學》'));
    assert.ok(result.html.includes('src="data:image/jpeg;base64,'));
    assert.ok(!result.html.includes('https://'));
  });

  it('serves single-card and whole-library human export endpoints via /api/transfer', async () => {
    const recipeCard = cardsByTemplate.get('recipe-kitchen')!;

    // 1. GET single-card Markdown
    const mdRes = await app.request(`/api/transfer/cards/${recipeCard.id}/export/markdown`);
    assert.equal(mdRes.status, 200);
    assert.ok(mdRes.headers.get('content-type')?.includes('text/markdown'));
    assert.ok(mdRes.headers.get('content-disposition')?.includes('attachment;'));
    const mdText = await mdRes.text();
    assert.ok(mdText.includes('焦糖洋蔥奶油燉雞'));

    // 2. GET single-card HTML
    const htmlRes = await app.request(`/api/transfer/cards/${recipeCard.id}/export/html`);
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.headers.get('content-type')?.includes('text/html'));
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes('<!doctype html>'));

    // 3. GET single-card PDF
    const pdfRes = await app.request(`/api/transfer/cards/${recipeCard.id}/export/pdf`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(pdfRes.headers.get('x-eink-pages'), '1');
    assert.equal(pdfRes.headers.get('x-eink-overflow'), 'false');
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    // 4. POST live draft export (unsaved editor changes reflected immediately)
    const draftPdfRes = await app.request('/api/transfer/export-card/markdown', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cardId: recipeCard.id,
        templateId: 'recipe-kitchen',
        title: '即時未存檔新食譜標題',
        data: { ...recipeCard.data, title: '即時未存檔新食譜標題' },
        notesMarkdown: '即時草稿筆記',
      }),
    });
    assert.equal(draftPdfRes.status, 200);
    const draftMd = await draftPdfRes.text();
    assert.ok(draftMd.includes('即時未存檔新食譜標題'));
    assert.ok(draftMd.includes('即時草稿筆記'));

    // 5. Invalid format & nonexistent card error handling
    const badFormat = await app.request(`/api/transfer/cards/${recipeCard.id}/export/docx`);
    assert.equal(badFormat.status, 400);
    const missingCard = await app.request('/api/transfer/cards/does-not-exist/export/pdf');
    assert.equal(missingCard.status, 404);

    // 6. GET whole-library Markdown zip
    const libZipRes = await app.request('/api/transfer/export-markdown');
    assert.equal(libZipRes.status, 200);
    assert.equal(libZipRes.headers.get('content-type'), 'application/zip');
    assert.equal(libZipRes.headers.get('x-eink-export-cards'), String(ctx.cardsRepo.count()));
    const libZip = unzipSync(new Uint8Array(await libZipRes.arrayBuffer()));
    assert.ok('README.md' in libZip);

    // 7. GET whole-library offline HTML
    const libHtmlRes = await app.request('/api/transfer/export-html');
    assert.equal(libHtmlRes.status, 200);
    assert.ok(libHtmlRes.headers.get('content-type')?.includes('text/html'));
    assert.equal(libHtmlRes.headers.get('x-eink-export-notes'), '2');
    const libHtml = await libHtmlRes.text();
    assert.ok(libHtml.includes('卡片與書摘合集'));
  });
});
