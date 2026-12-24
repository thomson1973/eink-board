import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FontFileStatus, FontPackStatus } from '../../shared/types.js';

export interface CuratedFontEntry {
  id: string;
  family: string;
  weight: string;
  filename: string;
  url: string;
}

/**
 * 策展開源字型包（全數 SIL OFL 免費商用開源）
 * - Noto Serif CJK TC（Regular / Bold）
 * - Noto Sans CJK TC（Regular / Medium / Bold）
 * - EB Garamond（Regular / Italic / Bold）
 * - IBM Plex Mono（Regular / Bold）
 * - ChenYuluoyan 2.0（辰宇落雁體 2.0 Thin 手寫體）
 */
export const CURATED_FONTS: CuratedFontEntry[] = [
  {
    id: 'noto-serif-tc-regular',
    family: 'Noto Serif CJK TC',
    weight: 'Regular',
    filename: 'NotoSerifCJKtc-Regular.otf',
    url: 'https://github.com/notofonts/noto-cjk/raw/main/Serif/OTF/TraditionalChinese/NotoSerifCJKtc-Regular.otf',
  },
  {
    id: 'noto-serif-tc-bold',
    family: 'Noto Serif CJK TC',
    weight: 'Bold',
    filename: 'NotoSerifCJKtc-Bold.otf',
    url: 'https://github.com/notofonts/noto-cjk/raw/main/Serif/OTF/TraditionalChinese/NotoSerifCJKtc-Bold.otf',
  },
  {
    id: 'noto-sans-tc-regular',
    family: 'Noto Sans CJK TC',
    weight: 'Regular',
    filename: 'NotoSansCJKtc-Regular.otf',
    url: 'https://github.com/notofonts/noto-cjk/raw/main/Sans/OTF/TraditionalChinese/NotoSansCJKtc-Regular.otf',
  },
  {
    id: 'noto-sans-tc-medium',
    family: 'Noto Sans CJK TC',
    weight: 'Medium',
    filename: 'NotoSansCJKtc-Medium.otf',
    url: 'https://github.com/notofonts/noto-cjk/raw/main/Sans/OTF/TraditionalChinese/NotoSansCJKtc-Medium.otf',
  },
  {
    id: 'noto-sans-tc-bold',
    family: 'Noto Sans CJK TC',
    weight: 'Bold',
    filename: 'NotoSansCJKtc-Bold.otf',
    url: 'https://github.com/notofonts/noto-cjk/raw/main/Sans/OTF/TraditionalChinese/NotoSansCJKtc-Bold.otf',
  },
  {
    id: 'eb-garamond-regular',
    family: 'EB Garamond',
    weight: 'Regular',
    filename: 'EBGaramond-Regular.otf',
    url: 'https://raw.githubusercontent.com/octaviopardo/EBGaramond12/master/fonts/otf/EBGaramond-Regular.otf',
  },
  {
    id: 'eb-garamond-italic',
    family: 'EB Garamond',
    weight: 'Italic',
    filename: 'EBGaramond-Italic.otf',
    url: 'https://raw.githubusercontent.com/octaviopardo/EBGaramond12/master/fonts/otf/EBGaramond-Italic.otf',
  },
  {
    id: 'eb-garamond-bold',
    family: 'EB Garamond',
    weight: 'Bold',
    filename: 'EBGaramond-Bold.otf',
    url: 'https://raw.githubusercontent.com/octaviopardo/EBGaramond12/master/fonts/otf/EBGaramond-Bold.otf',
  },
  {
    id: 'ibm-plex-mono-regular',
    family: 'IBM Plex Mono',
    weight: 'Regular',
    filename: 'IBMPlexMono-Regular.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/ibmplexmono/IBMPlexMono-Regular.ttf',
  },
  {
    id: 'ibm-plex-mono-bold',
    family: 'IBM Plex Mono',
    weight: 'Bold',
    filename: 'IBMPlexMono-Bold.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/ibmplexmono/IBMPlexMono-Bold.ttf',
  },
  {
    id: 'chenyuluoyan-2-thin',
    family: 'ChenYuluoyan 2.0',
    weight: 'Thin',
    filename: 'ChenYuluoyan-2.0-Thin.ttf',
    url: 'https://raw.githubusercontent.com/Chenyu-otf/chenyuluoyan_thin/main/ChenYuluoyan-2.0-Thin.ttf',
  },
];

