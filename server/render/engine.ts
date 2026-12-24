import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { NodeCompiler, type NodeTypstDocument } from '@myriaddreamin/typst-ts-node-compiler';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import type { DeviceSpec, PdfRenderMeta, RenderMeta, TemplateId } from '../../shared/types.js';
import { PACKAGE_ROOT } from '../config/paths.js';
import { DEFAULT_DEVICE } from '../device/kobo-models.js';
import { getTemplatePlugin } from '../templates/registry.js';
import { prepareEinkImage } from './dither.js';
import type { FontManager } from './fonts.js';

export interface RenderRequest {
  templateId: TemplateId;
  data: Record<string, unknown>;
  device?: DeviceSpec;
  assetFilePath?: string | null;
  assetCacheKey?: string | null;
  useCache?: boolean;
}

export interface RenderResult {
  pngBuffer: Buffer;
  meta: RenderMeta;
}

export interface PdfRenderResult {
  pdfBuffer: Buffer;
  meta: PdfRenderMeta;
}

interface CompiledDocumentContext {
  doc: NodeTypstDocument;
  device: DeviceSpec;
  pages: number;
  overflow: boolean;
  ditherMs: number;
  resvgImageRendering: 0 | 1;
}

const MAX_CACHE_ENTRIES = 32;

export class RenderEngine {
  private compiler: NodeCompiler;
  private cache = new Map<string, { pngBuffer: Buffer; meta: Omit<RenderMeta, 'cached'> }>();
  private fontGeneration = 0;

  constructor(private readonly fontManager: FontManager) {
    this.compiler = this.createCompiler();
  }

  private createCompiler(): NodeCompiler {
    const fontPaths = this.fontManager.collectFontPaths();
    return NodeCompiler.create({
      workspace: PACKAGE_ROOT,
      fontArgs: fontPaths.length > 0 ? [{ fontPaths }] : undefined,
    });
  }

  reloadCompiler(): void {
    this.fontGeneration += 1;
    this.cache.clear();
    this.compiler = this.createCompiler();
  }

  clearCache(): void {
    this.cache.clear();
  }

  private async withCompiledDocument<T>(
    req: RenderRequest,
    parsedData: Record<string, unknown>,
    device: DeviceSpec,
    consume: (ctx: CompiledDocumentContext) => Promise<T> | T,
  ): Promise<T> {
    const plugin = getTemplatePlugin(req.templateId);
    let shadowFsPath: string | null = null;
    let ditherMs = 0;
    let resvgImageRendering: 0 | 1 = 0;
    let imageSlot = undefined;

    if (plugin.computeImageSlot) {
      imageSlot = plugin.computeImageSlot(device, parsedData);
      const sourcePath =
        req.assetFilePath && existsSync(req.assetFilePath)
          ? req.assetFilePath
          : imageSlot.defaultBundledPath;

      const prepared = await prepareEinkImage(sourcePath, {
        width: imageSlot.widthPx,
        height: imageSlot.heightPx,
        mode: imageSlot.mode,
        position: imageSlot.position,
        dotScale: imageSlot.dotScale,
        normalize: imageSlot.normalize,
        contrast: imageSlot.contrast,
        whiteClip: imageSlot.whiteClip,
        sharpen: imageSlot.sharpen,
      });

      ditherMs = prepared.stats.totalMs;
      resvgImageRendering = imageSlot.mode === 'atkinson' ? 1 : 0;
      shadowFsPath = join(PACKAGE_ROOT, imageSlot.virtualPath.replace(/^\/+/, ''));
      this.compiler.mapShadow(shadowFsPath, prepared.buffer);
    }

    const typstInput = plugin.buildTypstInput(device, parsedData, imageSlot);

    try {
      const compiled = this.compiler.compile({
        mainFilePath: plugin.typstFilePath,
        inputs: {
          data: JSON.stringify(typstInput),
        },
      });

      if (compiled.hasError() || !compiled.result) {
        const diag = compiled.takeDiagnostics();
        const details = diag ? JSON.stringify(diag) : 'Typst 編譯失敗';
        throw new Error(`模板 ${req.templateId} 編譯失敗：${details}`);
      }

      const doc = compiled.result;
      const pages = doc.numOfPages;
      const overflow = pages > 1;

      return await consume({
        doc,
        device,
        pages,
        overflow,
        ditherMs,
        resvgImageRendering,
      });
    } finally {
      if (shadowFsPath) {
        this.compiler.unmapShadow(shadowFsPath);
      }
    }
  }

