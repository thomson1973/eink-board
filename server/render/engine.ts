import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { NodeCompiler, type NodeTypstDocument } from '@myriaddreamin/typst-ts-node-compiler';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import type { DeviceSpec, PdfRenderMeta, RenderMeta, TemplateId } from '../../shared/types.js';
import { PACKAGE_ROOT } from '../config/paths.js';
import { DEFAULT_DEVICE } from '../device/kobo-models.js';
import {
  getTemplatePlugin,
  type ImageSlotComputation,
  type ResolvedImageSlot,
  type ResolvedImageSlotStatus,
  type TemplatePlugin,
} from '../templates/registry.js';
import { prepareEinkImage } from './dither.js';
import type { FontManager } from './fonts.js';

export type AssetPathResolver = (assetId: string) => string | null;

export interface RenderEngineOptions {
  /** 預設資產實體路徑解析器（通常由 AppContext 注入 assetsRepo.getStoragePath） */
  resolveAssetPath?: AssetPathResolver;
  /** 整卡 PNG 渲染快取上限（預設 32） */
  maxRenderCacheEntries?: number;
  /** 單張圖片 dithering LRU 快取上限（預設 64） */
  maxDitherCacheEntries?: number;
}

export interface DitherCacheStats {
  size: number;
  maxEntries: number;
  hits: number;
  misses: number;
}

export interface RenderRequest {
  templateId: TemplateId;
  data: Record<string, unknown>;
  device?: DeviceSpec;
  assetFilePath?: string | null;
  assetCacheKey?: string | null;
  /** 多圖槽位依 assetId 覆寫實體檔案路徑（選填，便於無 DB 測試或自訂解析） */
  assetFilePaths?: Record<string, string | null>;
  /** 單次請求的資產路徑解析器覆寫（優先於建構子預設解析器） */
  resolveAssetPath?: AssetPathResolver;
  useCache?: boolean;
  /** 是否啟用單圖 dithering LRU 快取（預設同 useCache，可獨立指定） */
  useDitherCache?: boolean;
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

interface SlotPlan {
  slot: ImageSlotComputation;
  slotId: string;
  status: ResolvedImageSlotStatus;
  sourcePath: string | null;
  sourceAssetId: string | null;
  sourceCacheIdentity: string;
}

interface DitherCacheEntry {
  buffer: Buffer;
  assetId: string | null;
  sourcePath: string;
}

const DEFAULT_MAX_RENDER_CACHE_ENTRIES = 32;
const DEFAULT_MAX_DITHER_CACHE_ENTRIES = 64;

function getFileCacheIdentity(filePath: string): string {
  try {
    const st = statSync(filePath);
    return `file:${filePath}:${st.size}:${Math.trunc(st.mtimeMs)}`;
  } catch {
    return `file:${filePath}`;
  }
}

export class RenderEngine {
  private compiler: NodeCompiler;
  private cache = new Map<string, { pngBuffer: Buffer; meta: Omit<RenderMeta, 'cached'> }>();
  private ditherCache = new Map<string, DitherCacheEntry>();
  private ditherCacheHits = 0;
  private ditherCacheMisses = 0;
  private fontGeneration = 0;
  private readonly defaultAssetResolver?: AssetPathResolver;
  private readonly maxRenderCacheEntries: number;
  private readonly maxDitherCacheEntries: number;

  constructor(
    private readonly fontManager: FontManager,
    options: RenderEngineOptions | AssetPathResolver = {},
  ) {
    const opts: RenderEngineOptions =
      typeof options === 'function' ? { resolveAssetPath: options } : options;
    this.defaultAssetResolver = opts.resolveAssetPath;
    this.maxRenderCacheEntries = Math.max(1, opts.maxRenderCacheEntries ?? DEFAULT_MAX_RENDER_CACHE_ENTRIES);
    this.maxDitherCacheEntries = Math.max(1, opts.maxDitherCacheEntries ?? DEFAULT_MAX_DITHER_CACHE_ENTRIES);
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
    this.clearDitherCache();
  }