function findMacOsAssetFontDirs(): string[] {
  const assetsRoot = '/System/Library/AssetsV2';
  const dirs: string[] = [];
  if (process.platform !== 'darwin' || !existsSync(assetsRoot)) return dirs;
  try {
    for (const group of readdirSync(assetsRoot)) {
      if (!group.startsWith('com_apple_MobileAsset_Font')) continue;
      const groupPath = join(assetsRoot, group);
      for (const entry of readdirSync(groupPath)) {
        const assetData = join(groupPath, entry, 'AssetData');
        if (existsSync(assetData)) {
          dirs.push(assetData);
        }
      }
    }
  } catch {
    // ignore permission errors
  }
  return dirs;
}

export class FontManager {
  private downloading = false;
  private progress = { completed: 0, total: CURATED_FONTS.length, currentFile: null as string | null };
  private lastError: string | null = null;
  private activePromise: Promise<FontPackStatus> | null = null;

  constructor(private readonly fontsDir: string) {
    mkdirSync(fontsDir, { recursive: true });
  }

  collectFontPaths(): string[] {
    const dirs: string[] = [];
    if (existsSync(this.fontsDir)) {
      dirs.push(this.fontsDir);
    }
    dirs.push(...findMacOsAssetFontDirs());
    return dirs;
  }

  getStatus(): FontPackStatus {
    const files: FontFileStatus[] = CURATED_FONTS.map((f) => {
      const fullPath = join(this.fontsDir, f.filename);
      let installed = false;
      let sizeBytes = 0;
      if (existsSync(fullPath)) {
        try {
          const st = statSync(fullPath);
          if (st.isFile() && st.size > 10_000) {
            installed = true;
            sizeBytes = st.size;
          }
        } catch {
          // ignore
        }
      }
      return {
        id: f.id,
        family: f.family,
        weight: f.weight,
        filename: f.filename,
        installed,
        sizeBytes,
      };
    });

    const installedCount = files.filter((f) => f.installed).length;
    const mode: FontPackStatus['mode'] =
      installedCount === files.length
        ? 'curated'
        : installedCount > 0
          ? 'partial'
          : 'system-fallback';

    return {
      mode,
      downloading: this.downloading,
      progress: { ...this.progress },
      error: this.lastError,
      fontsDir: this.fontsDir,
      files,
    };
  }

  async installCuratedFonts(onInstalled?: () => void): Promise<FontPackStatus> {
    if (this.activePromise) return this.activePromise;

    this.activePromise = (async () => {
      this.downloading = true;
      this.lastError = null;
      this.progress = { completed: 0, total: CURATED_FONTS.length, currentFile: null };

      try {
        mkdirSync(this.fontsDir, { recursive: true });
        let downloadedAny = false;

        for (let i = 0; i < CURATED_FONTS.length; i++) {
          const entry = CURATED_FONTS[i];
          const destPath = join(this.fontsDir, entry.filename);
          this.progress = { completed: i, total: CURATED_FONTS.length, currentFile: entry.filename };

          if (existsSync(destPath) && statSync(destPath).size > 10_000) {
            continue;
          }

          const res = await fetch(entry.url, {
            redirect: 'follow',
            signal: AbortSignal.timeout(45_000),
          });
          if (!res.ok) {
            throw new Error(`下載 ${entry.filename} 失敗（HTTP ${res.status}）`);
          }
          const arrayBuf = await res.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          if (buf.length < 10_000) {
            throw new Error(`下載 ${entry.filename} 檔案異常過小（${buf.length} B）`);
          }

          // 驗證 OTF/TTF magic bytes（防止下載到 HTML 錯誤頁）
          const magic = buf.subarray(0, 4).toString('ascii');
          const isValidFont =
            magic === 'OTTO' ||
            (buf[0] === 0x00 && buf[1] === 0x01 && buf[2] === 0x00 && buf[3] === 0x00) ||
            magic === 'ttcf';
          if (!isValidFont) {
            throw new Error(`${entry.filename} 檔案格式驗證失敗（非 OTF/TTF）`);
          }

          const tmpPath = `${destPath}.tmp.${createHash('sha256').update(buf).digest('hex').slice(0, 8)}`;
          writeFileSync(tmpPath, buf);
          renameSync(tmpPath, destPath);
          downloadedAny = true;
        }

        this.progress = { completed: CURATED_FONTS.length, total: CURATED_FONTS.length, currentFile: null };
        if (downloadedAny && onInstalled) {
          onInstalled();
        }
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        // 清理殘留暫存檔
        try {
          for (const name of readdirSync(this.fontsDir)) {
            if (name.includes('.tmp.')) {
              unlinkSync(join(this.fontsDir, name));
            }
          }
        } catch {
          // ignore
        }
      } finally {
        this.downloading = false;
        this.activePromise = null;
      }

      return this.getStatus();
    })();

    return this.activePromise;
  }
}
