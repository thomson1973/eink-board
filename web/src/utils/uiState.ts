import type { ExcerptAlign, ExcerptFrame } from '../../../shared/types';
import type { SidebarTab } from '../components/Sidebar';
import type { WorkspaceMode } from '../components/TopBar';

const STORAGE_KEY = 'eink-board:ui-state:v1';

export interface PersistedUiState {
  workspace?: WorkspaceMode;
  tab?: SidebarTab;
  selectedCardId?: string | null;
  selectedDeviceId?: string;
  ejectAfter?: boolean;
  sidebarPinnedOpen?: boolean;
  sidebarOpenGroups?: Record<string, boolean>;
  notesSelectedBook?: string;
  notesDefaultAlign?: ExcerptAlign;
  notesDefaultFrame?: ExcerptFrame;
}

export interface NavState {
  workspace: WorkspaceMode;
  tab: SidebarTab;
  cardId: string | null;
}

export function loadUiState(): PersistedUiState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as PersistedUiState;
  } catch {
    return {};
  }
}

export function saveUiStatePatch(patch: Partial<PersistedUiState>): void {
  try {
    const current = loadUiState();
    const next: PersistedUiState = { ...current, ...patch };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors (private mode / quota)
  }
}

export function readNavFromUrl(): {
  hasParams: boolean;
  workspace?: WorkspaceMode;
  tab?: SidebarTab;
  cardId?: string;
} {
  try {
    const sp = new URLSearchParams(window.location.search);
    const view = sp.get('view');
    const tab = sp.get('tab');
    const card = sp.get('card');

    const result: {
      hasParams: boolean;
      workspace?: WorkspaceMode;
      tab?: SidebarTab;
      cardId?: string;
    } = {
      hasParams: sp.has('view') || sp.has('tab') || sp.has('card'),
    };

    if (view === 'notes' || view === 'studio') {
      result.workspace = view;
    }
    if (tab === 'library' || tab === 'deck') {
      result.tab = tab;
    }
    if (card && card.trim()) {
      result.cardId = card.trim();
    }
    return result;
  } catch {
    return { hasParams: false };
  }
}

export function buildUrlForNav(nav: NavState): string {
  const sp = new URLSearchParams();
  if (nav.workspace === 'notes') {
    sp.set('view', 'notes');
  } else {
    if (nav.tab === 'deck') {
      sp.set('tab', 'deck');
    }
    if (nav.cardId) {
      sp.set('card', nav.cardId);
    }
  }
  const qs = sp.toString();
  const basePath = window.location.pathname || '/';
  return qs ? `${basePath}?${qs}` : basePath;
}

export function syncNavToUrl(nav: NavState, mode: 'push' | 'replace'): void {
  try {
    const nextUrl = buildUrlForNav(nav);
    const currentUrl = `${window.location.pathname || '/'}${window.location.search}`;
    if (nextUrl === currentUrl) return;
    if (mode === 'push') {
      window.history.pushState(nav, '', nextUrl);
    } else {
      window.history.replaceState(nav, '', nextUrl);
    }
  } catch {
    // ignore history API errors
  }
}
