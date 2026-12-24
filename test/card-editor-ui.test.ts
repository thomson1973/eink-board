import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { listTemplateMetas } from '../server/templates/registry.js';
import type { AssetRecord, CardRecord, TemplateMeta } from '../shared/types.js';
import { CardEditor } from '../web/src/components/CardEditor.js';
import { TemplatePicker } from '../web/src/components/TemplatePicker.js';
import { AssetPickerPanel, TEMPLATE_EDITOR_MAP } from '../web/src/components/editors/index.js';

// tsx 預設採 classic JSX transform，需於測試環境注入全域 React
(globalThis as Record<string, unknown>).React = React;

const SAMPLE_ASSETS: AssetRecord[] = [
  {
    id: 'asset-photo-1',
    filename: 'kyoto-window.jpg',
    mimeType: 'image/jpeg',
    width: 1200,
    height: 1600,
    sizeBytes: 245_760,
    createdAt: '2026-12-24T00:00:00.000Z',
    url: '/api/assets/asset-photo-1/file',
  },
  {
    id: 'asset-botanical-2',
    filename: 'winter-branch.png',
    mimeType: 'image/png',
    width: 900,
    height: 1200,
    sizeBytes: 128_000,
    createdAt: '2026-12-24T00:05:00.000Z',
    url: '/api/assets/asset-botanical-2/file',
  },
];

function makeCard(template: TemplateMeta, overrides: Partial<CardRecord> = {}): CardRecord {
  return {
    id: `card-${template.id}`,
    kind: template.recommendedKind,
    templateId: template.id,
    title: template.defaultTitle,
    tags: [],
    data: structuredClone(template.defaultData),
    notesMarkdown: template.defaultNotesMarkdown ?? '',
    assetId: template.hasImage ? SAMPLE_ASSETS[0].id : null,
    sourceNoteId: null,
    pinned: false,
    inDeck: false,
    deckOrder: 0,
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:00.000Z',
    lastPrintedAt: null,
    ...overrides,
  };
}

