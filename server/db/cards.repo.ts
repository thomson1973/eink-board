import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { extractCardAssetIds } from '../../shared/card-assets.js';
import type { CardKind, CardRecord, TemplateId } from '../../shared/types.js';

interface CardRow {
  id: string;
  kind: CardKind;
  template_id: TemplateId;
  title: string;
  tags_json: string;
  data_json: string;
  notes_markdown: string;
  asset_id: string | null;
  source_note_id: string | null;
  pinned: number;
  in_deck: number;
  deck_order: number;
  created_at: string;
  updated_at: string;
  last_printed_at: string | null;
}

export interface CreateCardInput {
  kind: CardKind;
  templateId: TemplateId;
  title: string;
  tags?: string[];
  data: Record<string, unknown>;
  notesMarkdown?: string;
  assetId?: string | null;
  sourceNoteId?: string | null;
  pinned?: boolean;
  inDeck?: boolean;
}

export interface UpdateCardInput {
  kind?: CardKind;
  title?: string;
  tags?: string[];
  data?: Record<string, unknown>;
  notesMarkdown?: string;
  assetId?: string | null;
  pinned?: boolean;
  inDeck?: boolean;
  deckOrder?: number;
}

function rowToCard(row: CardRow): CardRecord {
  return {
    id: row.id,
    kind: row.kind,
    templateId: row.template_id,
    title: row.title,
    tags: JSON.parse(row.tags_json || '[]') as string[],
    data: JSON.parse(row.data_json || '{}') as Record<string, unknown>,
    notesMarkdown: row.notes_markdown ?? '',
    assetId: row.asset_id ?? null,
    sourceNoteId: row.source_note_id ?? null,
    pinned: row.pinned === 1,
    inDeck: row.in_deck === 1,
    deckOrder: row.deck_order ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastPrintedAt: row.last_printed_at ?? null,
  };
}

