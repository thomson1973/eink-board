import { Hono } from 'hono';
import { PREVIEW_DEVICES } from '../device/kobo-models.js';
import { listTemplateMetas } from '../templates/registry.js';

export function createTemplatesRoute(): Hono {
  const app = new Hono();

  app.get('/', (c) => {
    return c.json({
      templates: listTemplateMetas(),
      devices: PREVIEW_DEVICES,
    });
  });

  return app;
}
