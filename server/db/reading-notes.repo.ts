import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ReadingNoteBookSummary,
  ReadingNoteRecord,
  ReadingNoteType,
} from '../../shared/types.js';

interface ReadingNoteRow {
  id: string;
  source: 'kobo' | 'manual';
  source_id: string | null;
  source_device_key: string | null;
  type: ReadingNoteType;
  book_title: string;
  author: string;
  chapter_title: string;
  chapter_progress: number | null;
  quote_text: string;
  annotation: string;
  tags_json: string;
  starred: number;
  highlighted_at: string;
  imported_at: string;
  updated_at: string;
  linked_card_count?: number;
}

export interface KoboImportedBookmarkInput {
  bookmarkId: string;
  type: ReadingNoteType;
  bookTitle: string;
  author: string;
  chapterTitle: string;
  chapterProgress: number | null;
  quoteText: string;
  annotation: string;
  highlightedAt: string;
}

export interface UpdateReadingNoteInput {
  bookTitle?: string;
  author?: string;
  chapterTitle?: string;
  quoteText?: string;
  annotation?: string;
  tags?: string[];
  starred?: boolean;
}

export interface ReadingNoteFilter {
  bookTitle?: string;
  type?: ReadingNoteType;
  starred?: boolean;
  search?: string;
}

function rowToReadingNote(row: ReadingNoteRow): ReadingNoteRecord {
  return {
    id: row.id,
    source: row.source,
    sourceId: row.source_id ?? null,
    sourceDeviceKey: row.source_device_key ?? null,
    type: row.type,
    bookTitle: row.book_title ?? '',
    author: row.author ?? '',
    chapterTitle: row.chapter_title ?? '',
    chapterProgress: row.chapter_progress ?? null,
    quoteText: row.quote_text ?? '',
    annotation: row.annotation ?? '',
    tags: JSON.parse(row.tags_json || '[]') as string[],
    starred: row.starred === 1,
    highlightedAt: row.highlighted_at,
    importedAt: row.imported_at,
    updatedAt: row.updated_at,
    linkedCardCount: Number(row.linked_card_count ?? 0),
  };
}

