/**
 * 卡片與圖片資產引用解析工具（前後端共用）。
 * 同時涵蓋單圖模板的頂層 `card.assetId` 與複合模板（如 `freeform`）`data.blocks` 中的圖片積木 `assetId`。
 */

export interface CardAssetExtractable {
  assetId?: string | null;
  data?: Record<string, unknown> | null;
}

function normalizeAssetId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * 擷取卡片所引用的所有不重複 `assetId`（依出現順序去重）。
 */
export function extractCardAssetIds(card: CardAssetExtractable): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const push = (raw: unknown) => {
    const id = normalizeAssetId(raw);
    if (!id || seen.has(id)) return;
    seen.add(id);
    result.push(id);
  };

  push(card.assetId);

  const data = card.data;
  if (data && typeof data === 'object' && Array.isArray(data.blocks)) {
    for (const rawBlock of data.blocks) {
      if (!rawBlock || typeof rawBlock !== 'object' || Array.isArray(rawBlock)) {
        continue;
      }
      const block = rawBlock as Record<string, unknown>;
      if (block.type === 'image') {
        push(block.assetId);
      }
    }
  }

  return result;
}

/**
 * 依資產 ID 映射表重新對應 `data.blocks` 中的圖片積木 `assetId`（不變動原始物件）。
 * 若 `idMap` 內無任何需要替換的項目，原樣回傳 `data`。
 */
export function remapCardDataAssetIds(
  data: Record<string, unknown>,
  idMap: ReadonlyMap<string, string>,
): Record<string, unknown> {
  if (!data || typeof data !== 'object' || !Array.isArray(data.blocks) || idMap.size === 0) {
    return data;
  }

  let changed = false;
  const nextBlocks = data.blocks.map((rawBlock) => {
    if (!rawBlock || typeof rawBlock !== 'object' || Array.isArray(rawBlock)) {
      return rawBlock;
    }
    const block = rawBlock as Record<string, unknown>;
    if (block.type !== 'image') return rawBlock;
    const currentId = normalizeAssetId(block.assetId);
    if (!currentId) return rawBlock;
    const mapped = idMap.get(currentId);
    if (!mapped || mapped === currentId) return rawBlock;
    changed = true;
    return { ...block, assetId: mapped };
  });

  if (!changed) return data;
  return { ...data, blocks: nextBlocks };
}
