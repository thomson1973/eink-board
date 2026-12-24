import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  AppSettingsPatch,
  ArchiveImportResult,
  AssetRecord,
  CardExportFormat,
  CardRecord,
  ConnectedKoboDevice,
  DeviceSpec,
  ExcerptAlign,
  ExcerptFrame,
  FontPackStatus,
  ReadingNoteBookSummary,
  ReadingNoteRecord,
  RenderMeta,
  StorageOverview,
  TemplateId,
  TemplateMeta,
} from '../../shared/types';
import {
  convertNotesToCards,
  createCard,
  createManualDbBackup,
  deleteAsset,
  deleteCard,
  deleteReadingNote,
  deployToKobo,
  ejectKobo,
  exportCardFile,
  fetchAssets,
  fetchCards,
  fetchDeviceStatus,
  fetchFontStatus,
  fetchReadingNotes,
  fetchSettings,
  fetchStorageOverview,
  fetchTemplatesAndDevices,
  installFonts,
  renderPreview,
  reorderDeck,
  restoreKobo,
  subscribeDeviceEvents,
  syncKoboReadingNotes,
  updateCard,
  updateReadingNote,
  updateSettings,
  uploadAsset,
} from './api/client';
import { CardEditor } from './components/CardEditor';
import { ConfirmDialog } from './components/ConfirmDialog';
import { EinkPreview } from './components/EinkPreview';
import { ReadingNotesVault } from './components/ReadingNotesVault';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar, type SidebarTab } from './components/Sidebar';
import { TemplatePicker } from './components/TemplatePicker';
import { TopBar, type WorkspaceMode } from './components/TopBar';
import {
  loadUiState,
  type NavState,
  readNavFromUrl,
  saveUiStatePatch,
  syncNavToUrl,
} from './utils/uiState';

interface ToastState {
  tone: 'ok' | 'warn' | 'error';
  message: string;
}

