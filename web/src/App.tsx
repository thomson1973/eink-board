import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AssetRecord,
  CardKind,
  CardRecord,
  ConnectedKoboDevice,
  DeviceSpec,
  ExcerptAlign,
  ExcerptFrame,
  FontPackStatus,
  ReadingNoteBookSummary,
  ReadingNoteRecord,
  RenderMeta,
  TemplateId,
  TemplateMeta,
} from '../../shared/types';
import {
  convertNotesToCards,
  createCard,
  deleteAsset,
  deleteCard,
  deleteReadingNote,
  deployToKobo,
  ejectKobo,
  fetchAssets,
  fetchCards,
  fetchDeviceStatus,
  fetchFontStatus,
  fetchReadingNotes,
  fetchTemplatesAndDevices,
  installFonts,
  promoteCard,
  renderPreview,
  reorderDeck,
  restoreKobo,
  subscribeDeviceEvents,
  syncKoboReadingNotes,
  updateCard,
  updateReadingNote,
  uploadAsset,
} from './api/client';
import { CardEditor } from './components/CardEditor';
import { EinkPreview } from './components/EinkPreview';
import { ReadingNotesVault } from './components/ReadingNotesVault';
import { Sidebar, type SidebarTab } from './components/Sidebar';
import { TemplatePicker } from './components/TemplatePicker';
import { TopBar, type WorkspaceMode } from './components/TopBar';

interface ToastState {
  tone: 'ok' | 'warn' | 'error';
  message: string;
}