describe('CardEditor Modular Refactor (M3-1)', () => {
  const templates = listTemplateMetas();

  it('registers a dedicated editor component for every built-in template', () => {
    for (const tpl of templates) {
      assert.equal(
        typeof TEMPLATE_EDITOR_MAP[tpl.id],
        'function',
        `Expected editor component for template "${tpl.id}"`,
      );
    }
  });

  it('renders CardEditor cleanly for all 7 templates with template-specific controls', () => {
    const expectedLabels: Record<string, string[]> = {
      'recipe-kitchen': ['料理名稱', '食材清單', '速查步驟', '底部重點提示（TIP）'],
      'focus-card': ['日期大數字', '今日主題意圖（INTENTION）', '核心焦點', '下方備忘'],
      'market-receipt': ['商店／清單抬頭', '採買分區', '底部提醒（MEMO）', '條碼文字'],
      'gallery-poster': [
        '影像資產與電子紙抖動風格',
        '點陣顆粒尺寸',
        '300 PPI 細點',
        '展覽徽章',
        '圖版編號（PLATE）',
      ],
      'botanical-poster': [
        '影像資產與電子紙抖動風格',
        '白底吸白無框融合',
        '節氣／主題章',
        '中文金句（支援換行）',
      ],
      'reading-excerpt': [
        '排版對齊',
        '邊角裝飾',
        '主文字體（書名維持細明體落款）',
        '劃線原文（QUOTE）',
        '書名（自動加上《》）',
      ],
      freeform: [
        '起始範本（快速起手）',
        '頁面設定（紙面、框線、邊距、對齊與頁首頁尾）',
        '積木清單',
        '＋ 新增積木',
      ],
    };

    const allCards = templates.map((tpl) => makeCard(tpl));

    for (const tpl of templates) {
      const card = allCards.find((c) => c.templateId === tpl.id)!;
      const html = renderToStaticMarkup(
        createElement(CardEditor, {
          card,
          cards: allCards,
          template: tpl,
          assets: SAMPLE_ASSETS,
          saving: false,
          onChangeCard: () => {},
          onUploadImage: async () => {},
          onDeleteAsset: async () => {},
        }),
      );

      const escapedSweetSpot = tpl.sweetSpot
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
      assert.ok(html.includes(tpl.name), `Expected template name for ${tpl.id}`);
      assert.ok(html.includes(escapedSweetSpot), `Expected sweetSpot for ${tpl.id}`);
      assert.ok(html.includes('完整詳細筆記（僅存於本機卡片庫，不印上電子紙）'));

      for (const label of expectedLabels[tpl.id]) {
        assert.ok(html.includes(label), `Expected "${label}" in ${tpl.id} editor`);
      }

      if (tpl.hasImage) {
        assert.ok(html.includes('kyoto-window.jpg'), `Expected asset thumbnail in ${tpl.id}`);
      } else {
        assert.ok(
          !html.includes('影像資產與電子紙抖動風格'),
          `Did not expect AssetPickerPanel in non-image template ${tpl.id}`,
        );
      }
    }
  });

  it('renders pinned, inDeck, saving, and expanded notesMarkdown states accurately', () => {
    const recipeTpl = templates.find((t) => t.id === 'recipe-kitchen')!;
    const card = makeCard(recipeTpl, {
      pinned: true,
      inDeck: true,
      notesMarkdown: '備註：配黑咖啡最好喝。',
    });

    const html = renderToStaticMarkup(
      createElement(CardEditor, {
        card,
        cards: [card],
        template: recipeTpl,
        assets: SAMPLE_ASSETS,
        saving: true,
        onChangeCard: () => {},
        onUploadImage: async () => {},
        onDeleteAsset: async () => {},
      }),
    );

    assert.ok(html.includes('儲存中...'));
    assert.ok(html.includes('已釘選'));
    assert.ok(html.includes('已在輪播組'));
    assert.ok(html.includes('備註：配黑咖啡最好喝。'));
  });

  it('renders AssetPickerPanel standalone with referencing-cards delete dialog and extension slot', () => {
    const galleryTpl = templates.find((t) => t.id === 'gallery-poster')!;
    const referencingCards: CardRecord[] = Array.from({ length: 6 }, (_, i) =>
      makeCard(galleryTpl, {
        id: `ref-card-${i + 1}`,
        title: `海報卡片 ${i + 1}`,
        assetId: SAMPLE_ASSETS[0].id,
      }),
    );

    const htmlWithRefs = renderToStaticMarkup(
      createElement(
        AssetPickerPanel,
        {
          selectedAssetId: SAMPLE_ASSETS[0].id,
          assets: SAMPLE_ASSETS,
          cards: referencingCards,
          currentCardId: 'ref-card-1',
          title: '圖片積木設定',
          dither: {
            imageStyle: 'grayscale-16',
            cropPosition: 'centre',
            contrast: 1.12,
            whiteClipEnabled: true,
            whiteClip: 240,
          },
          ditherVariant: 'white-clip',
          onChangeDither: () => {},
          onSelectAsset: () => {},
          onUploadImage: async () => {},
          onDeleteAsset: async () => {},
          initialConfirmDeleteAsset: SAMPLE_ASSETS[0],
        },
        createElement('div', { 'data-testid': 'freeform-extra' }, '圖片寬度比例'),
      ),
    );

    assert.ok(htmlWithRefs.includes('圖片積木設定'));
    assert.ok(htmlWithRefs.includes('對比度調整（1.12）'));
    assert.ok(htmlWithRefs.includes('白底吸白無框融合（門檻 240）'));
    assert.ok(htmlWithRefs.includes('圖片寬度比例'));
    assert.ok(htmlWithRefs.includes('role="dialog"'));
    assert.ok(htmlWithRefs.includes('確定要刪除這張圖片？'));
    assert.ok(htmlWithRefs.includes('目前有 6 張卡片正在使用此圖片'));
    assert.ok(htmlWithRefs.includes('海報卡片 1（目前編輯中）'));
    assert.ok(htmlWithRefs.includes('以及其他 1 張卡片'));

    // 未被任何卡片使用時的刪除確認提示
    const htmlUnused = renderToStaticMarkup(
      createElement(AssetPickerPanel, {
        selectedAssetId: null,
        assets: SAMPLE_ASSETS,
        cards: referencingCards,
        onSelectAsset: () => {},
        onUploadImage: async () => {},
        onDeleteAsset: async () => {},
        initialConfirmDeleteAsset: SAMPLE_ASSETS[1],
      }),
    );

    assert.ok(htmlUnused.includes('此圖片目前未被任何卡片使用'));
    assert.ok(!htmlUnused.includes('抖動風格（實機雙模式可選）'));

    // 自訂 getReferencingCards（預留供 M4-1/M4-2 多圖積木引用追蹤）
    const htmlCustomRefs = renderToStaticMarkup(
      createElement(AssetPickerPanel, {
        selectedAssetId: SAMPLE_ASSETS[1].id,
        assets: SAMPLE_ASSETS,
        cards: referencingCards,
        getReferencingCards: (asset, list) =>
          asset.id === SAMPLE_ASSETS[1].id ? list.slice(0, 2) : [],
        onSelectAsset: () => {},
        onUploadImage: async () => {},
        onDeleteAsset: async () => {},
        initialConfirmDeleteAsset: SAMPLE_ASSETS[1],
      }),
    );

    assert.ok(htmlCustomRefs.includes('目前有 2 張卡片正在使用此圖片'));
  });

  it('renders MarketReceiptEditor barcode controls, scannable validation feedback, and apply-default action', () => {
    const receiptTpl = templates.find((t) => t.id === 'market-receipt')!;

    // 1. 有效的手機載具 + 顯示實掃規格
    const validCard = makeCard(receiptTpl, {
      data: {
        ...receiptTpl.defaultData,
        barcodeType: 'tw-carrier',
        barcodeLabel: '/ABC123+',
      },
    });
    const htmlValid = renderToStaticMarkup(
      createElement(CardEditor, {
        card: validCard,
        cards: [validCard],
        template: receiptTpl,
        assets: SAMPLE_ASSETS,
        saving: false,
        defaultBarcode: { type: 'tw-carrier', value: '/XYZ987-' },
        onChangeCard: () => {},
        onUploadImage: async () => {},
        onDeleteAsset: async () => {},
      }),
    );
    assert.ok(htmlValid.includes('裝飾條碼'));
    assert.ok(htmlValid.includes('手機載具'));
    assert.ok(htmlValid.includes('通用條碼'));
    assert.ok(htmlValid.includes('隱藏條碼'));
    assert.ok(htmlValid.includes('已達實掃規格'));
    assert.ok(htmlValid.includes('Code 39'));
    assert.ok(htmlValid.includes('套用預設條碼'));

    // 2. 格式不符的手機載具 -> 顯示明確錯誤提示
    const invalidCard = makeCard(receiptTpl, {
      data: {
        ...receiptTpl.defaultData,
        barcodeType: 'tw-carrier',
        barcodeLabel: 'ABC123',
      },
    });
    const htmlInvalid = renderToStaticMarkup(
      createElement(CardEditor, {
        card: invalidCard,
        cards: [invalidCard],
        template: receiptTpl,
        assets: SAMPLE_ASSETS,
        saving: false,
        onChangeCard: () => {},
        onUploadImage: async () => {},
        onDeleteAsset: async () => {},
      }),
    );
    assert.ok(htmlInvalid.includes('手機載具須以「/」開頭'));
  });

  it('renders TemplatePicker modal with viewport max-height and contained vertical scroll for all 7 templates', () => {
    const html = renderToStaticMarkup(
      createElement(TemplatePicker, {
        open: true,
        templates,
        onSelect: () => {},
        onClose: () => {},
      }),
    );

    assert.ok(html.includes('role="dialog"'));
    assert.ok(html.includes('max-h-[min(90vh,780px)]'));
    assert.ok(html.includes('overflow-y-auto'));
    assert.ok(html.includes('overscroll-contain'));
    for (const tpl of templates) {
      assert.ok(html.includes(tpl.name), `Expected template "${tpl.name}" in TemplatePicker`);
    }
  });
});
