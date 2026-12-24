import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { TemplateId } from '../../shared/types.js';
import { BUNDLED_ASSETS_DIR } from '../config/paths.js';
import type { AssetsRepo } from './assets.repo.js';
import type { CardsRepo } from './cards.repo.js';
import { TEMPLATE_PLUGINS } from '../templates/registry.js';

/**
 * 首次啟動時自動寫入 5 張高質感範例卡片（含 2 張內建範例圖），
 * 讓使用者打開印刷台立刻體驗 5 種實體紙品模板與輪播組。
 */
export async function seedInitialDataIfEmpty(
  cardsRepo: CardsRepo,
  assetsRepo: AssetsRepo,
): Promise<void> {
  if (cardsRepo.count() > 0) return;

  const coffeePath = join(BUNDLED_ASSETS_DIR, 'sample-coffee-still-life.jpg');
  const camelliaPath = join(BUNDLED_ASSETS_DIR, 'sample-camellia-ink.jpg');

  const coffeeAsset = existsSync(coffeePath)
    ? await assetsRepo.importFile(coffeePath, 'sample-coffee-still-life.jpg')
    : null;
  const camelliaAsset = existsSync(camelliaPath)
    ? await assetsRepo.importFile(camelliaPath, 'sample-camellia-ink.jpg')
    : null;

  const seedPlan: Array<{
    templateId: TemplateId;
    kind: 'library' | 'memo';
    tags: string[];
    assetId: string | null;
    pinned: boolean;
    inDeck: boolean;
  }> = [
    {
      templateId: 'recipe-kitchen',
      kind: 'library',
      tags: ['法式家常', '燉菜', '週末料理'],
      assetId: null,
      pinned: false,
      inDeck: false,
    },
    {
      templateId: 'gallery-poster',
      kind: 'library',
      tags: ['攝影', '咖啡', '冬日'],
      assetId: coffeeAsset?.id ?? null,
      pinned: false,
      inDeck: true,
    },
    {
      templateId: 'botanical-poster',
      kind: 'library',
      tags: ['節氣', '茶花', '水墨'],
      assetId: camelliaAsset?.id ?? null,
      pinned: false,
      inDeck: true,
    },
    {
      templateId: 'focus-card',
      kind: 'memo',
      tags: ['今日焦點'],
      assetId: null,
      pinned: true,
      inDeck: false,
    },
    {
      templateId: 'market-receipt',
      kind: 'memo',
      tags: ['採買'],
      assetId: null,
      pinned: true,
      inDeck: false,
    },
  ];

  for (const item of seedPlan) {
    const plugin = TEMPLATE_PLUGINS[item.templateId];
    cardsRepo.create({
      kind: item.kind,
      templateId: item.templateId,
      title: plugin.meta.defaultTitle,
      tags: item.tags,
      data: plugin.meta.defaultData,
      notesMarkdown: plugin.meta.defaultNotesMarkdown ?? '',
      assetId: item.assetId,
      pinned: item.pinned,
      inDeck: item.inDeck,
    });
  }
}
