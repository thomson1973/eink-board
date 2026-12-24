import {
  BookMarked,
  BookOpen,
  Check,
  Download,
  FileCode2,
  FileText,
  Layers,
  Loader2,
  Pencil,
  Printer,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  ConnectedKoboDevice,
  ExcerptAlign,
  ExcerptFrame,
  ReadingNoteBookSummary,
  ReadingNoteRecord,
  ReadingNoteType,
} from '../../../shared/types';
import { getNotesExportUrl } from '../api/client';
import { loadUiState, saveUiStatePatch } from '../utils/uiState';

interface ReadingNotesVaultProps {
  notes: ReadingNoteRecord[];
  books: ReadingNoteBookSummary[];
  connectedDevice: ConnectedKoboDevice | null;
  syncing: boolean;
  converting: boolean;
  defaultAlign?: ExcerptAlign;
  defaultFrame?: ExcerptFrame;
  onChangeDefaultAlign?: (align: ExcerptAlign) => void;
  onChangeDefaultFrame?: (frame: ExcerptFrame) => void;
  onSyncKobo: () => void;
  onToggleStar: (note: ReadingNoteRecord) => void;
  onUpdateAnnotation: (note: ReadingNoteRecord, annotation: string) => Promise<void>;
  onDeleteNote: (note: ReadingNoteRecord) => void;
  onConvertToCards: (opts: {
    noteIds: string[];
    inDeck: boolean;
    align: ExcerptAlign;
    frameStyle: ExcerptFrame;
    openInStudio: boolean;
  }) => void;
}

const TYPE_META: Record<ReadingNoteType, { label: string; badgeCls: string }> = {
  note: {
    label: '筆記',
    badgeCls: 'bg-[#141414] text-[#F7F5F0]',
  },
  highlight: {
    label: '劃線',
    badgeCls: 'bg-[#EFECE4] text-[#141414]',
  },
  dogear: {
    label: '書籤',
    badgeCls: 'border border-[#D4CEC2] bg-white text-[#5E5952]',
  },
};