  clearDitherCache(): void {
    this.ditherCache.clear();
    this.ditherCacheHits = 0;
    this.ditherCacheMisses = 0;
  }

  /**
   * 刪除特定圖片資產時精準失效其單圖抖動快取與整卡預覽快取，保留其他圖片快取熱度。
   */
  invalidateAsset(assetId: string): void {
    this.cache.clear();
    for (const [key, entry] of this.ditherCache.entries()) {
      if (entry.assetId === assetId) {
        this.ditherCache.delete(key);
      }
    }
  }

  getDitherCacheStats(): DitherCacheStats {
    return {
      size: this.ditherCache.size,
      maxEntries: this.maxDitherCacheEntries,
      hits: this.ditherCacheHits,
      misses: this.ditherCacheMisses,
    };
  }

  private lookupAssetFilePath(req: RenderRequest, assetId: string): string | null {
    if (req.assetFilePaths && Object.prototype.hasOwnProperty.call(req.assetFilePaths, assetId)) {
      const candidate = req.assetFilePaths[assetId];
      return candidate && existsSync(candidate) ? candidate : null;
    }

    const fromReqResolver = req.resolveAssetPath?.(assetId);
    if (fromReqResolver && existsSync(fromReqResolver)) {
      return fromReqResolver;
    }

    const fromDefaultResolver = this.defaultAssetResolver?.(assetId);
    if (fromDefaultResolver && existsSync(fromDefaultResolver)) {
      return fromDefaultResolver;
    }

    return null;
  }

  private planImageSlots(
    plugin: TemplatePlugin,
    req: RenderRequest,
    parsedData: Record<string, unknown>,
    device: DeviceSpec,
  ): SlotPlan[] {
    const isMultiSlot = typeof plugin.computeImageSlots === 'function';
    const rawSlots: ImageSlotComputation[] = isMultiSlot
      ? plugin.computeImageSlots!(device, parsedData)
      : plugin.computeImageSlot
        ? [plugin.computeImageSlot(device, parsedData)]
        : [];

    return rawSlots.map((slot, index) => {
      const slotId = slot.slotId ?? (isMultiSlot ? `slot-${index}` : 'primary');

      // 1. 槽位明確指定了 assetId（如自由版型圖片積木）
      if (typeof slot.assetId === 'string' && slot.assetId.trim().length > 0) {
        const assetId = slot.assetId.trim();
        const resolvedFile = this.lookupAssetFilePath(req, assetId);
        if (resolvedFile) {
          return {
            slot,
            slotId,
            status: 'ready',
            sourcePath: resolvedFile,
            sourceAssetId: assetId,
            sourceCacheIdentity: `asset:${assetId}`,
          };
        }

        if (slot.allowMissing !== false && !slot.defaultBundledPath) {
          return {
            slot,
            slotId,
            status: 'missing',
            sourcePath: null,
            sourceAssetId: assetId,
            sourceCacheIdentity: `missing:${assetId}`,
          };
        }

        if (slot.defaultBundledPath && existsSync(slot.defaultBundledPath)) {
          return {
            slot,
            slotId,
            status: 'ready',
            sourcePath: slot.defaultBundledPath,
            sourceAssetId: null,
            sourceCacheIdentity: `bundled:${slot.defaultBundledPath}`,
          };
        }

        return {
          slot,
          slotId,
          status: 'missing',
          sourcePath: null,
          sourceAssetId: assetId,
          sourceCacheIdentity: `missing:${assetId}`,
        };
      }

      // 2. 傳統單圖模板（由 RenderRequest 頂層 assetFilePath / assetCacheKey 或內建範例圖提供）
      if (!isMultiSlot) {
        if (req.assetFilePath && existsSync(req.assetFilePath)) {
          const assetId = req.assetCacheKey ?? null;
          return {
            slot,
            slotId,
            status: 'ready',
            sourcePath: req.assetFilePath,
            sourceAssetId: assetId,
            sourceCacheIdentity: assetId ? `asset:${assetId}` : getFileCacheIdentity(req.assetFilePath),
          };
        }

        if (req.assetCacheKey) {
          const resolvedByKey = this.lookupAssetFilePath(req, req.assetCacheKey);
          if (resolvedByKey) {
            return {
              slot,
              slotId,
              status: 'ready',
              sourcePath: resolvedByKey,
              sourceAssetId: req.assetCacheKey,
              sourceCacheIdentity: `asset:${req.assetCacheKey}`,
            };
          }
        }

        if (slot.defaultBundledPath && existsSync(slot.defaultBundledPath)) {
          return {
            slot,
            slotId,
            status: 'ready',
            sourcePath: slot.defaultBundledPath,
            sourceAssetId: null,
            sourceCacheIdentity: `bundled:${slot.defaultBundledPath}`,
          };
        }

        return {
          slot,
          slotId,
          status: 'missing',
          sourcePath: null,
          sourceAssetId: req.assetCacheKey ?? null,
          sourceCacheIdentity: `missing:${req.assetCacheKey ?? 'primary'}`,
        };
      }

      // 3. 多圖槽位未指派 assetId（例如尚未選圖的空白圖片積木）
      if (slot.defaultBundledPath && existsSync(slot.defaultBundledPath)) {
        return {
          slot,
          slotId,
          status: 'ready',
          sourcePath: slot.defaultBundledPath,
          sourceAssetId: null,
          sourceCacheIdentity: `bundled:${slot.defaultBundledPath}`,
        };
      }

      return {
        slot,
        slotId,
        status: 'empty',
        sourcePath: null,
        sourceAssetId: null,
        sourceCacheIdentity: 'empty',
      };
    });
  }

