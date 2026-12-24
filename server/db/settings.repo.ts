import type { DatabaseSync } from 'node:sqlite';
import {
  BARCODE_TYPES,
  type AppSettings,
  type AppSettingsPatch,
  type BarcodeType,
  type ExcerptAlign,
  type ExcerptFrame,
} from '../../shared/types.js';
import { DEFAULT_DEVICE, KOBO_MODELS_BY_CODE } from '../device/kobo-models.js';
import { DEFAULT_MAX_DB_BACKUPS } from './database.js';

export const MIN_DB_BACKUPS = 1;
export const MAX_DB_BACKUPS = 50;
export const MAX_DEFAULT_BARCODE_VALUE_LEN = 128;

export const VALID_DEVICE_IDS = new Set(
  Object.values(KOBO_MODELS_BY_CODE).map((spec) => spec.id),
);

const VALID_EXCERPT_ALIGNS = new Set<ExcerptAlign>(['left', 'center']);
const VALID_EXCERPT_FRAMES = new Set<ExcerptFrame>(['corners', 'notched', 'minimal']);
const VALID_BARCODE_TYPES = new Set<BarcodeType>(BARCODE_TYPES);

export const DEFAULT_APP_SETTINGS: Readonly<AppSettings> = Object.freeze({
  defaultDeviceId: DEFAULT_DEVICE.id,
  ejectAfterDeploy: true,
  maxDbBackups: DEFAULT_MAX_DB_BACKUPS,
  notesDefaultAlign: 'left',
  notesDefaultFrame: 'corners',
  defaultBarcodeType: 'decorative',
  defaultBarcodeValue: '',
});

/**
 * 可攜偏好設定清單（不含本機硬體路徑、裝置序號或同步目錄），
 * 供 M2-3 封存匯出／匯入直接使用。
 */
export const PORTABLE_SETTING_KEYS: readonly (keyof AppSettings)[] = [
  'defaultDeviceId',
  'ejectAfterDeploy',
  'maxDbBackups',
  'notesDefaultAlign',
  'notesDefaultFrame',
  'defaultBarcodeType',
  'defaultBarcodeValue',
];

function parseJsonSafe(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function coerceSettingValue<K extends keyof AppSettings>(
  key: K,
  raw: unknown,
): AppSettings[K] | undefined {
  switch (key) {
    case 'defaultDeviceId':
      if (typeof raw === 'string' && VALID_DEVICE_IDS.has(raw)) {
        return raw as AppSettings[K];
      }
      return undefined;
    case 'ejectAfterDeploy':
      if (typeof raw === 'boolean') {
        return raw as AppSettings[K];
      }
      return undefined;
    case 'maxDbBackups':
      if (
        typeof raw === 'number' &&
        Number.isInteger(raw) &&
        raw >= MIN_DB_BACKUPS &&
        raw <= MAX_DB_BACKUPS
      ) {
        return raw as AppSettings[K];
      }
      return undefined;
    case 'notesDefaultAlign':
      if (typeof raw === 'string' && VALID_EXCERPT_ALIGNS.has(raw as ExcerptAlign)) {
        return raw as AppSettings[K];
      }
      return undefined;
    case 'notesDefaultFrame':
      if (typeof raw === 'string' && VALID_EXCERPT_FRAMES.has(raw as ExcerptFrame)) {
        return raw as AppSettings[K];
      }
      return undefined;
    case 'defaultBarcodeType':
      if (typeof raw === 'string' && VALID_BARCODE_TYPES.has(raw as BarcodeType)) {
        return raw as AppSettings[K];
      }
      return undefined;
    case 'defaultBarcodeValue':
      if (typeof raw === 'string' && raw.length <= MAX_DEFAULT_BARCODE_VALUE_LEN) {
        return raw.trim() as AppSettings[K];
      }
      return undefined;
    default:
      return undefined;
  }
}

export function sanitizePortableSettingsPatch(input: Record<string, unknown>): {
  patch: AppSettingsPatch;
  ignoredKeys: string[];
} {
  const patch: AppSettingsPatch = {};
  const ignoredKeys: string[] = [];
  const portableSet = new Set<string>(PORTABLE_SETTING_KEYS);

  for (const [key, rawValue] of Object.entries(input)) {
    if (!portableSet.has(key)) {
      ignoredKeys.push(key);
      continue;
    }
    const typedKey = key as keyof AppSettings;
    const coerced = coerceSettingValue(typedKey, rawValue);
    if (coerced === undefined) {
      ignoredKeys.push(key);
      continue;
    }
    (patch as Record<keyof AppSettings, unknown>)[typedKey] = coerced;
  }

  return { patch, ignoredKeys };
}

export class SettingsRepo {
  constructor(private readonly db: DatabaseSync) {}

  getAll(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;

    const result: AppSettings = { ...DEFAULT_APP_SETTINGS };
    const portableSet = new Set<string>(PORTABLE_SETTING_KEYS);

    for (const row of rows) {
      if (!portableSet.has(row.key)) continue;
      const parsed = parseJsonSafe(row.value);
      if (!parsed.ok) continue;

      const key = row.key as keyof AppSettings;
      const coerced = coerceSettingValue(key, parsed.value);
      if (coerced !== undefined) {
        (result as Record<keyof AppSettings, unknown>)[key] = coerced;
      }
    }

    return result;
  }

  update(patch: AppSettingsPatch, options: { useTransaction?: boolean } = {}): AppSettings {
    const entries: Array<[string, string]> = [];
    for (const key of PORTABLE_SETTING_KEYS) {
      if (!(key in patch) || patch[key] === undefined) continue;
      const coerced = coerceSettingValue(key, patch[key]);
      if (coerced === undefined) {
        throw new Error(`無效的設定值：${key}`);
      }
      entries.push([key, JSON.stringify(coerced)]);
    }

    if (entries.length > 0) {
      const stmt = this.db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      );
      const useTransaction = options.useTransaction !== false;
      if (useTransaction) {
        this.db.exec('BEGIN IMMEDIATE;');
      }
      try {
        for (const [k, v] of entries) {
          stmt.run(k, v);
        }
        if (useTransaction) {
          this.db.exec('COMMIT;');
        }
      } catch (err) {
        if (useTransaction) {
          try {
            this.db.exec('ROLLBACK;');
          } catch {
            // ignore secondary rollback failure
          }
        }
        throw err;
      }
    }

    return this.getAll();
  }

  /** 回傳可跨裝置匯出／匯入的可攜偏好設定（排除未來本機同步路徑等機器專屬欄位）。 */
  getPortableSettings(): AppSettings {
    return this.getAll();
  }

  getRaw<T = unknown>(key: string): T | undefined {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    if (!row) return undefined;
    const parsed = parseJsonSafe(row.value);
    return parsed.ok ? (parsed.value as T) : undefined;
  }

  setRaw(key: string, value: unknown): void {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, JSON.stringify(value));
  }

  deleteKey(key: string): boolean {
    const res = this.db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    return Number(res.changes) > 0;
  }

  listRaw(): Record<string, unknown> {
    const rows = this.db.prepare('SELECT key, value FROM settings ORDER BY key ASC').all() as Array<{
      key: string;
      value: string;
    }>;
    const out: Record<string, unknown> = {};
    for (const row of rows) {
      const parsed = parseJsonSafe(row.value);
      out[row.key] = parsed.ok ? parsed.value : row.value;
    }
    return out;
  }
}
