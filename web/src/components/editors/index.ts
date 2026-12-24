import type { ComponentType } from 'react';
import type { TemplateId } from '../../../../shared/types';
import { BotanicalPosterEditor } from './BotanicalPosterEditor';
import type { TemplateEditorProps } from './editor-styles';
import { FocusEditor } from './FocusEditor';
import { FreeformEditor } from './FreeformEditor';
import { GalleryPosterEditor } from './GalleryPosterEditor';
import { MarketReceiptEditor } from './MarketReceiptEditor';
import { ReadingExcerptEditor } from './ReadingExcerptEditor';
import { RecipeEditor } from './RecipeEditor';

export { AssetPickerPanel, type AssetDitherSettings, type AssetPickerPanelProps } from './AssetPickerPanel';
export { BotanicalPosterEditor } from './BotanicalPosterEditor';
export { inputBaseCls, inputCls, labelCls, type TemplateEditorProps } from './editor-styles';
export { FocusEditor } from './FocusEditor';
export { FreeformEditor } from './FreeformEditor';
export { GalleryPosterEditor } from './GalleryPosterEditor';
export { MarketReceiptEditor } from './MarketReceiptEditor';
export { ReadingExcerptEditor } from './ReadingExcerptEditor';
export { RecipeEditor } from './RecipeEditor';

export const TEMPLATE_EDITOR_MAP: Record<TemplateId, ComponentType<TemplateEditorProps>> = {
  'recipe-kitchen': RecipeEditor,
  'focus-card': FocusEditor,
  'market-receipt': MarketReceiptEditor,
  'gallery-poster': GalleryPosterEditor,
  'botanical-poster': BotanicalPosterEditor,
  'reading-excerpt': ReadingExcerptEditor,
  freeform: FreeformEditor,
};
