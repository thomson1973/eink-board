import { Hono } from 'hono';
import { z } from 'zod';
import { TEMPLATE_IDS, type CardKind, type TemplateId } from '../../shared/types.js';
import type { AppContext } from '../context.js';
import { getTemplatePlugin } from '../templates/registry.js';

const templateIdEnum = z.enum(TEMPLATE_IDS);

const createCardSchema = z.object({
  kind: z.enum(['library', 'memo']).default('library'),
  templateId: templateIdEnum,
  title: z.string().optional(),
  tags: z.array(z.string()).optional(),
  data: z.record(z.unknown()).optional(),
  notesMarkdown: z.string().optional(),
  assetId: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
  inDeck: z.boolean().optional(),
  useSample: z.boolean().optional(),
});

const updateCardSchema = z.object({
  kind: z.enum(['library', 'memo']).optional(),
  title: z.string().optional(),
  tags: z.array(z.string()).optional(),
  data: z.record(z.unknown()).optional(),
  notesMarkdown: z.string().optional(),
  assetId: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
  inDeck: z.boolean().optional(),
  deckOrder: z.number().int().min(0).optional(),
});

const reorderDeckSchema = z.object({
  cardIds: z.array(z.string()),
});

export function createCardsRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.get('/', (c) => {
    const kind = c.req.query('kind') as CardKind | undefined;
    const templateId = c.req.query('templateId') as TemplateId | undefined;
    const search = c.req.query('search');
    const pinnedParam = c.req.query('pinned');
    const pinned = pinnedParam === 'true' ? true : pinnedParam === 'false' ? false : undefined;
    const inDeckParam = c.req.query('inDeck');
    const inDeck = inDeckParam === 'true' ? true : inDeckParam === 'false' ? false : undefined;

    const cards = ctx.cardsRepo.list({ kind, templateId, search, pinned, inDeck });
    return c.json({ cards });
  });

  app.get('/:id', (c) => {
    const card = ctx.cardsRepo.getById(c.req.param('id'));
    if (!card) return c.json({ error: '找不到卡片' }, 404);
    return c.json({ card });
  });

  app.post('/', async (c) => {
    const body = await c.req.json();
    const parsed = createCardSchema.parse(body);
    const plugin = getTemplatePlugin(parsed.templateId);

    const useSample = parsed.useSample === true;
    let initialData: Record<string, unknown>;
    if (parsed.data) {
      initialData = parsed.data;
    } else if (useSample) {
      initialData = structuredClone(plugin.meta.defaultData);
    } else {
      initialData = plugin.createEmptyData();
      if (parsed.templateId === 'market-receipt') {
        const settings = ctx.settingsRepo.getAll();
        initialData = {
          ...initialData,
          barcodeType: settings.defaultBarcodeType,
          barcodeLabel: settings.defaultBarcodeValue,
        };
      }
    }

    const card = ctx.cardsRepo.create({
      kind: parsed.kind,
      templateId: parsed.templateId,
      title: parsed.title || (useSample ? plugin.meta.defaultTitle : plugin.emptyTitle),
      tags: parsed.tags ?? [],
      data: initialData,
      notesMarkdown: parsed.notesMarkdown ?? (useSample ? plugin.meta.defaultNotesMarkdown ?? '' : ''),
      assetId: parsed.assetId ?? null,
      pinned: parsed.pinned ?? false,
      inDeck: parsed.inDeck ?? false,
    });
    return c.json({ card }, 201);
  });

  app.patch('/:id', async (c) => {
    const body = await c.req.json();
    const parsed = updateCardSchema.parse(body);
    const card = ctx.cardsRepo.update(c.req.param('id'), parsed);
    if (!card) return c.json({ error: '找不到卡片' }, 404);
    return c.json({ card });
  });

  app.post('/:id/promote', (c) => {
    const card = ctx.cardsRepo.promoteToLibrary(c.req.param('id'));
    if (!card) return c.json({ error: '找不到卡片' }, 404);
    return c.json({ card });
  });

  app.post('/deck/reorder', async (c) => {
    const body = await c.req.json();
    const { cardIds } = reorderDeckSchema.parse(body);
    const deck = ctx.cardsRepo.reorderDeck(cardIds);
    return c.json({ deck });
  });

  app.delete('/:id', (c) => {
    const ok = ctx.cardsRepo.delete(c.req.param('id'));
    if (!ok) return c.json({ error: '找不到卡片' }, 404);
    return c.json({ deleted: true });
  });

  return app;
}
