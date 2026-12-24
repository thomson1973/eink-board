import {
  Archive,
  ArrowDown,
  ArrowUp,
  BookMarked,
  BookOpen,
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  Frame,
  Layers,
  LayoutGrid,
  Pin,
  PinOff,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CardRecord, TemplateId, TemplateMeta } from '../../../shared/types';
import { loadUiState, saveUiStatePatch } from '../utils/uiState';

export type SidebarTab = 'library' | 'deck';

const TEMPLATE_ICON: Record<TemplateId, typeof BookOpen> = {
  'recipe-kitchen': BookOpen,
  'focus-card': CalendarCheck,
  'market-receipt': Receipt,
  'gallery-poster': Frame,
  'botanical-poster': Sparkles,
  'reading-excerpt': BookMarked,
  freeform: LayoutGrid,
};

interface SidebarProps {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  cards: CardRecord[];
  deckCards: CardRecord[];
  templates: TemplateMeta[];
  selectedCardId: string | null;
  expandTemplateRequest?: { templateId: TemplateId; seq: number } | null;
  search: string;
  onSearchChange: (v: string) => void;
  onSelectCard: (card: CardRecord) => void;
  onOpenCreate: () => void;
  onQuickCreateTemplate: (templateId: TemplateId) => void;
  onTogglePin: (card: CardRecord) => void;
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
  expandTemplateRequest,
  search,
  onSearchChange,
  onSelectCard,
  onOpenCreate,
  onQuickCreateTemplate,
  onTogglePin,
  onDeleteCard,
  onMoveDeckCard,
  onRemoveFromDeck,
  onDeployDeck,
  canDeployDeck,
  deploying,
}: SidebarProps) {
  const initialUi = useMemo(() => loadUiState(), []);
  const hasSavedGroupsRef = useRef(
    Boolean(initialUi.sidebarOpenGroups && Object.keys(initialUi.sidebarOpenGroups).length > 0),
  );
  const [pinnedOpen, setPinnedOpen] = useState<boolean>(initialUi.sidebarPinnedOpen ?? true);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(
    () => initialUi.sidebarOpenGroups ?? {},
  );
  const initializedRef = useRef(false);

  const tplMap = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);

  const updatePinnedOpen = (next: boolean) => {
    setPinnedOpen(next);
    saveUiStatePatch({ sidebarPinnedOpen: next });
  };

  const updateOpenGroups = (updater: (prev: Record<string, boolean>) => Record<string, boolean>) => {
    setOpenGroups((prev) => {
      const next = updater(prev);
      if (next !== prev) {
        saveUiStatePatch({ sidebarOpenGroups: next });
      }
      return next;
    });
  };

  // 首次載入時若無瀏覽器記憶，自動展開有卡片的類別群組；若有記憶則完整保留開合狀態
  useEffect(() => {
    if (initializedRef.current || templates.length === 0) return;
    initializedRef.current = true;
    updateOpenGroups((prev) => {
      const next: Record<string, boolean> = { ...prev };
      let changed = false;
      for (const tpl of templates) {
        if (!hasSavedGroupsRef.current || !(tpl.id in next)) {
          next[tpl.id] = cards.some((c) => c.templateId === tpl.id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [templates, cards]);

  // 僅於主動新建卡片或從書摘轉卡時展開對應類別（重新整理時不覆寫使用者手動收合狀態）
  useEffect(() => {
    if (!expandTemplateRequest) return;
    const { templateId } = expandTemplateRequest;
    updateOpenGroups((prev) => (prev[templateId] ? prev : { ...prev, [templateId]: true }));
  }, [expandTemplateRequest]);

  const query = search.trim().toLowerCase();
  const isSearching = query.length > 0;

  const filteredCards = useMemo(() => {
    if (!isSearching) return cards;
    return cards.filter((c) => {
      const tpl = tplMap.get(c.templateId);
      return (
        c.title.toLowerCase().includes(query) ||
        c.tags.some((t) => t.toLowerCase().includes(query)) ||
        c.notesMarkdown.toLowerCase().includes(query) ||
        (tpl?.name.toLowerCase().includes(query) ?? false) ||
        (tpl?.categoryLabel.toLowerCase().includes(query) ?? false) ||
        JSON.stringify(c.data).toLowerCase().includes(query)
      );
    });
  }, [cards, isSearching, query, tplMap]);

  const pinnedCards = useMemo(
    () => cards.filter((c) => c.pinned),
    [cards],
  );

  const groupedByTemplate = useMemo(() => {
    const map = new Map<TemplateId, CardRecord[]>();
    for (const tpl of templates) {
      map.set(tpl.id, []);
    }
    for (const card of filteredCards) {
      const bucket = map.get(card.templateId);
      if (bucket) {
        bucket.push(card);
      } else {
        map.set(card.templateId, [card]);
      }
    }
    return map;
  }, [templates, filteredCards]);

  const visibleTemplates = useMemo(() => {
    if (!isSearching) return templates;
    return templates.filter((tpl) => (groupedByTemplate.get(tpl.id)?.length ?? 0) > 0);
  }, [templates, groupedByTemplate, isSearching]);

  const allExpanded =
    templates.length > 0 && templates.every((tpl) => Boolean(openGroups[tpl.id]));

  const toggleGroup = (tplId: TemplateId) => {
    updateOpenGroups((prev) => ({ ...prev, [tplId]: !prev[tplId] }));
  };

  const handleToggleAllGroups = () => {
    const targetOpen = !allExpanded;
    updateOpenGroups(() => {
      const next: Record<string, boolean> = {};
      for (const tpl of templates) {
        next[tpl.id] = targetOpen;
      }
      return next;
    });
  };

  const renderCardRow = (card: CardRecord, opts?: { showCategory?: boolean }) => {
    const tpl = tplMap.get(card.templateId);
    const isSelected = card.id === selectedCardId;

    return (
      <div
        key={`${opts?.showCategory ? 'pin-' : ''}${card.id}`}
        onClick={() => onSelectCard(card)}
        className={`group flex cursor-pointer items-center justify-between gap-1.5 rounded border px-2.5 py-2 transition ${
          isSelected
            ? 'border-[#141414] bg-white shadow-xs'
            : 'border-transparent bg-white/65 hover:border-[#D4CEC2] hover:bg-white'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-xs font-medium text-[#141414]">{card.title}</span>
          </div>
          {(opts?.showCategory || card.inDeck || (!opts?.showCategory && card.pinned)) && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {opts?.showCategory && (
                <span className="font-mono-tech rounded bg-[#EFECE4] px-1.5 py-0.5 text-[10px] text-[#5E5952]">
                  {tpl?.categoryLabel ?? card.templateId}
                </span>
              )}
              {!opts?.showCategory && card.pinned && (
                <span className="inline-flex items-center gap-0.5 rounded bg-[#EFECE4] px-1 py-0.5 font-mono-tech text-[9px] text-[#5E5952]">
                  <Pin className="h-2.5 w-2.5" />
                  <span>釘選</span>
                </span>
              )}
              {card.inDeck && (
                <span className="font-mono-tech rounded border border-[#141414]/25 px-1 py-0.5 text-[9px] text-[#141414]">
                  輪播
                </span>
              )}
            </div>
          )}
        </div>

        <div
          className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onTogglePin(card)}
            className={`cursor-pointer rounded p-1 transition ${
              card.pinned
                ? 'text-[#141414] hover:bg-[#EFECE4]'
                : 'text-[#9C968B] hover:bg-[#EFECE4] hover:text-[#141414]'
            }`}
            title={card.pinned ? '取消釘選' : '釘選至常用'}
          >
            {card.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => onDeleteCard(card)}
            className="cursor-pointer rounded p-1 text-[#9C968B] transition hover:bg-[#FDECE8] hover:text-[#B53B24]"
            title="刪除卡片"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-[#DFD9CE] bg-[#F7F5F0]">
      {/* 二分區導覽：卡片庫 / 輪播 */}
      <div className="grid grid-cols-2 border-b border-[#DFD9CE] bg-[#EFECE4]/60 p-1.5 text-xs">
        <button
          type="button"
          onClick={() => onTabChange('library')}
          className={`flex cursor-pointer items-center justify-center gap-1.5 rounded py-1.5 font-medium transition ${
            tab === 'library'
              ? 'bg-white text-[#141414] shadow-xs'
              : 'text-[#6B665E] hover:text-[#141414]'
          }`}
        >
          <Archive className="h-3.5 w-3.5" />
          <span>卡片庫</span>
          <span className="font-mono-tech rounded bg-[#141414]/10 px-1 text-[10px]">
            {cards.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => onTabChange('deck')}
          className={`flex cursor-pointer items-center justify-center gap-1.5 rounded py-1.5 font-medium transition ${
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

      {/* 頂部操作與搜尋區 */}
      <div className="space-y-2 border-b border-[#DFD9CE] p-3">
        <button
          type="button"
          onClick={onOpenCreate}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded bg-[#141414] py-2 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2C2C2C]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>新建卡片</span>
        </button>

        {tab === 'library' ? (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8A847A]" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="搜尋標題、類別、食材或關鍵字..."
              className="w-full rounded border border-[#DFD9CE] bg-white py-1.5 pl-8 pr-7 text-xs text-[#141414] placeholder:text-[#9C968B] focus:border-[#141414] focus:outline-none"
            />
            {isSearching && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1.5 cursor-pointer rounded p-0.5 text-[#8A847A] hover:bg-[#EFECE4] hover:text-[#141414]"
                title="清除搜尋"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ) : (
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

      {/* 主清單捲動區 */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {tab === 'deck' ? (
          deckCards.length === 0 ? (
            <div className="mt-8 px-3 text-center text-xs leading-relaxed text-[#8A847A]">
              尚無卡片加入輪播組。請在編輯器右上角點選「加入輪播組」。
            </div>
          ) : (
            <div className="space-y-1.5">
              {deckCards.map((card, idx) => {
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
                          <span className="font-mono-tech mr-1.5 text-[10px] text-[#8A847A]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {card.title}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="font-mono-tech rounded bg-[#EFECE4] px-1.5 py-0.5 text-[10px] text-[#5E5952]">
                            {tpl?.categoryLabel ?? card.templateId}
                          </span>
                        </div>
                      </div>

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
                          disabled={idx === deckCards.length - 1}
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
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="space-y-3">
            {/* 常用釘選區（非搜尋狀態且有釘選卡片時顯示） */}
            {!isSearching && pinnedCards.length > 0 && (
              <section className="space-y-1">
                <button
                  type="button"
                  onClick={() => updatePinnedOpen(!pinnedOpen)}
                  className="flex w-full cursor-pointer items-center justify-between rounded px-1.5 py-1 text-left text-[11px] font-semibold text-[#141414] transition hover:bg-[#EFECE4]/80"
                >
                  <span className="flex items-center gap-1.5">
                    {pinnedOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#6B665E]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-[#6B665E]" />
                    )}
                    <Pin className="h-3 w-3 text-[#141414]" />
                    <span>常用釘選</span>
                  </span>
                  <span className="font-mono-tech rounded bg-[#141414]/10 px-1.5 py-0.5 text-[10px] text-[#141414]">
                    {pinnedCards.length}
                  </span>
                </button>

                {pinnedOpen && (
                  <div className="space-y-1 pl-1">
                    {pinnedCards.map((card) => renderCardRow(card, { showCategory: true }))}
                  </div>
                )}
              </section>
            )}

            {/* 模板類別手風琴分組 */}
            <section className="space-y-1">
              <div className="flex items-center justify-between px-1.5 pb-0.5">
                <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#8A847A]">
                  {isSearching ? `搜尋結果（${filteredCards.length}）` : '模板分類'}
                </span>
                {!isSearching && templates.length > 0 && (
                  <button
                    type="button"
                    onClick={handleToggleAllGroups}
                    className="cursor-pointer text-[10px] text-[#6B665E] transition hover:text-[#141414]"
                  >
                    {allExpanded ? '全部收合' : '全部展開'}
                  </button>
                )}
              </div>

              {visibleTemplates.length === 0 ? (
                <div className="mt-6 px-3 text-center text-xs leading-relaxed text-[#8A847A]">
                  找不到符合「{search.trim()}」的卡片，試試其他關鍵字或清除搜尋。
                </div>
              ) : (
                <div className="space-y-1">
                  {visibleTemplates.map((tpl) => {
                    const Icon = TEMPLATE_ICON[tpl.id];
                    const groupCards = groupedByTemplate.get(tpl.id) ?? [];
                    const isOpen = isSearching ? true : Boolean(openGroups[tpl.id]);
                    const hasSelectedInside = groupCards.some((c) => c.id === selectedCardId);

                    return (
                      <div key={tpl.id} className="space-y-1">
                        <div
                          className={`group/hdr flex items-center justify-between rounded px-1.5 py-1.5 transition ${
                            hasSelectedInside && !isOpen
                              ? 'bg-white/90 text-[#141414] ring-1 ring-[#141414]/20'
                              : 'hover:bg-[#EFECE4]/80'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleGroup(tpl.id)}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                          >
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6B665E]" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8A847A]" />
                            )}
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                groupCards.length > 0 ? 'text-[#141414]' : 'text-[#9C968B]'
                              }`}
                            />
                            <span
                              className={`truncate text-xs font-medium ${
                                groupCards.length > 0 ? 'text-[#141414]' : 'text-[#8A847A]'
                              }`}
                            >
                              {tpl.categoryLabel}
                            </span>
                          </button>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateOpenGroups((prev) => ({ ...prev, [tpl.id]: true }));
                                onQuickCreateTemplate(tpl.id);
                              }}
                              className="cursor-pointer rounded p-0.5 text-[#8A847A] opacity-0 transition hover:bg-white hover:text-[#141414] focus:opacity-100 group-hover/hdr:opacity-100"
                              title={`新增${tpl.categoryLabel}卡片`}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <span
                              className={`font-mono-tech min-w-[18px] rounded px-1 py-0.5 text-center text-[10px] ${
                                groupCards.length > 0
                                  ? 'bg-[#EFECE4] text-[#5E5952]'
                                  : 'text-[#A39D92]'
                              }`}
                            >
                              {groupCards.length}
                            </span>
                          </div>
                        </div>

                        {isOpen && (
                          <div className="ml-3 space-y-1 border-l border-[#DFD9CE] pl-2">
                            {groupCards.length === 0 ? (
                              <div className="flex items-center justify-between rounded px-2 py-1.5 text-[11px] text-[#8A847A]">
                                <span>尚無{tpl.categoryLabel}卡片</span>
                                <button
                                  type="button"
                                  onClick={() => onQuickCreateTemplate(tpl.id)}
                                  className="cursor-pointer font-medium text-[#141414] hover:underline"
                                >
                                  + 建立
                                </button>
                              </div>
                            ) : (
                              groupCards.map((card) => renderCardRow(card))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}
