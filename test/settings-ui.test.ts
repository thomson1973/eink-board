import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PREVIEW_DEVICES } from '../server/device/kobo-models.js';
import { formatBytes, formatDateTimeLabel } from '../shared/format.js';
import type { AppSettings, ArchivePreviewResult, StorageOverview } from '../shared/types.js';
import { EinkPreview } from '../web/src/components/EinkPreview.js';
import { SETTINGS_TABS, SettingsModal, type SettingsTab } from '../web/src/components/SettingsModal.js';
import { TopBar } from '../web/src/components/TopBar.js';

// tsx 預設採 classic JSX transform，需於測試環境注入全域 React
(globalThis as Record<string, unknown>).React = React;

const SAMPLE_SETTINGS: AppSettings = {
  defaultDeviceId: 'kobo-libra-2',
  ejectAfterDeploy: true,
  maxDbBackups: 10,
  notesDefaultAlign: 'left',
  notesDefaultFrame: 'corners',
  defaultBarcodeType: 'tw-carrier',
  defaultBarcodeValue: '/ABC123+',
};

const SAMPLE_STORAGE: StorageOverview = {
  homeDir: '/Users/tester/.eink-board',
  homeDirSource: 'default',
  dbPath: '/Users/tester/.eink-board/data.db',
  assetsDir: '/Users/tester/.eink-board/assets',
  fontsDir: '/Users/tester/.eink-board/fonts',
  backupsDir: '/Users/tester/.eink-board/backups',
  dbBackupsDir: '/Users/tester/.eink-board/backups/db',
  dbSizeBytes: 131072,
  dbWalSizeBytes: 4096,
  totalSizeBytes: 15_728_640,
  totalFileCount: 18,
  schemaVersion: 1,
  currentSchemaVersion: 1,
  counts: {
    cards: 12,
    assets: 4,
    readingNotes: 37,
    deployments: 6,
  },
  directories: [
    {
      key: 'assets',
      label: '圖片資產（assets）',
      path: '/Users/tester/.eink-board/assets',
      exists: true,
      fileCount: 4,
      sizeBytes: 2_097_152,
    },
    {
      key: 'fonts',
      label: '開源字型包（fonts）',
      path: '/Users/tester/.eink-board/fonts',
      exists: true,
      fileCount: 10,
      sizeBytes: 12_582_912,
    },
    {
      key: 'backups',
      label: '全部備份（backups，含裝置與 DB）',
      path: '/Users/tester/.eink-board/backups',
      exists: true,
      fileCount: 2,
      sizeBytes: 524_288,
    },
    {
      key: 'dbBackups',
      label: '資料庫自動備份（backups/db）',
      path: '/Users/tester/.eink-board/backups/db',
      exists: true,
      fileCount: 1,
      sizeBytes: 131_072,
    },
  ],
  dbBackups: [
    {
      filename: 'data-v1-20261224-093000-000.db',
      path: '/Users/tester/.eink-board/backups/db/data-v1-20261224-093000-000.db',
      version: 1,
      sizeBytes: 131_072,
      createdAt: '2026-12-24T01:30:00.000Z',
    },
  ],
};

function renderSettingsModal(
  initialTab: SettingsTab,
  overrides: Partial<Parameters<typeof SettingsModal>[0]> = {},
): string {
  return renderToStaticMarkup(
    createElement(SettingsModal, {
      open: true,
      initialTab,
      settings: SAMPLE_SETTINGS,
      devices: PREVIEW_DEVICES,
      storage: SAMPLE_STORAGE,
      onClose: () => {},
      onUpdateSettings: () => {},
      onRefreshStorage: () => {},
      onCreateBackup: () => {},
      onOpenNotesWorkspace: () => {},
      ...overrides,
    }),
  );
}

