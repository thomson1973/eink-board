import { performance } from 'node:perf_hooks';
import sharp from 'sharp';
import type { ImageCropPosition, ImageDitherStyle } from '../../shared/types.js';

/**
 * 1-bit Atkinson Error Diffusion（經典 Macintosh 電子紙點陣抖動）
 * 只擴散 6/8 (75%) 誤差，保留高對比、亮部純白與遠看立體感。
 */
export function atkinsonDither(
  grayPixels: Uint8Array,
  width: number,
  height: number,
  opts: { threshold?: number; whiteClip?: number } = {},
): Uint8Array {
  const { threshold = 128, whiteClip = 250 } = opts;
  const buf = new Float32Array(grayPixels.length);
  for (let i = 0; i < grayPixels.length; i++) {
    buf[i] = grayPixels[i];
  }

  const out = new Uint8Array(grayPixels.length);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (grayPixels[idx] >= whiteClip) {
        out[idx] = 255;
        continue;
      }

      const oldVal = buf[idx];
      const newVal = oldVal >= threshold ? 255 : 0;
      out[idx] = newVal;

      const err = (oldVal - newVal) / 8;
      if (err === 0) continue;

      if (x + 1 < width) buf[idx + 1] += err;
      if (x + 2 < width) buf[idx + 2] += err;
      if (y + 1 < height) {
        const nextRow = idx + width;
        if (x - 1 >= 0) buf[nextRow - 1] += err;
        buf[nextRow] += err;
        if (x + 1 < width) buf[nextRow + 1] += err;
      }
      if (y + 2 < height) {
        buf[idx + width * 2] += err;
      }
    }
  }

  return out;
}

/**
 * 16 階灰階（4-bit）Floyd-Steinberg 誤差擴散，對齊 Kobo Carta 原生 16 灰階。
 */
export function grayscaleDither(
  grayPixels: Uint8Array,
  width: number,
  height: number,
  levels = 16,
  whiteClip = 256,
): Uint8Array {
  const buf = new Float32Array(grayPixels.length);
  for (let i = 0; i < grayPixels.length; i++) {
    buf[i] = grayPixels[i];
  }

  const out = new Uint8Array(grayPixels.length);
  const step = 255 / (levels - 1);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (grayPixels[idx] >= whiteClip) {
        out[idx] = 255;
        continue;
      }

      const oldVal = Math.max(0, Math.min(255, buf[idx]));
      const quantized = Math.round(oldVal / step) * step;
      const newVal = Math.max(0, Math.min(255, Math.round(quantized)));
      out[idx] = newVal;

      const err = oldVal - newVal;
      if (err === 0) continue;

      if (x + 1 < width) buf[idx + 1] += (err * 7) / 16;
      if (y + 1 < height) {
        const nextRow = idx + width;
        if (x - 1 >= 0) buf[nextRow - 1] += (err * 3) / 16;
        buf[nextRow] += (err * 5) / 16;
        if (x + 1 < width) buf[nextRow + 1] += (err * 1) / 16;
      }
    }
  }

  return out;
}

export interface PrepareEinkImageOptions {
  width: number;
  height: number;
  mode?: ImageDitherStyle;
  position?: ImageCropPosition;
  dotScale?: number;
  normalize?: boolean;
  contrast?: number;
  brightness?: number;
  whiteClip?: number;
  sharpen?: boolean;
}

export interface PreparedEinkImage {
  buffer: Buffer;
  width: number;
  height: number;
  mode: ImageDitherStyle;
  stats: {
    preprocessMs: number;
    ditherMs: number;
    encodeMs: number;
    totalMs: number;
    bytes: number;
  };
}

export async function prepareEinkImage(
  input: string | Buffer,
  options: PrepareEinkImageOptions,
): Promise<PreparedEinkImage> {
  const {
    width,
    height,
    mode = 'atkinson',
    position = 'attention',
    dotScale = 1,
    normalize = false,
    contrast = 1.06,
    brightness = 0,
    whiteClip = 250,
    sharpen = true,
  } = options;

  const t0 = performance.now();
  const safeDotScale = dotScale >= 2 ? 2 : 1;
  const workWidth = Math.max(1, Math.round(width / safeDotScale));
  const workHeight = Math.max(1, Math.round(height / safeDotScale));

  let pipeline = sharp(input)
    .rotate()
    .flatten({ background: '#FFFFFF' })
    .resize(workWidth, workHeight, {
      fit: 'cover',
      position,
    })
    .toColourspace('b-w');

  if (normalize) {
    pipeline = pipeline.normalize({ lower: 1, upper: 99 });
  }

  if (contrast !== 1 || brightness !== 0) {
    const offset = Math.round(128 * (1 - contrast) + brightness);
    pipeline = pipeline.linear(contrast, offset);
  }

  if (sharpen) {
    pipeline = pipeline.sharpen({ sigma: 0.7, m1: 0.8, m2: 1.5 });
  }

  const { data: grayRaw, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  const tPreprocess = performance.now() - t0;

  const tDitherStart = performance.now();
  const dithered =
    mode === 'grayscale-16'
      ? grayscaleDither(grayRaw, info.width, info.height, 16, whiteClip < 255 ? whiteClip : 256)
      : atkinsonDither(grayRaw, info.width, info.height, { whiteClip });
  const tDither = performance.now() - tDitherStart;

  const tEncodeStart = performance.now();
  let encoder = sharp(dithered, {
    raw: {
      width: info.width,
      height: info.height,
      channels: 1,
    },
  });

  if (safeDotScale > 1) {
    encoder = encoder.resize(width, height, {
      kernel: sharp.kernel.nearest,
      fit: 'fill',
    });
  }

  // 記憶體中介檔使用 compressionLevel: 1（避免 1-bit 高頻網點 zlib level 9 耗時 ~470ms）
  const buffer = await encoder
    .toColourspace('b-w')
    .png({ compressionLevel: 1 })
    .toBuffer();
  const tEncode = performance.now() - tEncodeStart;

  return {
    buffer,
    width,
    height,
    mode,
    stats: {
      preprocessMs: tPreprocess,
      ditherMs: tDither,
      encodeMs: tEncode,
      totalMs: performance.now() - t0,
      bytes: buffer.length,
    },
  };
}
