import { join } from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import type { ExcerptAlign, ExcerptFrame, ReadingNoteRecord, ReadingNoteType } from '../../shared/types.js';
import type { AppContext } from '../context.js';
import { readKoboBookmarks } from '../device/kobo-sync.js';

const updateNoteSchema = z.object({
  bookTitle: z.string().optional(),
  author: z.string().optional(),
  chapterTitle: z.string().optional(),
  quoteText: z.string().optional(),
  annotation: z.string().optional(),
  tags: z.array(z.string()).optional(),
  starred: z.boolean().optional(),
});

const toCardsSchema = z.object({
  noteIds: z.array(z.string().min(1)).min(1),
  inDeck: z.boolean().default(false),
  align: z.enum(['left', 'center']).default('left'),
  frameStyle: z.enum(['corners', 'notched', 'minimal']).default('corners'),
});

function formatExcerptDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : '';
}

function buildExcerptCardData(
  note: ReadingNoteRecord,
  align: ExcerptAlign,
  frameStyle: ExcerptFrame,
): Record<string, unknown> {
  const label =
    note.type === 'note' ? 'READING NOTE' : note.type === 'dogear' ? 'BOOKMARK' : 'EXCERPT';
  const progress = note.chapterProgress !== null ? `${note.chapterProgress}%` : '';
  const trimmedQuote = note.quoteText.trim();
  const quote =
    note.type === 'dogear' && trimmedQuote && !/(?:…|\.{3})$/.test(trimmedQuote)
      ? `${trimmedQuote}…`
      : trimmedQuote;

  return {
    eyebrow: label,
    quote,
    note: note.annotation,
    bookTitle: note.bookTitle,
    author: note.author,
    chapter: note.chapterTitle,
    progress,
    date: formatExcerptDate(note.highlightedAt),
    align,
    frameStyle,
    quoteFont: 'serif-bold',
    fontSize: 'auto',
  };
}

function buildExcerptCardTitle(note: ReadingNoteRecord): string {
  const snippet = (note.quoteText || note.annotation).replace(/\s+/g, ' ').slice(0, 18);
  const book = note.bookTitle ? `《${note.bookTitle}》` : '書摘';
  return snippet ? `${book} ${snippet}` : book;
}

export function createNotesRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.get('/', (c) => {
    const bookTitle = c.req.query('bookTitle') || undefined;
    const type = (c.req.query('type') as ReadingNoteType | undefined) || undefined;
    const starredParam = c.req.query('starred');
    const search = c.req.query('search') || undefined;

    const notes = ctx.readingNotesRepo.list({
      bookTitle,
      type,
      starred: starredParam === 'true' ? true : starredParam === 'false' ? false : undefined,
      search,
    });
    const books = ctx.readingNotesRepo.listBooks();
    return c.json({ notes, books, total: ctx.readingNotesRepo.count() });
  });

  app.post('/sync-kobo', (c) => {
    const devices = ctx.deviceWatcher.pollNow();
    const device = devices[0];
    if (!device) {
      return c.json(
        { error: '未偵測到已連接的 Kobo 閱讀器，請先接上 USB 並在閱讀器點選「連線」。' },
        404,
      );
    }

    const koboDir = join(device.mountPoint, '.kobo');
    const imported = readKoboBookmarks(koboDir);
    const sync = ctx.readingNotesRepo.upsertFromKobo(device.deviceKey, imported);

    const notes = ctx.readingNotesRepo.list();
    const books = ctx.readingNotesRepo.listBooks();

    return c.json({
      ok: true,
      deviceName: device.model.name,
      sync,
      notes,
      books,
    });
  });

  app.patch('/:id', async (c) => {
    const body = await c.req.json();
    const parsed = updateNoteSchema.parse(body);
    const updated = ctx.readingNotesRepo.update(c.req.param('id'), parsed);
    if (!updated) return c.json({ error: '找不到指定的書摘' }, 404);
    return c.json({ note: updated, books: ctx.readingNotesRepo.listBooks() });
  });

  app.delete('/:id', (c) => {
    const ok = ctx.readingNotesRepo.delete(c.req.param('id'));
    if (!ok) return c.json({ error: '找不到指定的書摘' }, 404);
    return c.json({ ok: true, books: ctx.readingNotesRepo.listBooks() });
  });

  /**
   * 橋接管線 A（書摘庫）→ 管線 B（電子紙印刷台）：
   * 將一或多筆書摘建立為獨立的「活版書摘卡」，保留來源溯源但可自由編輯印製版。
   */
  app.post('/to-cards', async (c) => {
    const body = await c.req.json();
    const parsed = toCardsSchema.parse(body);

    const createdCards = [];
    for (const noteId of parsed.noteIds) {
      const note = ctx.readingNotesRepo.getById(noteId);
      if (!note) continue;

      const card = ctx.cardsRepo.create({
        kind: 'library',
        templateId: 'reading-excerpt',
        title: buildExcerptCardTitle(note),
        tags: [note.bookTitle, ...note.tags].filter(Boolean),
        data: buildExcerptCardData(note, parsed.align, parsed.frameStyle),
        notesMarkdown: [
          `來源書摘：《${note.bookTitle}》${note.author ? ` — ${note.author}` : ''}`,
          note.annotation ? `\n原始筆記：\n${note.annotation}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        sourceNoteId: note.id,
        inDeck: parsed.inDeck,
      });
      createdCards.push(card);
    }

    if (createdCards.length === 0) {
      return c.json({ error: '找不到可轉製的書摘項目' }, 404);
    }

    return c.json({ ok: true, cards: createdCards }, 201);
  });

  app.get('/export/markdown', (c) => {
    const bookTitle = c.req.query('bookTitle') || undefined;
    const type = (c.req.query('type') as ReadingNoteType | undefined) || undefined;
    const starredParam = c.req.query('starred');
    const search = c.req.query('search') || undefined;

    const md = ctx.readingNotesRepo.exportMarkdown({
      bookTitle,
      type,
      starred: starredParam === 'true' ? true : undefined,
      search,
    });

    const filename = bookTitle ? `reading-notes-${encodeURIComponent(bookTitle)}.md` : 'reading-notes.md';
    return new Response(md, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
      },
    });
  });

  app.get('/export/json', (c) => {
    const bookTitle = c.req.query('bookTitle') || undefined;
    const type = (c.req.query('type') as ReadingNoteType | undefined) || undefined;
    const starredParam = c.req.query('starred');
    const search = c.req.query('search') || undefined;

    const notes = ctx.readingNotesRepo.list({
      bookTitle,
      type,
      starred: starredParam === 'true' ? true : undefined,
      search,
    });

    return new Response(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          count: notes.length,
          notes,
        },
        null,
        2,
      ),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="reading-notes.json"',
        },
      },
    );
  });

  return app;
}