export class CardsRepo {
  constructor(private readonly db: DatabaseSync) {}

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM cards').get() as { cnt: number };
    return row.cnt;
  }

  list(filter?: {
    kind?: CardKind;
    templateId?: TemplateId;
    search?: string;
    pinned?: boolean;
    inDeck?: boolean;
  }): CardRecord[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter?.kind) {
      clauses.push('kind = ?');
      params.push(filter.kind);
    }
    if (filter?.templateId) {
      clauses.push('template_id = ?');
      params.push(filter.templateId);
    }
    if (filter?.pinned !== undefined) {
      clauses.push('pinned = ?');
      params.push(filter.pinned ? 1 : 0);
    }
    if (filter?.inDeck !== undefined) {
      clauses.push('in_deck = ?');
      params.push(filter.inDeck ? 1 : 0);
    }
    if (filter?.search && filter.search.trim()) {
      const q = `%${filter.search.trim()}%`;
      clauses.push('(title LIKE ? OR tags_json LIKE ? OR data_json LIKE ? OR notes_markdown LIKE ?)');
      params.push(q, q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const orderBy = filter?.inDeck ? 'ORDER BY deck_order ASC, updated_at DESC' : 'ORDER BY updated_at DESC';
    const rows = this.db
      .prepare(`SELECT * FROM cards ${where} ${orderBy}`)
      .all(...params) as unknown as CardRow[];

    return rows.map(rowToCard);
  }

  getById(id: string): CardRecord | null {
    const row = this.db
      .prepare('SELECT * FROM cards WHERE id = ?')
      .get(id) as unknown as CardRow | undefined;
    return row ? rowToCard(row) : null;
  }

  create(input: CreateCardInput): CardRecord {
    const id = randomUUID().slice(0, 12);
    const now = new Date().toISOString();
    const pinned = input.pinned ? 1 : 0;
    const inDeck = input.inDeck ? 1 : 0;
    const deckOrder = inDeck ? this.nextDeckOrder() : 0;
    const assetId = input.assetId ?? null;

    this.withSavepoint('sp_card_create', () => {
      this.db
        .prepare(
          `INSERT INTO cards
            (id, kind, template_id, title, tags_json, data_json, notes_markdown, asset_id, source_note_id, pinned, in_deck, deck_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.kind,
          input.templateId,
          input.title.trim() || '未命名卡片',
          JSON.stringify(input.tags ?? []),
          JSON.stringify(input.data),
          input.notesMarkdown ?? '',
          assetId,
          input.sourceNoteId ?? null,
          pinned,
          inDeck,
          deckOrder,
          now,
          now,
        );

      this.syncCardAssets(id, extractCardAssetIds({ assetId, data: input.data }));
    });

    return this.getById(id)!;
  }

  update(id: string, patch: UpdateCardInput): CardRecord | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextPinned = patch.pinned !== undefined ? patch.pinned : existing.pinned;
    const nextInDeck = patch.inDeck !== undefined ? patch.inDeck : existing.inDeck;
    let nextDeckOrder = patch.deckOrder !== undefined ? patch.deckOrder : existing.deckOrder;
    if (patch.inDeck === true && !existing.inDeck && patch.deckOrder === undefined) {
      nextDeckOrder = this.nextDeckOrder();
    }
    const nextData = patch.data ?? existing.data;
    const nextAssetId = patch.assetId !== undefined ? patch.assetId : existing.assetId;

    this.withSavepoint('sp_card_update', () => {
      this.db
        .prepare(
          `UPDATE cards
           SET kind = ?, title = ?, tags_json = ?, data_json = ?, notes_markdown = ?,
               asset_id = ?, pinned = ?, in_deck = ?, deck_order = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          patch.kind ?? existing.kind,
          (patch.title ?? existing.title).trim() || '未命名卡片',
          JSON.stringify(patch.tags ?? existing.tags),
          JSON.stringify(nextData),
          patch.notesMarkdown !== undefined ? patch.notesMarkdown : existing.notesMarkdown,
          nextAssetId,
          nextPinned ? 1 : 0,
          nextInDeck ? 1 : 0,
          nextDeckOrder,
          now,
          id,
        );

      this.syncCardAssets(id, extractCardAssetIds({ assetId: nextAssetId, data: nextData }));
    });

    return this.getById(id);
  }

  getAssetIds(cardId: string): string[] {
    const rows = this.db
      .prepare('SELECT asset_id FROM card_assets WHERE card_id = ? ORDER BY asset_id ASC')
      .all(cardId) as Array<{ asset_id: string }>;
    return rows.map((r) => r.asset_id);
  }

  promoteToLibrary(id: string): CardRecord | null {
    return this.update(id, { kind: 'library' });
  }

  reorderDeck(cardIds: string[]): CardRecord[] {
    const stmt = this.db.prepare('UPDATE cards SET in_deck = 1, deck_order = ? WHERE id = ?');
    cardIds.forEach((id, idx) => {
      stmt.run(idx + 1, id);
    });
    return this.list({ inDeck: true });
  }

  markPrinted(cardIds: string[]): void {
    const now = new Date().toISOString();
    const stmt = this.db.prepare('UPDATE cards SET last_printed_at = ? WHERE id = ?');
    for (const id of cardIds) {
      stmt.run(now, id);
    }
  }

  delete(id: string): boolean {
    const res = this.db.prepare('DELETE FROM cards WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  private syncCardAssets(cardId: string, assetIds: readonly string[]): void {
    this.db.prepare('DELETE FROM card_assets WHERE card_id = ?').run(cardId);
    if (assetIds.length === 0) return;

    // 僅寫入目前存在於 assets 表的關聯，避免已刪資產殘留於自由版型 data_json 時觸發外鍵錯誤
    const insertStmt = this.db.prepare(
      `INSERT OR IGNORE INTO card_assets (card_id, asset_id)
       SELECT ?, id FROM assets WHERE id = ?`,
    );
    for (const assetId of assetIds) {
      insertStmt.run(cardId, assetId);
    }
  }

  private withSavepoint<T>(name: string, fn: () => T): T {
    this.db.exec(`SAVEPOINT ${name};`);
    try {
      const result = fn();
      this.db.exec(`RELEASE SAVEPOINT ${name};`);
      return result;
    } catch (err) {
      try {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${name};`);
        this.db.exec(`RELEASE SAVEPOINT ${name};`);
      } catch {
        // ignore secondary rollback failure
      }
      throw err;
    }
  }

  private nextDeckOrder(): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(deck_order), 0) as maxOrder FROM cards WHERE in_deck = 1')
      .get() as { maxOrder: number };
    return (row.maxOrder ?? 0) + 1;
  }
}
