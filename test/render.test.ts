import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import type { TemplateId } from '../shared/types.js';
import { KOBO_MODELS_BY_CODE, PREVIEW_DEVICES } from '../server/device/kobo-models.js';
import { RenderEngine } from '../server/render/engine.js';
import { CURATED_FONTS, FontManager } from '../server/render/fonts.js';
import { TEMPLATE_PLUGINS } from '../server/templates/registry.js';

async function measureCenterBinaryPurity(pngBuffer: Buffer, width: number, height: number): Promise<number> {
  const cropW = Math.round(width * 0.5);
  const cropH = Math.round(height * 0.35);
  const left = Math.round((width - cropW) / 2);
  const top = Math.round(height * 0.22);
  const { data } = await sharp(pngBuffer)
    .extract({ left, top, width: cropW, height: cropH })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let binaryCount = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] === 0 || data[i] === 255) binaryCount++;
  }
  return (binaryCount / data.length) * 100;
}

describe('Typst E-Ink Render Engine', () => {
  let tmpFontsDir: string;
  let engine: RenderEngine;
  const clara2e = KOBO_MODELS_BY_CODE['386'];

  before(() => {
    tmpFontsDir = mkdtempSync(join(tmpdir(), 'eink-board-fonts-test-'));
    const fm = new FontManager(tmpFontsDir);
    engine = new RenderEngine(fm);
  });

  after(() => {
    rmSync(tmpFontsDir, { recursive: true, force: true });
  });

  it('renders all 7 calibrated templates cleanly on 1 page at Clara 2E 1072x1448 1ch grayscale', async () => {
    const ids: TemplateId[] = [
      'recipe-kitchen',
      'focus-card',
      'market-receipt',
      'gallery-poster',
      'botanical-poster',
      'reading-excerpt',
      'freeform',
    ];

    for (const id of ids) {
      const plugin = TEMPLATE_PLUGINS[id];
      const res = await engine.render({
        templateId: id,
        data: plugin.meta.defaultData,
        device: clara2e,
      });

      assert.equal(res.meta.pages, 1, `${id} should fit on 1 page`);
      assert.equal(res.meta.overflow, false, `${id} should not overflow`);

      const imgMeta = await sharp(res.pngBuffer).metadata();
      assert.equal(imgMeta.width, 1072, `${id} width`);
      assert.equal(imgMeta.height, 1448, `${id} height`);
      assert.equal(imgMeta.channels, 1, `${id} should be 1ch grayscale`);
    }
  });

  it('scales all 7 templates cleanly across Libra 7", Sage 8", and Elipsa 10.3" without overflow', async () => {
    const ids: TemplateId[] = [
      'recipe-kitchen',
      'focus-card',
      'market-receipt',
      'gallery-poster',
      'botanical-poster',
      'reading-excerpt',
      'freeform',
    ];
    const targetDevices = PREVIEW_DEVICES.filter((d) => d.id !== clara2e.id);
    assert.equal(targetDevices.length, 3, 'Expected Libra 2, Sage, and Elipsa 2E in PREVIEW_DEVICES');

    for (const device of targetDevices) {
      for (const id of ids) {
        const res = await engine.render({
          templateId: id,
          data: TEMPLATE_PLUGINS[id].meta.defaultData,
          device,
          useCache: false,
        });
        assert.equal(res.meta.pages, 1, `${id} on ${device.name} should fit on 1 page`);
        assert.equal(res.meta.overflow, false, `${id} on ${device.name} should not overflow`);
        assert.equal(res.meta.width, device.width, `${id} width on ${device.name}`);
        assert.equal(res.meta.height, device.height, `${id} height on ${device.name}`);

        const imgMeta = await sharp(res.pngBuffer).metadata();
        assert.equal(imgMeta.width, device.width, `${id} PNG width on ${device.name}`);
        assert.equal(imgMeta.height, device.height, `${id} PNG height on ${device.name}`);
        assert.equal(imgMeta.channels, 1, `${id} PNG channels on ${device.name}`);
      }
    }
  });

  it('detects single-page overflow accurately while still returning a 1st-page preview PNG', async () => {
    const base = TEMPLATE_PLUGINS['recipe-kitchen'].meta.defaultData;
    const res = await engine.render({
      templateId: 'recipe-kitchen',
      data: {
        ...base,
        steps: Array.from({ length: 12 }, (_, idx) => ({
          title: `超長溢位測試步驟 ${idx + 1}`,
          time: '10m',
          body: '這是一段故意拉長的步驟描述，驗證單頁溢位偵測能夠精準回報 overflow=true 且不崩潰。',
        })),
      },
      device: clara2e,
      useCache: false,
    });

    assert.equal(res.meta.overflow, true);
    assert.ok(res.meta.pages >= 2);
    const imgMeta = await sharp(res.pngBuffer).metadata();
    assert.equal(imgMeta.width, 1072);
    assert.equal(imgMeta.height, 1448);
  });

  it('maintains >= 99.9% 1-bit purity in Atkinson mode and switches cleanly to grayscale-16 without mapShadow cache bleed', async () => {
    const base = TEMPLATE_PLUGINS['gallery-poster'].meta.defaultData;

    const atkinsonRes = await engine.render({
      templateId: 'gallery-poster',
      data: { ...base, imageStyle: 'atkinson' },
      device: clara2e,
      useCache: false,
    });
    const purityAtkinson = await measureCenterBinaryPurity(atkinsonRes.pngBuffer, 1072, 1448);
    assert.ok(purityAtkinson >= 99.9, `Expected >=99.9% 1-bit purity, got ${purityAtkinson.toFixed(2)}%`);

    const grayRes = await engine.render({
      templateId: 'gallery-poster',
      data: { ...base, imageStyle: 'grayscale-16' },
      device: clara2e,
      useCache: false,
    });
    const purityGray = await measureCenterBinaryPurity(grayRes.pngBuffer, 1072, 1448);
    assert.ok(purityGray < 40, `Expected grayscale-16 to have rich midtones, got binary purity ${purityGray.toFixed(2)}%`);
  });

  it('renders all 7 templates cleanly with blank createEmptyData() and completely empty {}', async () => {
    const ids: TemplateId[] = [
      'recipe-kitchen',
      'focus-card',
      'market-receipt',
      'gallery-poster',
      'botanical-poster',
      'reading-excerpt',
      'freeform',
    ];

    for (const id of ids) {
      const plugin = TEMPLATE_PLUGINS[id];
      const emptyRes = await engine.render({
        templateId: id,
        data: plugin.createEmptyData(),
        device: clara2e,
        useCache: false,
      });
      assert.equal(emptyRes.meta.pages, 1, `${id} createEmptyData should fit on 1 page`);

      const bareRes = await engine.render({
        templateId: id,
        data: {},
        device: clara2e,
        useCache: false,
      });
      assert.equal(bareRes.meta.pages, 1, `${id} bare {} should fit on 1 page`);
    }
  });

  it('renders reading-excerpt cleanly across align, frameStyle, and quoteFont combinations', async () => {
    const base = TEMPLATE_PLUGINS['reading-excerpt'].meta.defaultData;
    for (const align of ['left', 'center'] as const) {
      for (const frameStyle of ['corners', 'notched', 'minimal'] as const) {
        for (const quoteFont of ['serif-bold', 'sans-medium', 'serif-regular'] as const) {
          const res = await engine.render({
            templateId: 'reading-excerpt',
            data: { ...base, align, frameStyle, quoteFont },
            device: clara2e,
            useCache: false,
          });
          assert.equal(
            res.meta.pages,
            1,
            `reading-excerpt ${align}/${frameStyle}/${quoteFont} should fit on 1 page`,
          );
          assert.equal(res.meta.overflow, false);
        }
      }
    }
  });

  it('renders market-receipt cleanly across all 4 barcode modes and invalid fallback with crisp binary scanlines', async () => {
    const base = TEMPLATE_PLUGINS['market-receipt'].meta.defaultData;
    const cases = [
      { barcodeType: 'decorative', barcodeLabel: '2026  1224  0001  EINK' },
      { barcodeType: 'tw-carrier', barcodeLabel: '/ABC123+' },
      { barcodeType: 'code128', barcodeLabel: '0912345678' },
      { barcodeType: 'none', barcodeLabel: '' },
      { barcodeType: 'tw-carrier', barcodeLabel: 'INVALID' },
    ];

    for (const c of cases) {
      for (const device of PREVIEW_DEVICES) {
        const res = await engine.render({
          templateId: 'market-receipt',
          data: { ...base, ...c },
          device,
          useCache: false,
        });
        assert.equal(
          res.meta.pages,
          1,
          `market-receipt (${c.barcodeType}/${c.barcodeLabel}) on ${device.name} should fit on 1 page`,
        );
        assert.equal(res.meta.overflow, false);
      }
    }

    // 驗證手機載具實掃條碼區為高純度純黑白像素（無抗鋸齒糊邊）
    const carrierRes = await engine.render({
      templateId: 'market-receipt',
      data: { ...base, barcodeType: 'tw-carrier', barcodeLabel: '/ABC123+', footerNote: '' },
      device: clara2e,
      useCache: false,
    });
    const { data, info } = await sharp(carrierRes.pngBuffer)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    // 在底部頁尾區搜尋含大量黑條轉換的條碼掃描線
    let barcodeRowsFound = 0;
    let totalBinaryPixels = 0;
    let totalSampledPixels = 0;
    for (let y = Math.floor(info.height * 0.8); y < info.height - 20; y++) {
      let transitions = 0;
      let prevDark = false;
      for (let x = 60; x < info.width - 60; x++) {
        const px = data[y * info.width + x];
        const dark = px < 128;
        if (dark !== prevDark) {
          transitions += 1;
          prevDark = dark;
        }
      }
      // 8 碼 Code 39（含起訖碼）共有 50 條黑條 = 100 次黑白邊界轉換
      if (transitions === 100) {
        barcodeRowsFound += 1;
        for (let x = 60; x < info.width - 60; x++) {
          const px = data[y * info.width + x];
          totalSampledPixels += 1;
          if (px === 0 || px === 255) {
            totalBinaryPixels += 1;
          }
        }
      }
    }

    assert.ok(
      barcodeRowsFound >= 100,
      `Expected >= 100 crisp scanlines with exactly 100 bar edges for 8-char Code 39, got ${barcodeRowsFound}`,
    );
    const binaryPurity = (totalBinaryPixels / totalSampledPixels) * 100;
    assert.equal(
      binaryPurity,
      100,
      `Expected 100% pure binary pixels on pixel-snapped barcode scanlines, got ${binaryPurity.toFixed(2)}%`,
    );
  });

  it('returns LRU cache hits on repeated identical renders', async () => {
    const data = TEMPLATE_PLUGINS['focus-card'].meta.defaultData;
    const first = await engine.render({ templateId: 'focus-card', data, device: clara2e });
    const second = await engine.render({ templateId: 'focus-card', data, device: clara2e });
    assert.equal(second.meta.cached, true);
    assert.equal(Buffer.compare(first.pngBuffer, second.pngBuffer), 0);
  });

  it('includes ChenYuluoyan 2.0 in CURATED_FONTS and renders botanical-poster & reading-excerpt in handwriting mode cleanly', async () => {
    const chenyu = CURATED_FONTS.find((f) => f.id === 'chenyuluoyan-2-thin');
    assert.ok(chenyu, 'Expected chenyuluoyan-2-thin in CURATED_FONTS');
    assert.equal(chenyu.filename, 'ChenYuluoyan-2.0-Thin.ttf');

    const botanicalRes = await engine.render({
      templateId: 'botanical-poster',
      data: {
        ...TEMPLATE_PLUGINS['botanical-poster'].meta.defaultData,
        quoteFont: 'handwriting',
      },
      device: clara2e,
      useCache: false,
    });
    assert.equal(botanicalRes.meta.pages, 1);
    assert.equal(botanicalRes.meta.overflow, false);

    const excerptRes = await engine.render({
      templateId: 'reading-excerpt',
      data: {
        ...TEMPLATE_PLUGINS['reading-excerpt'].meta.defaultData,
        quoteFont: 'handwriting',
      },
      device: clara2e,
      useCache: false,
    });
    assert.equal(excerptRes.meta.pages, 1);
    assert.equal(excerptRes.meta.overflow, false);
  });
});