export function ReadingNotesVault({
  notes,
  books,
  connectedDevice,
  syncing,
  converting,
  defaultAlign: controlledAlign,
  defaultFrame: controlledFrame,
  onChangeDefaultAlign,
  onChangeDefaultFrame,
  onSyncKobo,
  onToggleStar,
  onUpdateAnnotation,
  onDeleteNote,
  onConvertToCards,
}: ReadingNotesVaultProps) {
  const initialUi = useMemo(() => loadUiState(), []);
  const [selectedBook, setSelectedBookState] = useState<string>(
    initialUi.notesSelectedBook ?? '__all__',
  );
  const [typeFilter, setTypeFilter] = useState<ReadingNoteType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [defaultAlignState, setDefaultAlignState] = useState<ExcerptAlign>(
    controlledAlign ?? initialUi.notesDefaultAlign ?? 'left',
  );
  const [defaultFrameState, setDefaultFrameState] = useState<ExcerptFrame>(
    controlledFrame ?? initialUi.notesDefaultFrame ?? 'corners',
  );

  const defaultAlign = controlledAlign ?? defaultAlignState;
  const defaultFrame = controlledFrame ?? defaultFrameState;

  const setSelectedBook = (book: string) => {
    setSelectedBookState(book);
    saveUiStatePatch({ notesSelectedBook: book });
  };

  const setDefaultAlign = (align: ExcerptAlign) => {
    setDefaultAlignState(align);
    saveUiStatePatch({ notesDefaultAlign: align });
    onChangeDefaultAlign?.(align);
  };

  const setDefaultFrame = (frame: ExcerptFrame) => {
    setDefaultFrameState(frame);
    saveUiStatePatch({ notesDefaultFrame: frame });
    onChangeDefaultFrame?.(frame);
  };

  // 若先前記憶的書籍已不存在，自動回退至全部書摘
  useEffect(() => {
    if (selectedBook === '__all__' || selectedBook === '__starred__') return;
    if (books.length > 0 && !books.some((b) => b.bookTitle === selectedBook)) {
      setSelectedBook('__all__');
    }
  }, [books, selectedBook]);

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);

  const starredCount = useMemo(() => notes.filter((n) => n.starred).length, [notes]);

  const visibleNotes = useMemo(() => {
    return notes.filter((n) => {
      if (selectedBook === '__starred__' && !n.starred) return false;
      if (selectedBook !== '__all__' && selectedBook !== '__starred__' && n.bookTitle !== selectedBook) {
        return false;
      }
      if (typeFilter !== 'all' && n.type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          n.quoteText.toLowerCase().includes(q) ||
          n.annotation.toLowerCase().includes(q) ||
          n.bookTitle.toLowerCase().includes(q) ||
          n.author.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [notes, selectedBook, typeFilter, search]);

  const activeExportFilter = useMemo(
    () => ({
      bookTitle:
        selectedBook !== '__all__' && selectedBook !== '__starred__' ? selectedBook : undefined,
      starred: selectedBook === '__starred__' ? true : undefined,
      type: typeFilter !== 'all' ? typeFilter : undefined,
      search: search.trim() || undefined,
    }),
    [selectedBook, typeFilter, search],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allVisibleSelected =
    visibleNotes.length > 0 && visibleNotes.every((n) => selectedIds.includes(n.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleNotes.map((n) => n.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...visibleNotes.map((n) => n.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleSaveDraft = async (note: ReadingNoteRecord) => {
    setSavingDraft(true);
    try {
      await onUpdateAnnotation(note, editingDraft);
      setEditingNoteId(null);
    } finally {
      setSavingDraft(false);
    }
  };

  const deviceBookmarkCount = connectedDevice?.readingStatus?.bookmarkCount;

  return (
    <main className="flex min-h-0 flex-1 overflow-hidden bg-[#F7F5F0]">
      {/* 左側：Kobo 同步、書目清單與匯出出口 */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-[#DFD9CE] bg-[#F7F5F0]">
        {/* Kobo 同步區 */}
        <div className="space-y-2 border-b border-[#DFD9CE] p-3.5">
          <button
            type="button"
            disabled={!connectedDevice || syncing}
            onClick={onSyncKobo}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-[#141414] py-2.5 text-xs font-semibold text-[#F7F5F0] transition hover:bg-[#2B2B2B] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {syncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>
              {syncing
                ? '讀取 Kobo 書摘中...'
                : connectedDevice
                  ? `同步 ${connectedDevice.model.name} 書摘`
                  : '請先連接 Kobo USB 同步'}
            </span>
          </button>

          <p className="text-[11px] leading-relaxed text-[#6B665E]">
            {connectedDevice
              ? deviceBookmarkCount !== null && deviceBookmarkCount !== undefined
                ? `偵測到裝置內有 ${deviceBookmarkCount} 筆劃線／筆記／書籤。同步採唯讀匯入，本機書摘庫會永久保存，不受日後移除書籍影響。`
                : '純唯讀同步 Kobo 劃線與筆記；本機書摘庫會永久保留，方便日後匯出或印製。'
              : '未連線時仍可瀏覽已匯入的書摘、編輯個人筆記、匯出 Markdown 或轉成電子紙卡片。'}
          </p>
        </div>

        {/* 書目分類清單 */}
        <div className="flex-1 overflow-y-auto p-2.5">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSelectedBook('__all__')}
              className={`flex w-full cursor-pointer items-center justify-between rounded px-2.5 py-2 text-xs transition ${
                selectedBook === '__all__'
                  ? 'bg-white font-semibold text-[#141414] shadow-xs'
                  : 'text-[#5E5952] hover:bg-white/60 hover:text-[#141414]'
              }`}
            >
              <span className="flex items-center gap-2">
                <BookMarked className="h-3.5 w-3.5" />
                <span>全部書摘</span>
              </span>
              <span className="font-mono-tech text-[10px] text-[#8A847A]">{notes.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedBook('__starred__')}
              className={`flex w-full cursor-pointer items-center justify-between rounded px-2.5 py-2 text-xs transition ${
                selectedBook === '__starred__'
                  ? 'bg-white font-semibold text-[#141414] shadow-xs'
                  : 'text-[#5E5952] hover:bg-white/60 hover:text-[#141414]'
              }`}
            >
              <span className="flex items-center gap-2">
                <Star className="h-3.5 w-3.5" />
                <span>精選星號</span>
              </span>
              <span className="font-mono-tech text-[10px] text-[#8A847A]">{starredCount}</span>
            </button>
          </div>

          {books.length > 0 && (
            <div className="mt-4">
              <div className="px-2.5 pb-1.5 font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#8A847A]">
                書籍目錄（{books.length}）
              </div>
              <div className="space-y-1">
                {books.map((book) => {
                  const active = selectedBook === book.bookTitle;
                  return (
                    <button
                      key={book.bookTitle}
                      type="button"
                      onClick={() => setSelectedBook(book.bookTitle)}
                      className={`w-full cursor-pointer rounded px-2.5 py-2 text-left transition ${
                        active
                          ? 'bg-white text-[#141414] shadow-xs'
                          : 'text-[#5E5952] hover:bg-white/60 hover:text-[#141414]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className={`line-clamp-2 text-xs ${active ? 'font-semibold' : 'font-medium'}`}>
                          {book.bookTitle}
                        </span>
                        <span className="font-mono-tech mt-0.5 shrink-0 text-[10px] text-[#8A847A]">
                          {book.count}
                        </span>
                      </div>
                      {book.author && (
                        <div className="mt-0.5 truncate text-[11px] text-[#8A847A]">{book.author}</div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 底部匯出出口（Markdown / JSON） */}
        <div className="space-y-2 border-t border-[#DFD9CE] bg-[#FAF8F4] p-3.5">
          <div className="flex items-center gap-1.5 font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#6B665E]">
            <Download className="h-3 w-3" />
            <span>書摘匯出（依目前篩選）</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <a
              href={getNotesExportUrl('markdown', activeExportFilter)}
              download
              className="flex items-center justify-center gap-1.5 rounded border border-[#D4CEC2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141414] transition hover:border-[#141414]"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Markdown</span>
            </a>
            <a
              href={getNotesExportUrl('json', activeExportFilter)}
              download
              className="flex items-center justify-center gap-1.5 rounded border border-[#D4CEC2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141414] transition hover:border-[#141414]"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              <span>JSON</span>
            </a>
          </div>
        </div>
      </aside>

      {/* 右側主區：書摘瀏覽、編輯筆記與橋接至印刷台 */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#FAF8F4]">
        {/* 頂部篩選與轉製設定列 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DFD9CE] bg-white px-5 py-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
            <div className="relative w-64 max-w-full">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8A847A]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜尋劃線原文、筆記、書名或作者..."
                className="w-full rounded border border-[#DFD9CE] bg-[#FAF8F4] py-1.5 pl-8 pr-2.5 text-xs text-[#141414] placeholder:text-[#9C968B] focus:border-[#141414] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex items-center rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'note', label: '筆記' },
                  { id: 'highlight', label: '劃線' },
                  { id: 'dogear', label: '書籤' },
                ] as Array<{ id: ReadingNoteType | 'all'; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTypeFilter(opt.id)}
                  className={`cursor-pointer rounded px-2.5 py-1 font-medium transition ${
                    typeFilter === opt.id
                      ? 'bg-white text-[#141414] shadow-xs'
                      : 'text-[#6B665E] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 轉製書摘卡預設風格 */}
          <div className="flex items-center gap-2 text-[11px] text-[#5E5952]">
            <span className="hidden text-[#8A847A] xl:inline">轉卡預設風格：</span>
            <select
              value={defaultAlign}
              onChange={(e) => setDefaultAlign(e.target.value as ExcerptAlign)}
              className="rounded border border-[#DFD9CE] bg-white px-2 py-1 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
              title="轉成書摘卡時的預設對齊"
            >
              <option value="left">左對齊書頁</option>
              <option value="center">置中扉頁</option>
            </select>
            <select
              value={defaultFrame}
              onChange={(e) => setDefaultFrame(e.target.value as ExcerptFrame)}
              className="rounded border border-[#DFD9CE] bg-white px-2 py-1 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
              title="轉成書摘卡時的預設邊角裝飾"
            >
              <option value="corners">四角飾角</option>
              <option value="notched">內凹細框</option>
              <option value="minimal">無框留白</option>
            </select>
          </div>
        </div>

        {/* 批次選取動作列 */}
        {visibleNotes.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] bg-[#F3EFE6]/70 px-5 py-2 text-xs">
            <div className="flex items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-[#5E5952]">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="accent-[#141414]"
                />
                <span>
                  {selectedIds.length > 0
                    ? `已選取 ${selectedIds.length} 筆`
                    : `共 ${visibleNotes.length} 筆書摘`}
                </span>
              </label>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="cursor-pointer text-[11px] text-[#6B665E] underline hover:text-[#141414]"
                >
                  清除選取
                </button>
              )}
            </div>

            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={converting}
                  onClick={() => {
                    onConvertToCards({
                      noteIds: selectedIds,
                      inDeck: false,
                      align: defaultAlign,
                      frameStyle: defaultFrame,
                      openInStudio: true,
                    });
                    setSelectedIds([]);
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded border border-[#141414] bg-white px-3 py-1 text-xs font-medium text-[#141414] transition hover:bg-[#141414] hover:text-white disabled:opacity-45"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>批次轉成書摘卡（{selectedIds.length}）</span>
                </button>
                <button
                  type="button"
                  disabled={converting}
                  onClick={() => {
                    onConvertToCards({
                      noteIds: selectedIds,
                      inDeck: true,
                      align: defaultAlign,
                      frameStyle: defaultFrame,
                      openInStudio: false,
                    });
                    setSelectedIds([]);
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded bg-[#141414] px-3 py-1 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2B2B2B] disabled:opacity-45"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>轉卡並加入輪播組（{selectedIds.length}）</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* 書摘卡片清單 */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {visibleNotes.length === 0 ? (
            <div className="mx-auto mt-16 max-w-md rounded-md border border-[#DFD9CE] bg-white p-7 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#F7F5F0] text-[#141414]">
                <BookOpen className="h-5 w-5" />
              </div>
              <h2 className="font-editorial mt-3 text-base font-bold text-[#141414]">
                {notes.length === 0 ? '書摘庫目前是空的' : '沒有符合篩選條件的書摘'}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[#6B665E]">
                {notes.length === 0
                  ? '接上 Kobo 並點擊左側「同步書摘」，就能純唯讀匯入閱讀器裡的劃線、筆記與書籤摘錄。匯入後的書摘與印刷台彼此獨立，可隨時匯出 Markdown，或挑選喜歡的金句轉成大留白電子紙卡。'
                  : '請嘗試切換書籍、類型篩選或清除搜尋關鍵字。'}
              </p>
              {notes.length === 0 && connectedDevice && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={onSyncKobo}
                  className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded bg-[#141414] px-4 py-2 text-xs font-semibold text-[#F7F5F0] transition hover:bg-[#2B2B2B] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>立即同步 {connectedDevice.model.name} 書摘</span>
                </button>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-3.5 pb-10">
              {visibleNotes.map((note) => {
                const typeInfo = TYPE_META[note.type];
                const isSelected = selectedIds.includes(note.id);
                const isEditing = editingNoteId === note.id;

                return (
                  <article
                    key={note.id}
                    className={`rounded-md border bg-white p-4 transition ${
                      isSelected ? 'border-[#141414] shadow-xs' : 'border-[#DFD9CE]'
                    }`}
                  >
                    {/* 頂部 metadata 列 */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(note.id)}
                          className="cursor-pointer accent-[#141414]"
                        />
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono-tech text-[10px] font-medium ${typeInfo.badgeCls}`}
                        >
                          {typeInfo.label}
                        </span>
                        <span className="truncate text-xs font-semibold text-[#141414]">
                          《{note.bookTitle}》
                        </span>
                        {note.author && (
                          <span className="hidden truncate text-xs text-[#6B665E] sm:inline">
                            {note.author}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 font-mono-tech text-[10px] text-[#8A847A]">
                        {note.linkedCardCount > 0 && (
                          <span className="rounded bg-[#EDF6F0] px-1.5 py-0.5 text-[#1F5134]">
                            已製卡 ×{note.linkedCardCount}
                          </span>
                        )}
                        {note.chapterProgress !== null && <span>{note.chapterProgress}%</span>}
                        <span>{note.highlightedAt.slice(0, 10)}</span>
                        <button
                          type="button"
                          onClick={() => onToggleStar(note)}
                          title={note.starred ? '取消星號' : '加入星號精選'}
                          className={`cursor-pointer rounded p-1 transition ${
                            note.starred
                              ? 'text-[#C47C2B]'
                              : 'text-[#B5AE9F] hover:bg-[#F7F5F0] hover:text-[#141414]'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${note.starred ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {/* 劃線原文 */}
                    {note.quoteText && (
                      <blockquote className="font-editorial mt-3 text-[15px] leading-relaxed text-[#141414]">
                        {note.quoteText}
                      </blockquote>
                    )}

                    {/* 個人筆記或行內編輯器 */}
                    {isEditing ? (
                      <div className="mt-3 space-y-2 rounded border border-[#D4CEC2] bg-[#FAF8F4] p-2.5">
                        <textarea
                          rows={2}
                          value={editingDraft}
                          onChange={(e) => setEditingDraft(e.target.value)}
                          placeholder="補上你對這段文字的個人想法或筆記..."
                          className="w-full rounded border border-[#DFD9CE] bg-white px-2.5 py-1.5 text-xs leading-relaxed text-[#141414] focus:border-[#141414] focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="flex cursor-pointer items-center gap-1 rounded border border-[#D4CEC2] bg-white px-2.5 py-1 text-[11px] text-[#5E5952] hover:text-[#141414]"
                          >
                            <X className="h-3 w-3" /> 取消
                          </button>
                          <button
                            type="button"
                            disabled={savingDraft}
                            onClick={() => void handleSaveDraft(note)}
                            className="flex cursor-pointer items-center gap-1 rounded bg-[#141414] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2B2B2B] disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" /> {savingDraft ? '儲存中...' : '儲存筆記'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      note.annotation && (
                        <div className="mt-3 border-l-2 border-[#141414] pl-3 text-xs leading-relaxed text-[#423E38]">
                          {note.annotation}
                        </div>
                      )
                    )}

                    {/* 底部操作列：編輯筆記、轉製成卡片、加入輪播、刪除 */}
                    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-2.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(note.id);
                            setEditingDraft(note.annotation);
                          }}
                          className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] text-[#6B665E] transition hover:bg-[#F7F5F0] hover:text-[#141414]"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>{note.annotation ? '編輯筆記' : '補寫筆記'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNote(note)}
                          className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] text-[#8A847A] transition hover:bg-[#FDECE8] hover:text-[#B53B24]"
                          title="僅從本機書摘庫刪除，不影響 Kobo 裝置"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>移除</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={converting}
                          onClick={() =>
                            onConvertToCards({
                              noteIds: [note.id],
                              inDeck: true,
                              align: defaultAlign,
                              frameStyle: defaultFrame,
                              openInStudio: false,
                            })
                          }
                          className="flex cursor-pointer items-center gap-1.5 rounded border border-[#D4CEC2] bg-white px-2.5 py-1 text-xs font-medium text-[#141414] transition hover:border-[#141414] disabled:opacity-45"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          <span>加入輪播組</span>
                        </button>
                        <button
                          type="button"
                          disabled={converting}
                          onClick={() =>
                            onConvertToCards({
                              noteIds: [note.id],
                              inDeck: false,
                              align: defaultAlign,
                              frameStyle: defaultFrame,
                              openInStudio: true,
                            })
                          }
                          className="flex cursor-pointer items-center gap-1.5 rounded bg-[#141414] px-3 py-1 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2B2B2B] disabled:opacity-45"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          <span>轉成書摘卡</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