  private buildDitherCacheKey(plan: SlotPlan): string {
    const { slot } = plan;
    return createHash('sha256')
      .update(
        JSON.stringify({
          source: plan.sourceCacheIdentity,
          width: slot.widthPx,
          height: slot.heightPx,
          mode: slot.mode,
          crop: slot.position,
          dotScale: slot.dotScale,
          normalize: slot.normalize,
          contrast: slot.contrast,
          whiteClip: slot.whiteClip,
          sharpen: slot.sharpen,
        }),
      )
      .digest('hex');
  }

  private async prepareSlotBuffer(
    plan: SlotPlan,
    useDitherCache: boolean,
  ): Promise<{ buffer: Buffer; ditherMs: number; cached: boolean }> {
    if (!plan.sourcePath) {
      throw new Error(`圖片槽位 ${plan.slotId} 缺少有效來源路徑`);
    }

    const ditherKey = this.buildDitherCacheKey(plan);
    if (useDitherCache) {
      const hit = this.ditherCache.get(ditherKey);
      if (hit) {
        // LRU refresh
        this.ditherCache.delete(ditherKey);
        this.ditherCache.set(ditherKey, hit);
        this.ditherCacheHits += 1;
        return { buffer: hit.buffer, ditherMs: 0, cached: true };
      }
      this.ditherCacheMisses += 1;
    }

    const { slot } = plan;
    const prepared = await prepareEinkImage(plan.sourcePath, {
      width: slot.widthPx,
      height: slot.heightPx,
      mode: slot.mode,
      position: slot.position,
      dotScale: slot.dotScale,
      normalize: slot.normalize,
      contrast: slot.contrast,
      whiteClip: slot.whiteClip,
      sharpen: slot.sharpen,
    });

    if (useDitherCache) {
      if (this.ditherCache.size >= this.maxDitherCacheEntries) {
        const oldestKey = this.ditherCache.keys().next().value;
        if (oldestKey) this.ditherCache.delete(oldestKey);
      }
      this.ditherCache.set(ditherKey, {
        buffer: prepared.buffer,
        assetId: plan.sourceAssetId,
        sourcePath: plan.sourcePath,
      });
    }

    return {
      buffer: prepared.buffer,
      ditherMs: prepared.stats.totalMs,
      cached: false,
    };
  }