export class ReadingNotesRepo {
  constructor(private readonly db: DatabaseSync) {}

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM reading_notes').get() as { cnt: number };
    return row.cnt;
  }

  list(filter?: ReadingNoteFilter): ReadingNoteRecord[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter?.bookTitle && filter.bookTitle.trim()) {
      clauses.push('rn.book_title = ?');
      params.push(filter.bookTitle.trim());
    }
    if (filter?.type) {
      clauses.push('rn.type = ?');
      params.push(filter.type);
    }
    if (filter?.starred !== undefined) {
      clauses.push('rn.starred = ?');
      params.push(filter.starred ? 1 : 0);
    }
    if (filter?.search && filter.search.trim()) {
      const q = `%${filter.search.trim()}%`;
      clauses.push(
        '(rn.book_title LIKE ? OR rn.author LIKE ? OR rn.quote_text LIKE ? OR rn.annotation LIKE ? OR rn.tags_json LIKE ?)',
      );
      params.push(q, q, q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT rn.*,
                (SELECT COUNT(*) FROM cards c WHERE c.source_note_id = rn.id) AS linked_card_count
         FROM reading_notes rn
         ${where}
         ORDER BY rn.highlighted_at DESC, rn.imported_at DESC`,
      )
      .all(...params) as unknown as ReadingNoteRow[];

    return rows.map(rowToReadingNote);
  }

  listBooks(): ReadingNoteBookSummary[] {
    const rows = this.db
      .prepare(
        `SELECT book_title,
                MAX(author) AS author,
                COUNT(*) AS cnt,
                MAX(highlighted_at) AS latest_at
         FROM reading_notes
         GROUP BY book_title
         ORDER BY latest_at DESC`,
      )
      .all() as Array<{ book_title: string; author: string; cnt: number; latest_at: string }>;

    return rows.map((r) => ({
      bookTitle: r.book_title || '未命名書籍',
      author: r.author || '',
      count: Number(r.cnt),
      latestAt: r.latest_at,
    }));
  }

  getById(id: string): ReadingNoteRecord | null {
    const row = this.db
      .prepare(
        `SELECT rn.*,
                (SELECT COUNT(*) FROM cards c WHERE c.source_note_id = rn.id) AS linked_card_count
         FROM reading_notes rn
         WHERE rn.id = ?`,
      )
      .get(id) as unknown as ReadingNoteRow | undefined;
    return row ? rowToReadingNote(row) : null;
  }

  /**
   * 冪等匯入 Kobo 劃線與筆記：
   * - 以 Kobo BookmarkID 去重
   * - 已存在時僅更新變更的欄位，完整保留本機 tags 與 starred
   * - 絕不刪除本機既有紀錄（即使 Kobo 已移除該書下載）
   */
  upsertFromKobo(
    deviceKey: string,
    items: KoboImportedBookmarkInput[],
  ): { created: number; updated: number; unchanged: number; total: number } {
    const now = new Date().toISOString();
    let created = 0;
    let updated = 0;
    let unchanged = 0;

    const findStmt = this.db.prepare('SELECT * FROM reading_notes WHERE source_id = ?');
    const insertStmt = this.db.prepare(
      `INSERT INTO reading_notes
        (id, source, source_id, source_device_key, type, book_title, author, chapter_title,
         chapter_progress, quote_text, annotation, tags_json, starred, highlighted_at, imported_at, updated_at)
       VALUES (?, 'kobo', ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, ?, ?, ?)`,
    );
    const updateStmt = this.db.prepare(
      `UPDATE reading_notes
       SET source_device_key = ?, type = ?, book_title = ?, author = ?, chapter_title = ?,
           chapter_progress = ?, quote_text = ?, annotation = ?, highlighted_at = ?, updated_at = ?
       WHERE id = ?`,
    );

    for (const item of items) {
      const existing = findStmt.get(item.bookmarkId) as unknown as ReadingNoteRow | undefined;
      if (!existing) {
        const id = randomUUID().slice(0, 12);
        insertStmt.run(
          id,
          item.bookmarkId,
          deviceKey,
          item.type,
          item.bookTitle.trim() || '未命名書籍',
          item.author.trim(),
          item.chapterTitle.trim(),
          item.chapterProgress,
          item.quoteText.trim(),
          item.annotation.trim(),
          item.highlightedAt || now,
          now,
          now,
        );
        created += 1;
        continue;
      }

      const nextBookTitle = item.bookTitle.trim() || existing.book_title;
      const nextAuthor = item.author.trim();
      const nextChapterTitle = item.chapterTitle.trim();
      const nextQuote = item.quoteText.trim();
      const nextAnnotation = item.annotation.trim();
      const nextHighlightedAt = item.highlightedAt || existing.highlighted_at;

      const changed =
        existing.type !== item.type ||
        existing.book_title !== nextBookTitle ||
        existing.author !== nextAuthor ||
        existing.chapter_title !== nextChapterTitle ||
        existing.chapter_progress !== item.chapterProgress ||
        existing.quote_text !== nextQuote ||
        existing.annotation !== nextAnnotation ||
        existing.highlighted_at !== nextHighlightedAt;

      if (changed) {
        updateStmt.run(
          deviceKey,
          item.type,
          nextBookTitle,
          nextAuthor,
          nextChapterTitle,
          item.chapterProgress,
          nextQuote,
          nextAnnotation,
          nextHighlightedAt,
          now,
          existing.id,
        );
        updated += 1;
      } else {
        unchanged += 1;
      }
    }

    return { created, updated, unchanged, total: items.length };
  }

  update(id: string, patch: UpdateReadingNoteInput): ReadingNoteRecord | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE reading_notes
         SET book_title = ?, author = ?, chapter_title = ?, quote_text = ?,
             annotation = ?, tags_json = ?, starred = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.bookTitle !== undefined ? patch.bookTitle.trim() : existing.bookTitle,
        patch.author !== undefined ? patch.author.trim() : existing.author,
        patch.chapterTitle !== undefined ? patch.chapterTitle.trim() : existing.chapterTitle,
        patch.quoteText !== undefined ? patch.quoteText.trim() : existing.quoteText,
        patch.annotation !== undefined ? patch.annotation.trim() : existing.annotation,
        JSON.stringify(patch.tags ?? existing.tags),
        (patch.starred !== undefined ? patch.starred : existing.starred) ? 1 : 0,
        now,
        id,
      );

    return this.getById(id);
  }

  delete(id: string): boolean {
    const res = this.db.prepare('DELETE FROM reading_notes WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  /**
   * 匯出 Obsidian / Notion 相容的純淨 Markdown（依書名分組）
   */
  exportMarkdown(filter?: ReadingNoteFilter): string {
    const notes = this.list(filter);
    if (notes.length === 0) {
      return '# 閱讀書摘\n\n（目前尚無書摘紀錄）\n';
    }

    const byBook = new Map<string, { author: string; notes: ReadingNoteRecord[] }>();
    for (const note of notes) {
      const key = note.bookTitle || '未命名書籍';
      const entry = byBook.get(key) ?? { author: note.author, notes: [] };
      if (!entry.author && note.author) entry.author = note.author;
      entry.notes.push(note);
      byBook.set(key, entry);
    }

    const lines: string[] = [];
    for (const [bookTitle, group] of byBook.entries()) {
      lines.push(`# 《${bookTitle}》`);
      if (group.author) {
        lines.push(`- 作者：${group.author}`);
      }
      lines.push(`- 摘錄數量：${group.notes.length}`);
      lines.push('');

      for (const n of group.notes) {
        const typeLabel =
          n.type === 'note' ? '筆記' : n.type === 'dogear' ? '書籤' : '劃線';
        const metaParts = [typeLabel];
        if (n.chapterProgress !== null) metaParts.push(`${n.chapterProgress}%`);
        if (n.highlightedAt) metaParts.push(n.highlightedAt.slice(0, 10));
        if (n.starred) metaParts.push('★');

        if (n.quoteText) {
          for (const qLine of n.quoteText.split(/\r?\n/)) {
            lines.push(`> ${qLine}`);
          }
          lines.push('');
        }
        if (n.annotation) {
          lines.push(`**筆記**：${n.annotation}`);
          lines.push('');
        }
        lines.push(`*— ${metaParts.join(' · ')}*`);
        lines.push('');
        lines.push('---');
        lines.push('');
      }
    }

    return `${lines.join('\n').trim()}\n`;
  }
}