  async render(req: RenderRequest): Promise<RenderResult> {
    const plugin = getTemplatePlugin(req.templateId);
    const device = req.device ?? DEFAULT_DEVICE;
    const parsedData = plugin.schema.parse(req.data ?? {}) as Record<string, unknown>;

    const cacheKey = createHash('sha256')
      .update(
        JSON.stringify({
          g: this.fontGeneration,
          t: req.templateId,
          d: device.id,
          w: device.width,
          h: device.height,
          p: device.ppi,
          data: parsedData,
          asset: req.assetCacheKey ?? req.assetFilePath ?? null,
        }),
      )
      .digest('hex');

    if (req.useCache !== false) {
      const hit = this.cache.get(cacheKey);
      if (hit) {
        // LRU refresh
        this.cache.delete(cacheKey);
        this.cache.set(cacheKey, hit);
        return {
          pngBuffer: hit.pngBuffer,
          meta: { ...hit.meta, cached: true },
        };
      }
    }

    const t0 = performance.now();

    return this.withCompiledDocument(req, parsedData, device, async ({
      doc,
      pages,
      overflow,
      ditherMs,
      resvgImageRendering,
    }) => {
      // 即使溢位也回傳第 1 頁預覽圖，方便使用者在 UI 看見超出邊界的現況並精簡文字
      const svg = this.compiler.plainSvg(doc);

      const resvg = new Resvg(svg, {
        background: '#FFFFFF',
        fitTo: {
          mode: 'width',
          value: device.width,
        },
        imageRendering: resvgImageRendering,
        font: {
          loadSystemFonts: false,
        },
      });
      const rawPng = resvg.render().asPng();

      // 若多頁，plainSvg 高度會是 N 倍，僅裁切頂部第 1 頁供預覽
      let sharpPipe = sharp(rawPng).flatten({ background: '#FFFFFF' });
      const rawMeta = await sharpPipe.metadata();
      if (overflow && rawMeta.height && rawMeta.height > device.height) {
        sharpPipe = sharpPipe.extract({
          left: 0,
          top: 0,
          width: Math.min(rawMeta.width ?? device.width, device.width),
          height: device.height,
        });
      }

      const pngBuffer = await sharpPipe
        .resize(device.width, device.height, {
          fit: 'contain',
          background: '#FFFFFF',
        })
        .toColourspace('b-w')
        .png({ compressionLevel: 6 })
        .toBuffer();

      const metaNoCache: Omit<RenderMeta, 'cached'> = {
        pages,
        overflow,
        width: device.width,
        height: device.height,
        renderMs: Math.round((performance.now() - t0) * 10) / 10,
        ditherMs: Math.round(ditherMs * 10) / 10,
        bytes: pngBuffer.length,
      };

      if (req.useCache !== false) {
        if (this.cache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = this.cache.keys().next().value;
          if (oldestKey) this.cache.delete(oldestKey);
        }
        this.cache.set(cacheKey, { pngBuffer, meta: metaNoCache });
      }

      return {
        pngBuffer,
        meta: { ...metaNoCache, cached: false },
      };
    });
  }

  /**
   * 直接利用內嵌 Typst 原生輸出零依賴向量 PDF（保留原汁活版排版與字型）。
   */
  async renderPdf(req: RenderRequest): Promise<PdfRenderResult> {
    const plugin = getTemplatePlugin(req.templateId);
    const device = req.device ?? DEFAULT_DEVICE;
    const parsedData = plugin.schema.parse(req.data ?? {}) as Record<string, unknown>;
    const t0 = performance.now();

    return this.withCompiledDocument(req, parsedData, device, ({ doc, pages, overflow, ditherMs }) => {
      const pdfBuffer = Buffer.from(this.compiler.pdf(doc));
      return {
        pdfBuffer,
        meta: {
          pages,
          overflow,
          width: device.width,
          height: device.height,
          renderMs: Math.round((performance.now() - t0) * 10) / 10,
          ditherMs: Math.round(ditherMs * 10) / 10,
          bytes: pdfBuffer.length,
        },
      };
    });
  }
}