export function App() {
  const [workspace, setWorkspace] = useState<WorkspaceMode>('studio');
  const [templates, setTemplates] = useState<TemplateMeta[]>([]);
  const [devices, setDevices] = useState<DeviceSpec[]>([]);
  const [cards, setCards] = useState<CardRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [readingNotes, setReadingNotes] = useState<ReadingNoteRecord[]>([]);
  const [readingBooks, setReadingBooks] = useState<ReadingNoteBookSummary[]>([]);
  const [syncingNotes, setSyncingNotes] = useState(false);
  const [convertingNotes, setConvertingNotes] = useState(false);
  const [tab, setTab] = useState<SidebarTab>('library');
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [templateFilter, setTemplateFilter] = useState<TemplateId | 'all'>('all');
  const [pickerOpen, setPickerOpen] = useState(false);

  const [connectedDevice, setConnectedDevice] = useState<ConnectedKoboDevice | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('kobo-clara-2e');
  const [fontStatus, setFontStatus] = useState<FontPackStatus | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [renderMeta, setRenderMeta] = useState<RenderMeta | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [ejectAfter, setEjectAfter] = useState(true);
  const [toast, setToast] = useState<ToastState | null>(null);

  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ cardId: string; card: CardRecord } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const showToast = useCallback((tone: 'ok' | 'warn' | 'error', message: string, durationMs?: number) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ tone, message });
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast((curr) => (curr?.message === message ? null : curr));
      },
      durationMs ?? (tone === 'warn' ? 7500 : 4200),
    );
  }, []);

  // 初始化載入模板、卡片、圖片、書摘、裝置與字型狀態
  useEffect(() => {
    void (async () => {
      try {
        const [
          { templates: tpls, devices: devs },
          loadedCards,
          loadedAssets,
          loadedNotes,
          devStatus,
          fStatus,
        ] = await Promise.all([
          fetchTemplatesAndDevices(),
          fetchCards(),
          fetchAssets(),
          fetchReadingNotes(),
          fetchDeviceStatus(),
          fetchFontStatus(),
        ]);

        setTemplates(tpls);
        setDevices(devs);
        setCards(loadedCards);
        setAssets(loadedAssets);
        setReadingNotes(loadedNotes.notes);
        setReadingBooks(loadedNotes.books);
        setConnectedDevice(devStatus.device);
        setFontStatus(fStatus);

        const firstLibrary = loadedCards.find((c) => c.kind === 'library') ?? loadedCards[0];
        if (firstLibrary) {
          setSelectedCardId(firstLibrary.id);
          setTab(firstLibrary.kind);
        }
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '初始化失敗');
      }
    })();

    const unsubscribe = subscribeDeviceEvents((payload) => {
      setConnectedDevice(payload.device);
    });
    return unsubscribe;
  }, [showToast]);

  // 下載字型包期間輪詢進度
  useEffect(() => {
    if (!fontStatus?.downloading) return;
    const timer = window.setInterval(async () => {
      try {
        const next = await fetchFontStatus();
        setFontStatus(next);
        if (!next.downloading) {
          if (next.mode === 'curated') {
            showToast('ok', '策展開源字型包已就緒，預覽將自動使用開源字型。');
          } else if (next.error) {
            showToast('error', `字型包下載失敗（已維持系統字型）：${next.error}`);
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [fontStatus?.downloading, showToast]);

  const selectedCard = useMemo(
    () => cards.find((c) => c.id === selectedCardId) ?? null,
    [cards, selectedCardId],
  );

  const deckCards = useMemo(
    () =>
      cards
        .filter((c) => c.inDeck)
        .sort((a, b) => a.deckOrder - b.deckOrder || b.updatedAt.localeCompare(a.updatedAt)),
    [cards],
  );

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedCard?.templateId) ?? null,
    [templates, selectedCard?.templateId],
  );

  const effectiveDeviceId = connectedDevice?.model.id ?? selectedDeviceId;

  // Debounced 即時電子紙渲染預覽
  const previewKey = selectedCard
    ? JSON.stringify({
        t: selectedCard.templateId,
        d: effectiveDeviceId,
        a: selectedCard.assetId,
        data: selectedCard.data,
        fm: fontStatus?.mode,
      })
    : '';

  useEffect(() => {
    if (!selectedCard) {
      setPreviewUrl(null);
      setPreviewBlob(null);
      setRenderMeta(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setRendering(true);
      setRenderError(null);
      try {
        const { blob, meta } = await renderPreview(
          {
            templateId: selectedCard.templateId,
            deviceId: effectiveDeviceId,
            data: selectedCard.data,
            assetId: selectedCard.assetId,
          },
          controller.signal,
        );
        const nextUrl = URL.createObjectURL(blob);
        if (previewUrlRef.current) {
          URL.revokeObjectURL(previewUrlRef.current);
        }
        previewUrlRef.current = nextUrl;
        setPreviewUrl(nextUrl);
        setPreviewBlob(blob);
        setRenderMeta(meta);
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setRenderError(err instanceof Error ? err.message : '預覽渲染失敗');
      } finally {
        setRendering(false);
      }
    }, 160);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);

  const handleChangeCard = (patch: Partial<CardRecord>) => {
    if (!selectedCard) return;
    const cardId = selectedCard.id;
    const updatedLocal: CardRecord = {
      ...selectedCard,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    setCards((prev) => prev.map((c) => (c.id === cardId ? updatedLocal : c)));

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    pendingSaveRef.current = { cardId, card: updatedLocal };
    setSaving(true);
    saveTimerRef.current = window.setTimeout(async () => {
      const pending = pendingSaveRef.current;
      pendingSaveRef.current = null;
      if (!pending) {
        setSaving(false);
        return;
      }
      try {
        const saved = await updateCard(pending.cardId, {
          kind: pending.card.kind,
          title: pending.card.title,
          tags: pending.card.tags,
          data: pending.card.data,
          notesMarkdown: pending.card.notesMarkdown,
          assetId: pending.card.assetId,
          inDeck: pending.card.inDeck,
        });
        setCards((prev) => prev.map((c) => (c.id === pending.cardId ? saved : c)));
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '儲存失敗');
      } finally {
        setSaving(false);
      }
    }, 350);
  };

  const handleCreateCard = async (templateId: TemplateId, kind: CardKind, useSample = false) => {
    setPickerOpen(false);
    try {
      const created = await createCard({ kind, templateId, useSample });
      setCards((prev) => [created, ...prev]);
      setSelectedCardId(created.id);
      setTab(kind);
      showToast('ok', `已建立「${created.title}」`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '建立失敗');
    }
  };

  const handleDeleteCard = async (card: CardRecord) => {
    try {
      await deleteCard(card.id);
      const remaining = cards.filter((c) => c.id !== card.id);
      setCards(remaining);
      if (selectedCardId === card.id) {
        setSelectedCardId(remaining[0]?.id ?? null);
      }
      showToast('ok', `已刪除「${card.title}」`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '刪除失敗');
    }
  };

  const handlePromoteToLibrary = async () => {
    if (!selectedCard) return;
    try {
      const promoted = await promoteCard(selectedCard.id);
      setCards((prev) => prev.map((c) => (c.id === promoted.id ? promoted : c)));
      setTab('library');
      showToast('ok', `已將「${promoted.title}」收入卡片庫`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '操作失敗');
    }
  };

  const handleUploadImage = async (file: File) => {
    try {
      const asset = await uploadAsset(file);
      setAssets((prev) => [asset, ...prev.filter((a) => a.id !== asset.id)]);
      handleChangeCard({ assetId: asset.id });
      showToast('ok', `已載入圖片「${asset.filename}」`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '上傳失敗');
    }
  };

  const handleDeleteAsset = async (asset: AssetRecord) => {
    try {
      if (pendingSaveRef.current && pendingSaveRef.current.card.assetId === asset.id) {
        pendingSaveRef.current = {
          ...pendingSaveRef.current,
          card: { ...pendingSaveRef.current.card, assetId: null },
        };
      }
      const res = await deleteAsset(asset.id);
      const clearedSet = new Set(res.clearedCardIds);
      setAssets((prev) => prev.filter((a) => a.id !== asset.id));
      setCards((prev) =>
        prev.map((c) =>
          c.assetId === asset.id || clearedSet.has(c.id) ? { ...c, assetId: null } : c,
        ),
      );
      if (res.clearedCardIds.length > 0) {
        showToast(
          'ok',
          `已刪除圖片「${asset.filename}」，並將 ${res.clearedCardIds.length} 張引用卡片恢復為模板預設圖`,
        );
      } else {
        showToast('ok', `已刪除圖片「${asset.filename}」`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '刪除圖片失敗');
      throw err;
    }
  };

  const handleMoveDeckCard = async (cardId: string, dir: -1 | 1) => {
    const ids = deckCards.map((c) => c.id);
    const idx = ids.indexOf(cardId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= ids.length) return;
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    try {
      const reordered = await reorderDeck(ids);
      const orderMap = new Map(reordered.map((c) => [c.id, c.deckOrder]));
      setCards((prev) =>
        prev.map((c) => (orderMap.has(c.id) ? { ...c, deckOrder: orderMap.get(c.id)! } : c)),
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '排序失敗');
    }
  };

  const handleRemoveFromDeck = async (cardId: string) => {
    try {
      const saved = await updateCard(cardId, { inDeck: false });
      setCards((prev) => prev.map((c) => (c.id === cardId ? saved : c)));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '移出失敗');
    }
  };

  const handleDeploySingle = async () => {
    if (!selectedCard || !connectedDevice) return;
    setDeploying(true);
    try {
      const res = await deployToKobo({
        mode: 'single',
        cardId: selectedCard.id,
        data: selectedCard.data,
        assetId: selectedCard.assetId,
        ejectAfter,
      });
      if (res.eject && !res.eject.unmounted) {
        showToast(
          'warn',
          `已印製至 ${connectedDevice.model.name}（SHA-256 通過），但${res.eject.error ?? '自動退片失敗，請由 Finder 手動退出。'}`,
        );
      } else {
        showToast(
          'ok',
          `已印製至 ${connectedDevice.model.name}（${res.sync.elapsedMs}ms，SHA-256 通過）${res.eject?.unmounted ? '，並已安全退片！' : ''}`,
        );
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '部署失敗');
    } finally {
      setDeploying(false);
    }
  };

  const handleDeployDeck = async () => {
    if (!connectedDevice || deckCards.length === 0) return;
    setDeploying(true);
    try {
      const res = await deployToKobo({
        mode: 'deck',
        cardIds: deckCards.map((c) => c.id),
        ejectAfter,
      });
      if (res.eject && !res.eject.unmounted) {
        showToast(
          'warn',
          `已同步 ${res.sync.files.length} 張輪播海報至 ${connectedDevice.model.name}，但${res.eject.error ?? '自動退片失敗，請由 Finder 手動退出。'}`,
        );
      } else {
        showToast(
          'ok',
          `已同步 ${res.sync.files.length} 張輪播海報至 ${connectedDevice.model.name}${res.eject?.unmounted ? '，並已安全退片！' : ''}`,
        );
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '同步輪播組失敗');
    } finally {
      setDeploying(false);
    }
  };

  const handleRestoreKobo = async () => {
    setDeploying(true);
    try {
      const res = await restoreKobo(false);
      showToast('ok', `已一鍵還原 ${res.restore.restored.length} 張原始待機圖（${res.restore.elapsedMs}ms）`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '還原失敗');
    } finally {
      setDeploying(false);
    }
  };

  const handleEjectKobo = async () => {
    setDeploying(true);
    try {
      await ejectKobo();
      showToast('ok', 'Kobo 已安全退片，現在可以拔除 USB 檢視畫面！');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '退片失敗');
    } finally {
      setDeploying(false);
    }
  };

  const handleInstallFonts = async () => {
    try {
      const next = await installFonts();
      setFontStatus(next);
      showToast('ok', '開始於背景下載策展開源字型包，期間可照常編輯。');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '字型下載啟動失敗');
    }
  };

  const handleDownloadPng = () => {
    if (!previewBlob || !selectedCard) return;
    const url = URL.createObjectURL(previewBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedCard.templateId}-${selectedCard.id}.png`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── 管線 A：閱讀書摘庫操作 ──────────────────────────────────────────────────
  const handleSyncKoboNotes = async () => {
    setSyncingNotes(true);
    try {
      const res = await syncKoboReadingNotes();
      setReadingNotes(res.notes);
      setReadingBooks(res.books);
      const { created, updated, unchanged, total } = res.sync;
      if (total === 0) {
        showToast('warn', `已讀取 ${res.deviceName}，但目前裝置上沒有已下載書籍的劃線或筆記。`);
      } else {
        showToast(
          'ok',
          `已從 ${res.deviceName} 同步書摘：新增 ${created}、更新 ${updated}、未變更 ${unchanged} 筆。`,
        );
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '同步書摘失敗');
    } finally {
      setSyncingNotes(false);
    }
  };

  const handleToggleStarNote = async (note: ReadingNoteRecord) => {
    try {
      const res = await updateReadingNote(note.id, { starred: !note.starred });
      setReadingNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
      setReadingBooks(res.books);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '更新星號失敗');
    }
  };

  const handleUpdateNoteAnnotation = async (note: ReadingNoteRecord, annotation: string) => {
    try {
      const res = await updateReadingNote(note.id, { annotation });
      setReadingNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
      setReadingBooks(res.books);
      showToast('ok', '已更新書摘筆記');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '更新筆記失敗');
    }
  };

  const handleDeleteReadingNote = async (note: ReadingNoteRecord) => {
    try {
      const res = await deleteReadingNote(note.id);
      setReadingNotes((prev) => prev.filter((n) => n.id !== note.id));
      setReadingBooks(res.books);
      showToast('ok', '已從本機書摘庫移除');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '移除書摘失敗');
    }
  };

  const handleConvertNotesToCards = async (opts: {
    noteIds: string[];
    inDeck: boolean;
    align: ExcerptAlign;
    frameStyle: ExcerptFrame;
    openInStudio: boolean;
  }) => {
    setConvertingNotes(true);
    try {
      const res = await convertNotesToCards({
        noteIds: opts.noteIds,
        inDeck: opts.inDeck,
        align: opts.align,
        frameStyle: opts.frameStyle,
      });
      setCards((prev) => [...res.cards, ...prev]);
      // 更新書摘已製卡計數
      const idSet = new Set(opts.noteIds);
      setReadingNotes((prev) =>
        prev.map((n) => (idSet.has(n.id) ? { ...n, linkedCardCount: n.linkedCardCount + 1 } : n)),
      );

      if (opts.openInStudio && res.cards[0]) {
        setSelectedCardId(res.cards[0].id);
        setTab(opts.inDeck ? 'deck' : 'library');
        setWorkspace('studio');
        showToast('ok', `已建立 ${res.cards.length} 張活版書摘卡，可於印刷台微調與預覽！`);
      } else {
        showToast(
          'ok',
          `已建立 ${res.cards.length} 張書摘卡${opts.inDeck ? '並加入輪播組' : ''}（可切至「印刷台」預覽印製）`,
        );
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '轉製書摘卡失敗');
    } finally {
      setConvertingNotes(false);
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F7F5F0]">
      <TopBar
        workspace={workspace}
        onWorkspaceChange={setWorkspace}
        notesCount={readingNotes.length}
        device={connectedDevice}
        fontStatus={fontStatus}
        busyDeviceAction={deploying}
        onEject={() => void handleEjectKobo()}
        onRestore={() => void handleRestoreKobo()}
        onInstallFonts={() => void handleInstallFonts()}
      />

      {workspace === 'notes' ? (
        <ReadingNotesVault
          notes={readingNotes}
          books={readingBooks}
          connectedDevice={connectedDevice}
          syncing={syncingNotes}
          converting={convertingNotes}
          onSyncKobo={() => void handleSyncKoboNotes()}
          onToggleStar={(note) => void handleToggleStarNote(note)}
          onUpdateAnnotation={handleUpdateNoteAnnotation}
          onDeleteNote={(note) => void handleDeleteReadingNote(note)}
          onConvertToCards={(opts) => void handleConvertNotesToCards(opts)}
        />
      ) : (
        <main className="flex min-h-0 flex-1 overflow-hidden">
          <Sidebar
            tab={tab}
            onTabChange={setTab}
            cards={cards}
            deckCards={deckCards}
            templates={templates}
            selectedCardId={selectedCardId}
            search={search}
            onSearchChange={setSearch}
            templateFilter={templateFilter}
            onTemplateFilterChange={setTemplateFilter}
            onSelectCard={(card) => setSelectedCardId(card.id)}
            onOpenCreate={() => setPickerOpen(true)}
            onDeleteCard={(card) => void handleDeleteCard(card)}
            onMoveDeckCard={(id, dir) => void handleMoveDeckCard(id, dir)}
            onRemoveFromDeck={(id) => void handleRemoveFromDeck(id)}
            onDeployDeck={() => void handleDeployDeck()}
            canDeployDeck={Boolean(connectedDevice)}
            deploying={deploying}
          />

          {selectedCard && activeTemplate ? (
            <CardEditor
              card={selectedCard}
              cards={cards}
              template={activeTemplate}
              assets={assets}
              saving={saving}
              onChangeCard={handleChangeCard}
              onPromoteToLibrary={() => void handlePromoteToLibrary()}
              onUploadImage={handleUploadImage}
              onDeleteAsset={handleDeleteAsset}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-[#8A847A]">
              請從左側選擇一張卡片，或點選「新建卡片」開始排版。
            </div>
          )}

          <EinkPreview
            previewUrl={previewUrl}
            meta={renderMeta}
            loading={rendering}
            error={renderError}
            devices={devices}
            selectedDeviceId={selectedDeviceId}
            connectedDevice={connectedDevice}
            onSelectDeviceId={setSelectedDeviceId}
            ejectAfter={ejectAfter}
            onEjectAfterChange={setEjectAfter}
            deploying={deploying}
            onDeploySingle={() => void handleDeploySingle()}
            onDownloadPng={handleDownloadPng}
          />
        </main>
      )}

      <TemplatePicker
        open={pickerOpen}
        templates={templates}
        defaultKind={tab === 'memo' ? 'memo' : 'library'}
        onSelect={(tplId, kind, useSample) => void handleCreateCard(tplId, kind, useSample)}
        onClose={() => setPickerOpen(false)}
      />

      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 z-50 max-w-xl -translate-x-1/2 rounded-full border px-4 py-2 text-center text-xs font-medium shadow-lg ${
            toast.tone === 'ok'
              ? 'border-[#141414] bg-[#141414] text-[#F7F5F0]'
              : toast.tone === 'warn'
                ? 'border-[#C47C2B] bg-[#FFF8EC] text-[#7A4B10]'
                : 'border-[#B53B24] bg-[#B53B24] text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
