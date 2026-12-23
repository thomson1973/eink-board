import {
  Archive,
  ArrowDown,
  ArrowUp,
  Layers,
  Plus,
  Search,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type { CardRecord, TemplateId, TemplateMeta } from '../../../shared/types';

export type SidebarTab = 'memo' | 'library' | 'deck';

interface SidebarProps {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  cards: CardRecord[];
  deckCards: CardRecord[];
  templates: TemplateMeta[];
  selectedCardId: string | null;
  search: string;
  onSearchChange: (v: string) => void;
  templateFilter: TemplateId | 'all';
  onTemplateFilterChange: (v: TemplateId | 'all') => void;
  onSelectCard: (card: CardRecord) => void;
  onOpenCreate: () => void;
  onDeleteCard: (card: CardRecord) => void;
  onMoveDeckCard: (cardId: string, direction: -1 | 1) => void;
  onRemoveFromDeck: (cardId: string) => void;
  onDeployDeck: () => void;
  canDeployDeck: boolean;
  deploying: boolean;
}

export function Sidebar({
  tab,
  onTabChange,
  cards,
  deckCards,
  templates,
  selectedCardId,
  search,
  onSearchChange,
  templateFilter,
  onTemplateFilterChange,
  onSelectCard,
  onOpenCreate,
  onDeleteCard,
  onMoveDeckCard,
  onRemoveFromDeck,
  onDeployDeck,
  canDeployDeck,
  deploying,
}: SidebarProps) {
  const tplMap = new Map(templates.map((t) => [t.id, t]));

  const visibleCards =
    tab === 'deck'
      ? deckCards
      : cards.filter((c) => {
          if (c.kind !== tab) return false;
          if (templateFilter !== 'all' && c.templateId !== templateFilter) return false;
          if (search.trim()) {
            const q = search.trim().toLowerCase();
            return (
              c.title.toLowerCase().includes(q) ||
              c.tags.some((t) => t.toLowerCase().includes(q)) ||
              JSON.stringify(c.data).toLowerCase().includes(q)
            );
          }
          return true;
        });

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-[#DFD9CE] bg-[#F7F5F0]">
      {/* 三分區導覽：隨手 Memo / 卡片庫 / 輪播組 */}
      <div className="grid grid-cols-3 border-b border-[#DFD9CE] bg-[#EFECE4]/60 p-1.5 text-xs">
        <button
          type="button"
          onClick={() => onTabChange('memo')}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded py-1.5 font-medium transition ${
            tab === 'memo'
              ? 'bg-white text-[#141414] shadow-xs'
              : 'text-[#6B665E] hover:text-[#141414]'
          }`}
        >
          <StickyNote className="h-3.5 w-3.5" />
          <span>隨手印</span>
        </button>
        <button
          type="button"
          onClick={() => onTabChange('library')}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded py-1.5 font-medium transition ${
            tab === 'library'
              ? 'bg-white text-[#141414] shadow-xs'
              : 'text-[#6B665E] hover:text-[#141414]'
          }`}
        >
          <Archive className="h-3.5 w-3.5" />
          <span>卡片庫</span>
        </button>
        <button
          type="button"
          onClick={() => onTabChange('deck')}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded py-1.5 font-medium transition ${
            tab === 'deck'
              ? 'bg-white text-[#141414] shadow-xs'
              : 'text-[#6B665E] hover:text-[#141414]'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>輪播</span>
          <span className="font-mono-tech rounded bg-[#141414]/10 px-1 text-[10px]">
            {deckCards.length}
          </span>
        </button>
      </div>

      {/* 搜尋與新建區 */}
      <div className="space-y-2 border-b border-[#DFD9CE] p-3">
        <button
          type="button"
          onClick={onOpenCreate}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded bg-[#141414] py-2 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2C2C2C]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{tab === 'memo' ? '新增隨手便條' : '新建收藏卡片'}</span>
        </button>

        {tab !== 'deck' && (
          <div className="space-y-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8A847A]" />
              <input
                type="text"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="搜尋標題、食材或關鍵字..."
                className="w-full rounded border border-[#DFD9CE] bg-white py-1.5 pl-8 pr-2.5 text-xs text-[#141414] placeholder:text-[#9C968B] focus:border-[#141414] focus:outline-none"
              />
            </div>

            <select
              value={templateFilter}
              onChange={(e) => onTemplateFilterChange(e.target.value as TemplateId | 'all')}
              className="w-full rounded border border-[#DFD9CE] bg-white px-2 py-1 text-[11px] text-[#5E5952] focus:border-[#141414] focus:outline-none"
            >
              <option value="all">全部模板類型</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {tab === 'deck' && (
          <div className="space-y-2">
            <p className="text-[11px] leading-relaxed text-[#6B665E]">
              輪播組適合放入多張藝廊海報或季節金句，同步後 Kobo 每次休眠會隨機輪流顯示。
            </p>
            <button
              type="button"
              disabled={!canDeployDeck || deploying || deckCards.length === 0}
              onClick={onDeployDeck}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded border border-[#141414] bg-white py-1.5 text-xs font-medium text-[#141414] transition hover:bg-[#141414] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>
                {deploying ? '同步輪播組中...' : `同步輪播組（${deckCards.length} 張）到 Kobo`}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 卡片清單 */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {visibleCards.length === 0 ? (
          <div className="mt-8 px-3 text-center text-xs leading-relaxed text-[#8A847A]">
            {tab === 'deck'
              ? '尚無卡片加入輪播組。請在編輯器右上角點選「加入輪播組」。'
              : '目前沒有符合條件的卡片，點擊上方按鈕即可新建。'}
          </div>
        ) : (
          <div className="space-y-1.5">
            {visibleCards.map((card, idx) => {
              const tpl = tplMap.get(card.templateId);
              const isSelected = card.id === selectedCardId;
              return (
                <div
                  key={card.id}
                  onClick={() => onSelectCard(card)}
                  className={`group cursor-pointer rounded border p-2.5 transition ${
                    isSelected
                      ? 'border-[#141414] bg-white shadow-xs'
                      : 'border-transparent bg-white/60 hover:border-[#D4CEC2] hover:bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[#141414]">
                        {tab === 'deck' && (
                          <span className="font-mono-tech mr-1.5 text-[10px] text-[#8A847A]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        )}
                        {card.title}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="font-mono-tech rounded bg-[#EFECE4] px-1.5 py-0.5 text-[10px] text-[#5E5952]">
                          {tpl?.metaphor ?? card.templateId}
                        </span>
                        {card.inDeck && tab !== 'deck' && (
                          <span className="font-mono-tech rounded border border-[#141414]/25 px-1 text-[9px] text-[#141414]">
                            輪播
                          </span>
                        )}
                      </div>
                    </div>

                    {tab === 'deck' ? (
                      <div
                        className="flex items-center gap-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onMoveDeckCard(card.id, -1)}
                          className="cursor-pointer rounded p-1 text-[#6B665E] hover:bg-[#EFECE4] hover:text-[#141414] disabled:opacity-30"
                          title="上移"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === visibleCards.length - 1}
                          onClick={() => onMoveDeckCard(card.id, 1)}
                          className="cursor-pointer rounded p-1 text-[#6B665E] hover:bg-[#EFECE4] hover:text-[#141414] disabled:opacity-30"
                          title="下移"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveFromDeck(card.id)}
                          className="cursor-pointer rounded p-1 text-[#6B665E] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                          title="移出輪播組"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCard(card);
                        }}
                        className="cursor-pointer rounded p-1 text-[#9C968B] opacity-0 transition hover:bg-[#FDECE8] hover:text-[#B53B24] group-hover:opacity-100"
                        title="刪除卡片"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