describe('Settings Formatters & UI Components', () => {
  it('formats byte sizes and ISO timestamps cleanly', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(1024), '1 KB');
    assert.equal(formatBytes(1536), '1.5 KB');
    assert.equal(formatBytes(2_097_152), '2 MB');
    assert.equal(formatBytes(131_072), '128 KB');
    assert.match(formatDateTimeLabel('2026-12-24T01:30:00.000Z'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it('renders the Settings button in TopBar', () => {
    const html = renderToStaticMarkup(
      createElement(TopBar, {
        workspace: 'studio',
        onWorkspaceChange: () => {},
        notesCount: 5,
        device: null,
        fontStatus: null,
        busyDeviceAction: false,
        onEject: () => {},
        onRestore: () => {},
        onInstallFonts: () => {},
        onOpenSettings: () => {},
      }),
    );

    assert.ok(html.includes('aria-label="開啟設定中心"'));
    assert.ok(html.includes('設定'));
  });

  it('renders empty markup when SettingsModal is closed', () => {
    const html = renderSettingsModal('general', { open: false });
    assert.equal(html, '');
  });

  it('renders General tab with all 4 navigation tabs and current settings', () => {
    const html = renderSettingsModal('general');
    assert.ok(html.includes('role="dialog"'));
    assert.ok(html.includes('設定中心'));
    for (const tab of SETTINGS_TABS) {
      assert.ok(html.includes(tab.label), `Expected tab label "${tab.label}"`);
    }
    assert.ok(html.includes('預設預覽機型（離線模式）'));
    assert.ok(html.includes('Kobo Libra 2'));
    assert.ok(html.includes('aria-checked="true"'));
    assert.ok(html.includes('資料庫自動備份保留上限'));
    assert.ok(html.includes('value="10"'));
    assert.ok(html.includes('採買便條預設條碼'));
    assert.ok(html.includes('手機載具'));
    assert.ok(html.includes('value="/ABC123+"'));
    assert.ok(html.includes('格式正確（台灣手機載具 · Code 39）'));
  });

  it('renders Storage tab with homeDir, EINK_BOARD_HOME note, directory sizes, and DB backup list', () => {
    const html = renderSettingsModal('storage');
    assert.ok(html.includes('/Users/tester/.eink-board'));
    assert.ok(html.includes('EINK_BOARD_HOME'));
    assert.ok(html.includes('Schema v1 / 最新 v1'));
    assert.ok(html.includes('128 KB'));
    assert.ok(html.includes('2 MB'));
    assert.ok(html.includes('12 MB'));
    assert.ok(html.includes('data-v1-20261224-093000-000.db'));
    assert.ok(html.includes('立即備份資料庫'));

    // 空備份狀態提示
    const emptyHtml = renderSettingsModal('storage', {
      storage: { ...SAMPLE_STORAGE, dbBackups: [] },
    });
    assert.ok(emptyHtml.includes('目前尚無資料庫備份檔'));
  });

  it('renders Transfer tab with active M2-3 archive controls, M2-4 human export controls, and diff preview', () => {
    const html = renderSettingsModal('transfer');
    assert.ok(html.includes('format v1 · 跨版本可攜'));
    assert.ok(html.includes('Obsidian / Notion / 離線閱讀'));
    assert.ok(html.includes('匯出完整封存檔（.zip）'));
    assert.ok(html.includes('匯入封存檔並預覽差異'));
    assert.ok(html.includes('匯出整庫 Markdown 合集（.zip）'));
    assert.ok(html.includes('匯出整庫離線 HTML（.html）'));
    assert.ok(html.includes('前往書摘庫'));

    const samplePreview: ArchivePreviewResult = {
      manifest: {
        formatVersion: 1,
        appVersion: '0.1.0',
        exportedAt: '2026-12-24T02:00:00.000Z',
        schemaVersion: 1,
        counts: { cards: 4, readingNotes: 3, assets: 2, settings: 5 },
      },
      options: {
        mode: 'merge',
        cardConflict: 'keep-newer',
        includeSettings: true,
      },
      warnings: ['測試提醒訊息'],
      currentCounts: { cards: 2, readingNotes: 1, assets: 1 },
      summary: {
        assets: { total: 2, create: 1, update: 0, skip: 1, conflict: 0, duplicate: 0 },
        readingNotes: { total: 3, create: 2, update: 0, skip: 1, conflict: 0, duplicate: 0 },
        cards: { total: 4, create: 2, update: 1, skip: 1, conflict: 1, duplicate: 0 },
        settings: {
          keys: ['defaultDeviceId', 'ejectAfterDeploy'],
          changedKeys: ['defaultDeviceId'],
          willApply: true,
        },
      },
      cardConflicts: [
        {
          id: 'card-conflict-1',
          title: '抹茶生乳捲（新版）',
          templateId: 'recipe-kitchen',
          incomingUpdatedAt: '2026-12-24T02:00:00.000Z',
          existingTitle: '抹茶生乳捲（舊版）',
          existingUpdatedAt: '2026-12-23T02:00:00.000Z',
          resolution: 'update',
          reason: '封存檔版本較新，將更新本機卡片',
        },
      ],
    };

    const previewHtml = renderSettingsModal('transfer', {
      initialArchivePreview: samplePreview,
    });
    assert.ok(previewHtml.includes('匯入差異預覽（Dry-Run）'));
    assert.ok(previewHtml.includes('安全合併（預設）'));
    assert.ok(previewHtml.includes('完整還原（取代現有資料）'));
    assert.ok(previewHtml.includes('卡片 ID 衝突處理策略'));
    assert.ok(previewHtml.includes('偵測到 1 張卡片 ID 衝突'));
    assert.ok(previewHtml.includes('抹茶生乳捲（新版）'));
    assert.ok(previewHtml.includes('測試提醒訊息'));
    assert.ok(previewHtml.includes('確認合併匯入'));
  });

  it('renders Sync tab reserved for v0.5.0 with disabled folder/frequency/conflict controls', () => {
    const html = renderSettingsModal('sync');
    assert.ok(html.includes('v0.5.0 規劃中'));
    assert.ok(html.includes('同步資料夾路徑'));
    assert.ok(html.includes('同步頻率'));
    assert.ok(html.includes('衝突處理策略'));
    assert.ok(html.includes('SQLite WAL'));
    assert.ok(html.includes('<fieldset disabled=""'));
  });

  it('renders EinkPreview export dropdown with PNG, PDF, Markdown, and HTML actions', () => {
    const html = renderToStaticMarkup(
      createElement(EinkPreview, {
        previewUrl: 'blob:http://localhost/sample',
        meta: {
          pages: 1,
          overflow: false,
          width: 1072,
          height: 1448,
          renderMs: 42,
          ditherMs: 12,
          bytes: 48_000,
          cached: false,
        },
        loading: false,
        error: null,
        devices: PREVIEW_DEVICES,
        selectedDeviceId: 'kobo-clara-2e',
        connectedDevice: null,
        onSelectDeviceId: () => {},
        ejectAfter: true,
        onEjectAfterChange: () => {},
        deploying: false,
        onDeploySingle: () => {},
        onDownloadPng: () => {},
        canExportCard: true,
        onExportCard: () => {},
        initialExportMenuOpen: true,
      }),
    );

    assert.ok(html.includes('aria-label="匯出此卡"'));
    assert.ok(html.includes('role="menu"'));
    assert.ok(html.includes('電子紙影像（PNG）'));
    assert.ok(html.includes('向量活版（PDF）'));
    assert.ok(html.includes('結構化 Markdown（.md）'));
    assert.ok(html.includes('單檔離線網頁（HTML）'));
    // 預覽舞台應使用安全置中（my-auto），避免 overflow-y-auto + justify-center 裁切機框頂部
    assert.ok(!html.includes('justify-center overflow-y-auto'));
    assert.ok(html.includes('my-auto flex w-full shrink-0 flex-col items-center'));
  });
});