  private async withCompiledDocument<T>(
    plugin: TemplatePlugin,
    req: RenderRequest,
    parsedData: Record<string, unknown>,
    device: DeviceSpec,
    slotPlans: SlotPlan[],
    useDitherCache: boolean,
    consume: (ctx: CompiledDocumentContext) => Promise<T> | T,
  ): Promise<T> {
    const mappedShadowPaths: string[] = [];
    const resolvedSlots: ResolvedImageSlot[] = [];
    let ditherMs = 0;
    let resvgImageRendering: 0 | 1 = 0;

    try {
      for (const plan of slotPlans) {
        if (plan.status !== 'ready' || !plan.sourcePath) {
          resolvedSlots.push({
            ...plan.slot,
            slotId: plan.slotId,
            status: plan.status,
            resolvedVirtualPath: null,
            ditherCached: false,
          });
          continue;
        }

        const prepared = await this.prepareSlotBuffer(plan, useDitherCache);
        ditherMs += prepared.ditherMs;
        if (plan.slot.mode === 'atkinson') {
          resvgImageRendering = 1;
        }

        const shadowFsPath = join(PACKAGE_ROOT, plan.slot.virtualPath.replace(/^\/+/, ''));
        this.compiler.mapShadow(shadowFsPath, prepared.buffer);
        mappedShadowPaths.push(shadowFsPath);

        resolvedSlots.push({
          ...plan.slot,
          slotId: plan.slotId,
          status: 'ready',
          resolvedVirtualPath: plan.slot.virtualPath,
          ditherCached: prepared.cached,
        });
      }

      const typstInput = plugin.buildTypstInput(
        device,
        parsedData,
        resolvedSlots[0],
        resolvedSlots,
      );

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
      for (const shadowPath of mappedShadowPaths) {
        try {
          this.compiler.unmapShadow(shadowPath);
        } catch {
          // ignore secondary unmap failure
        }
      }
    }
  }

  async render(req: RenderRequest): Promise<RenderResult> {
    const plugin = getTemplatePlugin(req.templateId);
    const device = req.device ?? DEFAULT_DEVICE;
    const parsedData = plugin.schema.parse(req.data ?? {}) as Record<string, unknown>;
    const slotPlans = this.planImageSlots(plugin, req, parsedData, device);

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
          slots: slotPlans.map((s) => ({
            id: s.slotId,
            status: s.status,
            src: s.sourceCacheIdentity,
          })),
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

    const useDitherCache = req.useDitherCache ?? req.useCache !== false;
    const t0 = performance.now();

    return this.withCompiledDocument(
      plugin,
      req,
      parsedData,
      device,
      slotPlans,
      useDitherCache,
      async ({ doc, pages, overflow, ditherMs, resvgImageRendering }) => {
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
          if (this.cache.size >= this.maxRenderCacheEntries) {
            const oldestKey = this.cache.keys().next().value;
            if (oldestKey) this.cache.delete(oldestKey);
          }
          this.cache.set(cacheKey, { pngBuffer, meta: metaNoCache });
        }

        return {
          pngBuffer,
          meta: { ...metaNoCache, cached: false },
        };
      },
    );
  }

  /**
   * 直接利用內嵌 Typst 原生輸出零依賴向量 PDF（保留原汁活版排版與字型）。
   */
  async renderPdf(req: RenderRequest): Promise<PdfRenderResult> {
    const plugin = getTemplatePlugin(req.templateId);
    const device = req.device ?? DEFAULT_DEVICE;
    const parsedData = plugin.schema.parse(req.data ?? {}) as Record<string, unknown>;
    const slotPlans = this.planImageSlots(plugin, req, parsedData, device);
    const useDitherCache = req.useDitherCache ?? req.useCache !== false;
    const t0 = performance.now();

    return this.withCompiledDocument(
      plugin,
      req,
      parsedData,
      device,
      slotPlans,
      useDitherCache,
      ({ doc, pages, overflow, ditherMs }) => {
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
      },
    );
  }
}