export function App() {
  const initialBoot = useMemo(() => {
    const stored = loadUiState();
    const url = readNavFromUrl();
    const workspace: WorkspaceMode =
      url.workspace ?? (url.cardId || url.tab ? 'studio' : (stored.workspace ?? 'studio'));
    const tab: SidebarTab = url.tab ?? (url.cardId ? 'library' : (stored.tab ?? 'library'));
    const cardId: string | null = url.cardId ?? stored.selectedCardId ?? null;
    return {
      workspace,
      tab,
      cardId,
      selectedDeviceId: stored.selectedDeviceId ?? 'kobo-clara-2e',
      ejectAfter: stored.ejectAfter ?? true,
    };
  }, []);

  const [workspace, setWorkspace] = useState<WorkspaceMode>(initialBoot.workspace);
  const [templates, setTemplates] = useState<TemplateMeta[]>([]);
  const [devices, setDevices] = useState<DeviceSpec[]>([]);
  const [cards, setCards] = useState<CardRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [readingNotes, setReadingNotes] = useState<ReadingNoteRecord[]>([]);
  const [readingBooks, setReadingBooks] = useState<ReadingNoteBookSummary[]>([]);
  const [syncingNotes, setSyncingNotes] = useState(false);
  const [convertingNotes, setConvertingNotes] = useState(false);
  const [tab, setTab] = useState<SidebarTab>(initialBoot.tab);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(initialBoot.cardId);
  const [expandTemplateRequest, setExpandTemplateRequest] = useState<{
    templateId: TemplateId;
    seq: number;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appSettings, setAppSettings] = useState<AppSettings>({
    defaultDeviceId: initialBoot.selectedDeviceId,
    ejectAfterDeploy: initialBoot.ejectAfter,
    maxDbBackups: 10,
    notesDefaultAlign: 'left',
    notesDefaultFrame: 'corners',
    defaultBarcodeType: 'decorative',
    defaultBarcodeValue: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [storageOverview, setStorageOverview] = useState<StorageOverview | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);

  const [connectedDevice, setConnectedDevice] = useState<ConnectedKoboDevice | null>(null);
  const [selectedDeviceId, setSelectedDeviceIdState] = useState<string>(initialBoot.selectedDeviceId);
  const [fontStatus, setFontStatus] = useState<FontPackStatus | null>(null);
  const [assetRevision, setAssetRevision] = useState(0);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [renderMeta, setRenderMeta] = useState<RenderMeta | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<CardExportFormat | null>(null);
  const [ejectAfter, setEjectAfterState] = useState(initialBoot.ejectAfter);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingDeleteCard, setPendingDeleteCard] = useState<CardRecord | null>(null);
  const [pendingDeleteNote, setPendingDeleteNote] = useState<ReadingNoteRecord | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ cardId: string; card: CardRecord } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const cardsRef = useRef<CardRecord[]>([]);
  const navRef = useRef<NavState>({
    workspace: initialBoot.workspace,
    tab: initialBoot.tab,
    cardId: initialBoot.cardId,
  });

  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);

  useEffect(() => {
    navRef.current = { workspace, tab, cardId: selectedCardId };
  }, [workspace, tab, selectedCardId]);

  const navigate = useCallback(
    (patch: Partial<NavState>, historyMode: 'push' | 'replace' = 'push') => {
      const next: NavState = {
        workspace: patch.workspace !== undefined ? patch.workspace : navRef.current.workspace,
        tab: patch.tab !== undefined ? patch.tab : navRef.current.tab,
        cardId: patch.cardId !== undefined ? patch.cardId : navRef.current.cardId,
      };
      navRef.current = next;
      setWorkspace(next.workspace);
      setTab(next.tab);
      setSelectedCardId(next.cardId);
      saveUiStatePatch({
        workspace: next.workspace,
        tab: next.tab,
        selectedCardId: next.cardId,
      });
      syncNavToUrl(next, historyMode);
    },
    [],
  );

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

  const persistSettingsPatch = useCallback(
    async (patch: AppSettingsPatch, options?: { silent?: boolean }) => {
      setAppSettings((prev) => ({ ...prev, ...patch }));
      if (patch.defaultDeviceId !== undefined) {
        setSelectedDeviceIdState(patch.defaultDeviceId);
        saveUiStatePatch({ selectedDeviceId: patch.defaultDeviceId });
      }
      if (patch.ejectAfterDeploy !== undefined) {
        setEjectAfterState(patch.ejectAfterDeploy);
        saveUiStatePatch({ ejectAfter: patch.ejectAfterDeploy });
      }
      if (patch.notesDefaultAlign !== undefined) {
        saveUiStatePatch({ notesDefaultAlign: patch.notesDefaultAlign });
      }
      if (patch.notesDefaultFrame !== undefined) {
        saveUiStatePatch({ notesDefaultFrame: patch.notesDefaultFrame });
      }

      setSavingSettings(true);
      try {
        const saved = await updateSettings(patch);
        setAppSettings(saved);
      } catch (err) {
        if (!options?.silent) {
          showToast('error', err instanceof Error ? err.message : '儲存設定失敗');
        }
        // 若儲存失敗則重新與伺服器同步，避免畫面與資料庫狀態不一致
        void fetchSettings()
          .then((fresh) => {
            setAppSettings(fresh);
            setSelectedDeviceIdState(fresh.defaultDeviceId);
            setEjectAfterState(fresh.ejectAfterDeploy);
          })
          .catch(() => {});
      } finally {
        setSavingSettings(false);
      }
    },
    [showToast],
  );

  const setSelectedDeviceId = useCallback(
    (id: string) => {
      void persistSettingsPatch({ defaultDeviceId: id }, { silent: true });
    },
    [persistSettingsPatch],
  );

  const setEjectAfter = useCallback(
    (v: boolean) => {
      void persistSettingsPatch({ ejectAfterDeploy: v }, { silent: true });
    },
    [persistSettingsPatch],
  );

  const refreshStorageOverview = useCallback(async () => {
    setLoadingStorage(true);
    setStorageError(null);
    try {
      const overview = await fetchStorageOverview();
      setStorageOverview(overview);
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : '讀取儲存空間資訊失敗');
    } finally {
      setLoadingStorage(false);
    }
  }, []);

  const handleOpenSettings = useCallback(() => {
    setSettingsOpen(true);
    void refreshStorageOverview();
  }, [refreshStorageOverview]);

  const handleCreateManualBackup = useCallback(async () => {
    setCreatingBackup(true);
    try {
      const res = await createManualDbBackup();
      setStorageOverview(res.storage);
      showToast('ok', `已建立資料庫快照：${res.backup.filename}`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '建立資料庫備份失敗');
    } finally {
      setCreatingBackup(false);
    }
  }, [showToast]);

  const handleArchiveImported = useCallback(
    async (result: ArchiveImportResult) => {
      try {
        const [loadedCards, loadedAssets, loadedNotes, loadedSettings, overview] =
          await Promise.all([
            fetchCards(),
            fetchAssets(),
            fetchReadingNotes(),
            fetchSettings().catch(() => null),
            fetchStorageOverview().catch(() => null),
          ]);

        setCards(loadedCards);
        setAssets(loadedAssets);
        setAssetRevision((v) => v + 1);
        setReadingNotes(loadedNotes.notes);
        setReadingBooks(loadedNotes.books);

        if (loadedSettings) {
          setAppSettings(loadedSettings);
          setSelectedDeviceIdState(loadedSettings.defaultDeviceId);
          setEjectAfterState(loadedSettings.ejectAfterDeploy);
          saveUiStatePatch({
            selectedDeviceId: loadedSettings.defaultDeviceId,
            ejectAfter: loadedSettings.ejectAfterDeploy,
            notesDefaultAlign: loadedSettings.notesDefaultAlign,
            notesDefaultFrame: loadedSettings.notesDefaultFrame,
          });
        }
        if (overview) {
          setStorageOverview(overview);
        }

        const currId = navRef.current.cardId;
        const resolved =
          (currId ? loadedCards.find((c) => c.id === currId) : undefined) ??
          loadedCards.find((c) => c.pinned) ??
          loadedCards[0] ??
          null;
        navigate({ cardId: resolved?.id ?? null }, 'replace');

        const { cards: c, readingNotes: n, assets: a } = result.applied;
        showToast(
          'ok',
          `封存匯入完成（卡片 +${c.created}/~${c.updated}${c.duplicated > 0 ? `/副本 ${c.duplicated}` : ''}、書摘 +${n.created}/~${n.updated}、圖片 +${a.created}）`,
        );
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '重新載入匯入資料失敗');
      }
    },
    [navigate, showToast],
  );

  const requestExpandTemplate = useCallback((templateId: TemplateId) => {
    setExpandTemplateRequest((prev) => ({ templateId, seq: (prev?.seq ?? 0) + 1 }));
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
          loadedSettings,
        ] = await Promise.all([
          fetchTemplatesAndDevices(),
          fetchCards(),
          fetchAssets(),
          fetchReadingNotes(),
          fetchDeviceStatus(),
          fetchFontStatus(),
          fetchSettings().catch(() => null),
        ]);

        setTemplates(tpls);
        setDevices(devs);
        setCards(loadedCards);
        setAssets(loadedAssets);
        setAssetRevision((v) => v + 1);
        setReadingNotes(loadedNotes.notes);
        setReadingBooks(loadedNotes.books);
        setConnectedDevice(devStatus.device);
        setFontStatus(fStatus);

        if (loadedSettings) {
          setAppSettings(loadedSettings);
          setSelectedDeviceIdState(loadedSettings.defaultDeviceId);
          setEjectAfterState(loadedSettings.ejectAfterDeploy);
          saveUiStatePatch({
            selectedDeviceId: loadedSettings.defaultDeviceId,
            ejectAfter: loadedSettings.ejectAfterDeploy,
            notesDefaultAlign: loadedSettings.notesDefaultAlign,
            notesDefaultFrame: loadedSettings.notesDefaultFrame,
          });
        } else if (devs.length > 0 && !devs.some((d) => d.id === initialBoot.selectedDeviceId)) {
          setSelectedDeviceIdState(devs[0].id);
          saveUiStatePatch({ selectedDeviceId: devs[0].id });
        }

        const requestedId = navRef.current.cardId;
        const resolvedCard =
          (requestedId ? loadedCards.find((c) => c.id === requestedId) : undefined) ??
          loadedCards.find((c) => c.pinned) ??
          loadedCards[0] ??
          null;

        navigate({ cardId: resolvedCard?.id ?? null }, 'replace');
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '初始化失敗');
      }
    })();

    const unsubscribe = subscribeDeviceEvents((payload) => {
      setConnectedDevice(payload.device);
    });
    return unsubscribe;
  }, [initialBoot.selectedDeviceId, navigate, showToast]);

  // 監聽瀏覽器上一頁 / 下一頁，同步工作區、分頁與選中卡片
  useEffect(() => {
    const onPopState = () => {
      const url = readNavFromUrl();
      const currentCards = cardsRef.current;
      const nextWorkspace: WorkspaceMode =
        url.workspace ?? (url.cardId || url.tab ? 'studio' : 'studio');
      const nextTab: SidebarTab = url.tab ?? 'library';
      const candidateCardId = url.cardId ?? navRef.current.cardId;
      const resolvedCard =
        (candidateCardId ? currentCards.find((c) => c.id === candidateCardId) : undefined) ??
        currentCards.find((c) => c.pinned) ??
        currentCards[0] ??
        null;

      const next: NavState = {
        workspace: nextWorkspace,
        tab: nextTab,
        cardId: resolvedCard?.id ?? null,
      };
      navRef.current = next;
      setWorkspace(next.workspace);
      setTab(next.tab);
      setSelectedCardId(next.cardId);
      saveUiStatePatch({
        workspace: next.workspace,
        tab: next.tab,
        selectedCardId: next.cardId,
      });
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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
        ar: assetRevision,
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
          pinned: pending.card.pinned,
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

  const handleCreateCard = async (templateId: TemplateId, useSample = false) => {
    setPickerOpen(false);
    try {
      const created = await createCard({ kind: 'library', templateId, useSample });
      setCards((prev) => [created, ...prev]);
      requestExpandTemplate(created.templateId);
      navigate({ workspace: 'studio', tab: 'library', cardId: created.id }, 'push');
      setSearch('');
      showToast('ok', `已建立「${created.title}」`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '建立失敗');
    }
  };

  const handleTogglePin = async (card: CardRecord) => {
    const nextPinned = !card.pinned;
    if (pendingSaveRef.current && pendingSaveRef.current.cardId === card.id) {
      pendingSaveRef.current = {
        ...pendingSaveRef.current,
        card: { ...pendingSaveRef.current.card, pinned: nextPinned },
      };
    }
    setCards((prev) => prev.map((c) => (c.id === card.id ? { ...c, pinned: nextPinned } : c)));
    try {
      const saved = await updateCard(card.id, { pinned: nextPinned });
      setCards((prev) => prev.map((c) => (c.id === card.id ? saved : c)));
      showToast('ok', nextPinned ? `已將「${saved.title}」釘選至常用` : `已取消釘選「${saved.title}」`);
    } catch (err) {
      setCards((prev) => prev.map((c) => (c.id === card.id ? card : c)));
      showToast('error', err instanceof Error ? err.message : '更新釘選狀態失敗');
    }
  };

  const handleDeleteCard = async (card: CardRecord) => {
    setDeletingItem(true);
    try {
      await deleteCard(card.id);
      const remaining = cards.filter((c) => c.id !== card.id);
      setCards(remaining);
      if (selectedCardId === card.id) {
        navigate({ cardId: remaining[0]?.id ?? null }, 'replace');
      }
      setPendingDeleteCard(null);
      showToast('ok', `已刪除「${card.title}」`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '刪除失敗');
    } finally {
      setDeletingItem(false);
    }
  };

  const handleUploadAsset = async (file: File): Promise<AssetRecord | null> => {
    try {
      const asset = await uploadAsset(file);
      setAssets((prev) => [asset, ...prev.filter((a) => a.id !== asset.id)]);
      showToast('ok', `已載入圖片「${asset.filename}」`);
      return asset;
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '上傳失敗');
      return null;
    }
  };

  const handleUploadImage = async (file: File) => {
    const asset = await handleUploadAsset(file);
    if (asset) {
      handleChangeCard({ assetId: asset.id });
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
      setAssets((prev) => prev.filter((a) => a.id !== asset.id));
      setAssetRevision((v) => v + 1);
      setCards((prev) =>
        prev.map((c) => (c.assetId === asset.id ? { ...c, assetId: null } : c)),
      );
      if (res.clearedCardIds.length > 0) {
        showToast(
          'ok',
          `已刪除圖片「${asset.filename}」，並更新 ${res.clearedCardIds.length} 張引用卡片`,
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

  const handleExportCard = async (format: 'pdf' | 'markdown' | 'html') => {
    if (!selectedCard) return;
    setExportingFormat(format);
    try {
      const res = await exportCardFile(format, {
        cardId: selectedCard.id,
        templateId: selectedCard.templateId,
        kind: selectedCard.kind,
        title: selectedCard.title,
        tags: selectedCard.tags,
        data: selectedCard.data,
        notesMarkdown: selectedCard.notesMarkdown,
        assetId: selectedCard.assetId,
        pinned: selectedCard.pinned,
        inDeck: selectedCard.inDeck,
        deviceId: effectiveDeviceId,
      });
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      const formatLabel =
        format === 'pdf'
          ? `向量 PDF${res.pages && res.pages > 1 ? `（共 ${res.pages} 頁）` : ''}`
          : format === 'markdown'
            ? 'Markdown'
            : '離線 HTML';
      showToast('ok', `已匯出 ${formatLabel}：${res.filename}`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '匯出卡片失敗');
    } finally {
      setExportingFormat(null);
    }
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
    setDeletingItem(true);
    try {
      const res = await deleteReadingNote(note.id);
      setReadingNotes((prev) => prev.filter((n) => n.id !== note.id));
      setReadingBooks(res.books);
      setPendingDeleteNote(null);
      showToast('ok', '已從本機書摘庫移除');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '移除書摘失敗');
    } finally {
      setDeletingItem(false);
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
        requestExpandTemplate(res.cards[0].templateId);
        navigate(
          {
            workspace: 'studio',
            tab: opts.inDeck ? 'deck' : 'library',
            cardId: res.cards[0].id,
          },
          'push',
        );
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
        onWorkspaceChange={(mode) => navigate({ workspace: mode }, 'push')}
        notesCount={readingNotes.length}
        device={connectedDevice}
        fontStatus={fontStatus}
        busyDeviceAction={deploying}
        onEject={() => void handleEjectKobo()}
        onRestore={() => void handleRestoreKobo()}
        onInstallFonts={() => void handleInstallFonts()}
        onOpenSettings={handleOpenSettings}
      />

      {workspace === 'notes' ? (
        <ReadingNotesVault
          notes={readingNotes}
          books={readingBooks}
          connectedDevice={connectedDevice}
          syncing={syncingNotes}
          converting={convertingNotes}
          defaultAlign={appSettings.notesDefaultAlign}
          defaultFrame={appSettings.notesDefaultFrame}
          onChangeDefaultAlign={(align) =>
            void persistSettingsPatch({ notesDefaultAlign: align }, { silent: true })
          }
          onChangeDefaultFrame={(frame) =>
            void persistSettingsPatch({ notesDefaultFrame: frame }, { silent: true })
          }
          onSyncKobo={() => void handleSyncKoboNotes()}
          onToggleStar={(note) => void handleToggleStarNote(note)}
          onUpdateAnnotation={handleUpdateNoteAnnotation}
          onDeleteNote={(note) => setPendingDeleteNote(note)}
          onConvertToCards={(opts) => void handleConvertNotesToCards(opts)}
        />
      ) : (
        <main className="flex min-h-0 flex-1 overflow-hidden">
          <Sidebar
            tab={tab}
            onTabChange={(nextTab) => navigate({ tab: nextTab }, 'push')}
            cards={cards}
            deckCards={deckCards}
            templates={templates}
            selectedCardId={selectedCardId}
            expandTemplateRequest={expandTemplateRequest}
            search={search}
            onSearchChange={setSearch}
            onSelectCard={(card) => navigate({ cardId: card.id }, 'push')}
            onOpenCreate={() => setPickerOpen(true)}
            onQuickCreateTemplate={(tplId) => void handleCreateCard(tplId, false)}
            onTogglePin={(card) => void handleTogglePin(card)}
            onDeleteCard={(card) => setPendingDeleteCard(card)}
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
              defaultBarcode={{
                type: appSettings.defaultBarcodeType,
                value: appSettings.defaultBarcodeValue,
              }}
              previewDevice={devices.find((d) => d.id === selectedDeviceId) ?? devices[0]}
              onChangeCard={handleChangeCard}
              onUploadImage={handleUploadImage}
              onUploadAsset={handleUploadAsset}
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
            canExportCard={Boolean(selectedCard)}
            exportingFormat={exportingFormat}
            onExportCard={(format) => void handleExportCard(format)}
          />
        </main>
      )}

      <TemplatePicker
        open={pickerOpen}
        templates={templates}
        onSelect={(tplId, useSample) => void handleCreateCard(tplId, useSample)}
        onClose={() => setPickerOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        settings={appSettings}
        savingSettings={savingSettings}
        devices={devices}
        storage={storageOverview}
        loadingStorage={loadingStorage}
        storageError={storageError}
        creatingBackup={creatingBackup}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={(patch) => void persistSettingsPatch(patch)}
        onRefreshStorage={() => void refreshStorageOverview()}
        onCreateBackup={() => void handleCreateManualBackup()}
        onOpenNotesWorkspace={() => navigate({ workspace: 'notes' }, 'push')}
        onArchiveImported={(result) => void handleArchiveImported(result)}
        onNotify={(tone, message) => showToast(tone, message)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteCard)}
        title="確定要刪除這張卡片？"
        subtitle={
          pendingDeleteCard
            ? `${pendingDeleteCard.title}${
                templates.find((t) => t.id === pendingDeleteCard.templateId)?.categoryLabel
                  ? ` · ${templates.find((t) => t.id === pendingDeleteCard.templateId)?.categoryLabel}`
                  : ''
              }`
            : undefined
        }
        warning={
          pendingDeleteCard &&
          (pendingDeleteCard.inDeck || pendingDeleteCard.notesMarkdown.trim().length > 0) ? (
            <ul className="list-disc space-y-1 pl-4">
              {pendingDeleteCard.inDeck && <li>此卡片目前位於輪播組，刪除後會一併自輪播組移除。</li>}
              {pendingDeleteCard.notesMarkdown.trim().length > 0 && (
                <li>
                  此卡片包含 {pendingDeleteCard.notesMarkdown.trim().length}{' '}
                  字完整詳細筆記，將一併永久移除。
                </li>
              )}
            </ul>
          ) : undefined
        }
        description="刪除後此卡片內容將永久移除且無法復原（已上傳的圖片資產會保留於圖片庫中）。"
        confirmLabel="確認刪除卡片"
        busy={deletingItem}
        onCancel={() => setPendingDeleteCard(null)}
        onConfirm={() => {
          if (pendingDeleteCard) void handleDeleteCard(pendingDeleteCard);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteNote)}
        title="確定要從本機書摘庫移除這筆書摘？"
        subtitle={
          pendingDeleteNote
            ? `《${pendingDeleteNote.bookTitle}》${pendingDeleteNote.author ? ` · ${pendingDeleteNote.author}` : ''}`
            : undefined
        }
        warning={
          pendingDeleteNote?.annotation.trim()
            ? '此書摘包含你補寫或同步的個人筆記，移除後將一併自本機書摘庫刪除。'
            : undefined
        }
        description={
          pendingDeleteNote ? (
            <div className="space-y-1.5">
              {pendingDeleteNote.quoteText && (
                <p className="font-editorial line-clamp-3 text-[#141414]">
                  「{pendingDeleteNote.quoteText}」
                </p>
              )}
              <p className="text-[11px] text-[#6B665E]">
                僅從本機書摘庫移除，不會影響 Kobo 閱讀器原檔或已轉製的書摘卡。
              </p>
            </div>
          ) : undefined
        }
        confirmLabel="確認移除書摘"
        busyLabel="移除中..."
        busy={deletingItem}
        onCancel={() => setPendingDeleteNote(null)}
        onConfirm={() => {
          if (pendingDeleteNote) void handleDeleteReadingNote(pendingDeleteNote);
        }}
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
