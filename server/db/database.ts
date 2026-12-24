import { DatabaseSync } from 'node:sqlite';

export function openDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  migrateSchema(db);
  return db;
}

function migrateSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      size_bytes INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cards (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('library', 'memo')),
      template_id TEXT NOT NULL,
      title TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      data_json TEXT NOT NULL,
      notes_markdown TEXT NOT NULL DEFAULT '',
      asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
      in_deck INTEGER NOT NULL DEFAULT 0,
      deck_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_printed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_cards_kind_updated ON cards(kind, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_cards_deck ON cards(in_deck, deck_order ASC);

    CREATE TABLE IF NOT EXISTS deployments (
      id TEXT PRIMARY KEY,
      device_key TEXT NOT NULL,
      device_name TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('single', 'deck')),
      card_ids_json TEXT NOT NULL,
      files_json TEXT NOT NULL,
      deployed_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_deployments_device ON deployments(device_key, deployed_at DESC);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reading_notes (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL DEFAULT 'kobo',
      source_id TEXT UNIQUE,
      source_device_key TEXT,
      type TEXT NOT NULL CHECK (type IN ('highlight', 'note', 'dogear')),
      book_title TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      chapter_title TEXT NOT NULL DEFAULT '',
      chapter_progress INTEGER,
      quote_text TEXT NOT NULL DEFAULT '',
      annotation TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      starred INTEGER NOT NULL DEFAULT 0,
      highlighted_at TEXT NOT NULL,
      imported_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_reading_notes_book ON reading_notes(book_title, highlighted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reading_notes_highlighted ON reading_notes(highlighted_at DESC);
  `);

  // 向後相容遷移：cards 新增可選 source_note_id 與 pinned 欄位
  const cardCols = db.prepare('PRAGMA table_info(cards)').all() as Array<{ name: string }>;
  if (!cardCols.some((c) => c.name === 'source_note_id')) {
    db.exec('ALTER TABLE cards ADD COLUMN source_note_id TEXT REFERENCES reading_notes(id) ON DELETE SET NULL;');
  }
  if (!cardCols.some((c) => c.name === 'pinned')) {
    db.exec('ALTER TABLE cards ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_cards_pinned ON cards(pinned, updated_at DESC);');
}
