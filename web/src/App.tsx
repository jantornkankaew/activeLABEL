import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  BarChart3,
  Barcode,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  Grid2X2,
  HardDrive,
  History,
  Home,
  Image as ImageIcon,
  Layers,
  Lock,
  Magnet,
  Maximize,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Plus,
  Printer,
  QrCode,
  Radio,
  Redo2,
  RotateCcw,
  Save,
  Shapes,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Undo2,
  Unlock,
  WrapText,
  X,
} from 'lucide-react';
import {
  aiPropose,
  aiProposeReference,
  applyDppLabel,
  executeCommands,
  fetchWorkspaceState,
  getAiStatus,
  getDocumentState,
  loadDocument,
  redoDocument,
  resetDocument,
  saveWorkspaceState,
  setAiConfig,
  undoDocument,
} from './bridge';
import { AiChatPanel } from './chat/AiChatPanel';
import { DeleteConfirmDialog } from './editor/DeleteConfirmDialog';
import { DppDialog } from './editor/DppDialog';
import { FontPickerDropdown } from './editor/FontPickerDropdown';
import { computeAutoHriFontMm, fromMm } from './editor/anchorUtils';
import { buildThaiFdaSvg, extractThaiFdaNumber, symbolToDataUrl } from './editor/symbols';
import { Inspector } from './editor/Inspector';
import { LabelCanvas } from './editor/LabelCanvas';
import { resolveDataBinding } from './editor/dataBinding';
import { buildMultiAcrossDocument, validatePaperAndLabelLayout } from './editor/paperLayout';
import { analyzePrintQuality } from './editor/printQualityAnalyzer';
import { BrandLogo } from './editor/BrandLogo';
import { SymbolPickerPopover } from './editor/SymbolPickerPopover';
import { SelectField } from './components/SelectField';
import { NumberField } from './components/NumberField';
import { StartScreen, dedupeRecentJobs, type RecentJobEntry } from './editor/StartScreen';
import { VersionHistoryModal } from './editor/VersionHistoryModal';
import { PlatformToolsDialog } from './editor/PlatformToolsDialog';
import { PrintDialog } from './printing/PrintDialog';
import { SupplyDashboardPage } from './printing/SupplyDashboardPage';
import { AuthModal } from './auth/AuthModal';
import { AuthPage } from './auth/AuthPage';
import { UpgradeModal } from './auth/UpgradeModal';
import { LandingPage } from './landing/LandingPage';
import {
  STUDIO_SESSION_KEY,
  createGuestSession,
  deleteCloudLabel,
  hasStudioFeature,
  listCloudLabels,
  loadStudioSession,
  loginStudioAccount,
  logoutStudioAccount,
  refreshStudioSession,
  saveCloudLabel,
  type StudioApiError,
  type StudioSession,
} from './auth/studioAuth';
import type {
  AiProposal,
  AiStatusDto,
  Command,
  DocumentStateDto,
  Kind,
  LabelDocument,
  LabelObject,
  LabelVersionEntry,
  PendingPlacement,
  Symbology,
  TextAlign,
} from './types';

function runSmoothTransition(update: () => void, dir: 'forward' | 'back' = 'forward') {
  document.documentElement.dataset.navDir = dir;
  const docAny = document as Document & {
    startViewTransition?: (cb: () => void) => void;
  };
  if (
    typeof docAny.startViewTransition === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    docAny.startViewTransition(() => {
      flushSync(update);
    });
  } else {
    update();
  }
}

function summarizeCommands(commands: Command[], doc?: LabelDocument | null): string {
  const parts: string[] = [];
  for (const c of commands) {
    if (c.op === 'setTitle') parts.push(`เปลี่ยนชื่อเป็น "${c.title}"`);
    else if (c.op === 'resize') parts.push(`ปรับขนาด ${c.width} × ${c.height} mm`);
    else if (c.op === 'add') parts.push(`เพิ่ม ${c.object.name || c.object.kind}`);
    else if (c.op === 'remove') {
      const target = doc?.objects.find((o) => o.id === c.id);
      parts.push(`ลบ ${target?.name || c.id}`);
    } else if (c.op === 'update') {
      const target = doc?.objects.find((o) => o.id === c.id);
      parts.push(`แก้ไข ${target?.name || c.id}`);
    }
  }
  return Array.from(new Set(parts)).join(', ') || 'อัปเดตเอกสาร';
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const App: React.FC = () => {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const studioRef = useRef<HTMLElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1000, height: 600 });
  const [docState, setDocState] = useState<DocumentStateDto | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoomPct, setZoomPct] = useState<number | null>(null);
  const [pendingProposal, setPendingProposal] = useState<AiProposal | null>(null);
  const [recentAiHighlights, setRecentAiHighlights] = useState<{
    addedIds: string[];
    updatedIds: string[];
  } | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatusDto>({ configured: false });
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [symbolsOpen, setSymbolsOpen] = useState(false);
  const [showSupplyModal, setShowSupplyModal] = useState(false);
  const [showDppModal, setShowDppModal] = useState(false);
  const [showToolsModal, setShowToolsModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showQualityPopover, setShowQualityPopover] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [studioSession, setStudioSession] = useState<StudioSession | null>(() => loadStudioSession());
  const [sessionVerifying, setSessionVerifying] = useState<boolean>(() => {
    const cached = loadStudioSession();
    return Boolean(cached && cached.mode === 'account' && cached.token);
  });
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const lastVerifyAtRef = useRef<number>(0);
  const [unauthView, setUnauthView] = useState<'landing' | 'auth'>('landing');
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [authModalTab, setAuthModalTab] = useState<'login' | 'register'>('login');
  const [authPreselectedPlan, setAuthPreselectedPlan] = useState<string | undefined>(undefined);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const [saveModalMode, setSaveModalMode] = useState<'save' | 'saveAs'>('save');
  const [isSavedFile, setIsSavedFile] = useState(true);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingLeaveTarget, setPendingLeaveTarget] = useState<'overview' | 'settings' | null>(null);
  const [saveLocation, setSaveLocation] = useState<'local' | 'cloud'>('local');
  const [saveNameDraft, setSaveNameDraft] = useState('');
  const [saveTargetDraft, setSaveTargetDraft] = useState<'local' | 'cloud'>('local');
  const [showPrintDialog, setShowPrintDialog] = useState(false);
  const [authorName, setAuthorName] = useState<string>(() => {
    try {
      return localStorage.getItem('activelable.authorName.v1') || 'Operator';
    } catch {
      return 'Operator';
    }
  });
  const [versionsByDocId, setVersionsByDocId] = useState<Record<string, LabelVersionEntry[]>>(() => {
    try {
      const raw = localStorage.getItem('activelable.versions.v1');
      if (raw) return JSON.parse(raw) as Record<string, LabelVersionEntry[]>;
    } catch {
      // ignore
    }
    return {};
  });
  const [externalUpdate, setExternalUpdate] = useState<{ revision: number; author: string } | null>(null);
  const [printCopies, setPrintCopies] = useState(1);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [pendingPlacement, setPendingPlacement] = useState<PendingPlacement | null>(null);
  const [pendingDelete, setPendingDelete] = useState<LabelObject | null>(null);
  const [zoomDraft, setZoomDraft] = useState<string | null>(null);
  const [showStartScreen, setShowStartScreen] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('activelable.inDesigner.v1') !== '1';
    } catch {
      return true;
    }
  });
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [startNav, setStartNav] = useState<'overview' | 'settings'>('overview');
  const [recentJobs, setRecentJobs] = useState<RecentJobEntry[]>(() => {
    try {
      const raw = localStorage.getItem('activelable.recent.v2');
      if (raw) return dedupeRecentJobs(JSON.parse(raw) as RecentJobEntry[]);
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    Promise.all([getDocumentState(), fetchWorkspaceState()])
      .then(async ([localDto, remoteWs]) => {
        let finalDto = localDto;
        if (remoteWs?.activeDoc && typeof remoteWs.activeDoc.id === 'string') {
          finalDto = await loadDocument(remoteWs.activeDoc);
        }
        setDocState(finalDto);
        if (remoteWs && Array.isArray(remoteWs.recentJobs) && remoteWs.recentJobs.length > 0) {
          const synced = dedupeRecentJobs(remoteWs.recentJobs as RecentJobEntry[]);
          setRecentJobs(synced);
          try {
            localStorage.setItem('activelable.recent.v2', JSON.stringify(synced));
          } catch {
            // ignore
          }
        } else {
          setRecentJobs((prev) =>
            prev.length > 0
              ? prev
              : [{ id: finalDto.document.id, updatedAt: Date.now(), source: 'local', doc: finalDto.document }],
          );
        }
        if (remoteWs?.versionsByDocId && typeof remoteWs.versionsByDocId === 'object') {
          const syncedVersions = remoteWs.versionsByDocId as Record<string, LabelVersionEntry[]>;
          setVersionsByDocId(syncedVersions);
          try {
            localStorage.setItem('activelable.versions.v1', JSON.stringify(syncedVersions));
          } catch {
            // ignore
          }
        }
      })
      .catch((e) => setErrorBanner(String(e)));
    getAiStatus().then(setAiStatus).catch(() => {});

    // Strict server-side session verification on every app launch (zero flash of Studio if revoked/cancelled/locked)
    const cached = loadStudioSession();
    if (cached && cached.mode === 'account' && cached.token) {
      lastVerifyAtRef.current = Date.now();
      refreshStudioSession(cached)
        .then(async (nextSession) => {
          setStudioSession(nextSession);
          setAuthNotice(null);
          setSessionVerifying(false);
          if (!nextSession.localOnly) {
            try {
              const { labels, entitlements } = await listCloudLabels(nextSession);
              setStudioSession((prev) => (prev ? { ...prev, entitlements, localOnly: false } : prev));
              if (labels.length > 0) {
                setRecentJobs((prev) => {
                  const cloudEntries: RecentJobEntry[] = labels.map((l) => ({
                    id: l.id,
                    updatedAt: l.updatedAt * 1000,
                    source: 'cloud',
                    isDraft: false,
                    doc: l.doc,
                  }));
                  const merged = dedupeRecentJobs([...cloudEntries, ...prev]).slice(0, 50);
                  try {
                    localStorage.setItem('activelable.recent.v2', JSON.stringify(merged));
                  } catch {
                    // ignore
                  }
                  return merged;
                });
              }
            } catch {
              // ignore transient label sync errors
            }
          }
        })
        .catch((err) => {
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'เซสชันหมดอายุหรือถูกยกเลิก กรุณาเข้าสู่ระบบใหม่';
          setStudioSession(null);
          setShowStartScreen(true);
          setShowAuthModal(false);
          setAuthNotice(msg);
          setAuthModalTab('login');
          setUnauthView('auth');
          setSessionVerifying(false);
        });
    } else {
      setSessionVerifying(false);
    }
  }, []);

  // Live re-validation on tab visibility, focus, reconnect, and every 5 minutes + cross-tab logout sync
  useEffect(() => {
    const forceLogout = (message: string) => {
      setStudioSession(null);
      setShowStartScreen(true);
      setShowAuthModal(false);
      setAuthNotice(message);
      setAuthModalTab('login');
      setUnauthView('auth');
    };

    const verifyActiveSession = (force = false) => {
      const current = loadStudioSession();
      if (!current || current.mode !== 'account' || !current.token) return;
      const now = Date.now();
      if (!force && now - lastVerifyAtRef.current < 15_000) return;
      lastVerifyAtRef.current = now;
      refreshStudioSession(current)
        .then((nextSession) => {
          setStudioSession(nextSession);
        })
        .catch((err) => {
          const e = err as StudioApiError;
          forceLogout(
            e.message || 'เซสชันของคุณถูกยกเลิกหรือบัญชีถูกระงับ กรุณาเข้าสู่ระบบใหม่',
          );
        });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') verifyActiveSession(false);
    };
    const onFocus = () => verifyActiveSession(false);
    const onOnline = () => verifyActiveSession(true);
    const onStorage = (e: StorageEvent) => {
      if (e.key === STUDIO_SESSION_KEY && !e.newValue) {
        setStudioSession(null);
        setShowStartScreen(true);
        setShowAuthModal(false);
        setUnauthView('landing');
      }
    };

    const interval = window.setInterval(() => verifyActiveSession(true), 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const syncAfterAuth = async (session: StudioSession) => {
    setStudioSession(session);
    setAuthNotice(null);
    setSessionVerifying(false);
    setShowAuthModal(false);
    lastVerifyAtRef.current = Date.now();
    if (session.mode === 'account' && session.token) {
      try {
        const { labels, entitlements } = await listCloudLabels(session);
        setStudioSession((prev) => (prev ? { ...prev, entitlements, localOnly: false } : prev));
        if (labels.length > 0) {
          setRecentJobs((prev) => {
            const cloudEntries: RecentJobEntry[] = labels.map((l) => ({
              id: l.id,
              updatedAt: l.updatedAt * 1000,
              source: 'cloud',
              isDraft: false,
              doc: l.doc,
            }));
            const merged = dedupeRecentJobs([...cloudEntries, ...prev]).slice(0, 50);
            try {
              localStorage.setItem('activelable.recent.v2', JSON.stringify(merged));
            } catch {
              // ignore
            }
            return merged;
          });
        }
      } catch {
        // graceful local fallback
      }
    }
  };

  const handleDeleteRecentJob = async (jobId: string) => {
    setRecentJobs((prev) => {
      const next = prev.filter((item) => item.id !== jobId);
      try {
        localStorage.setItem('activelable.recent.v2', JSON.stringify(next));
      } catch {
        // ignore
      }
      saveWorkspaceState({ recentJobs: next });
      return next;
    });
    if (studioSession?.mode === 'account' && studioSession.token) {
      try {
        const entitlements = await deleteCloudLabel(studioSession, jobId);
        setStudioSession((prev) => (prev ? { ...prev, entitlements } : prev));
      } catch {
        // ignore offline delete error
      }
    }
  };

  const tryPersistCloudLabel = async (doc: LabelDocument): Promise<boolean> => {
    if (!studioSession || studioSession.mode !== 'account' || !studioSession.token) {
      return true;
    }
    try {
      const { entitlements } = await saveCloudLabel(studioSession, doc, 'personal');
      setStudioSession((prev) => (prev ? { ...prev, entitlements, localOnly: false } : prev));
      return true;
    } catch (err) {
      const e = err as StudioApiError;
      if (e.code === 'QUOTA_EXCEEDED' || e.code === 'FEATURE_LOCKED') {
        if (e.entitlements) {
          setStudioSession((prev) => (prev ? { ...prev, entitlements: e.entitlements! } : prev));
        }
        setUpgradeReason(e.message);
        return false;
      }
      // Graceful local continuity if central server is temporarily unreachable
      return true;
    }
  };

  useEffect(() => {
    const el = studioRef.current;
    if (!el) return;
    const update = () => setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [docState !== null, showStartScreen, showSupplyModal, showDppModal]);

  const activeDoc = pendingProposal ? pendingProposal.previewDoc : docState?.document ?? null;
  const selectedObj = activeDoc?.objects.find((o) => o.id === selectedId) || null;

  const activeAiHighlights = React.useMemo(() => {
    if (pendingProposal) {
      const addedIds: string[] = [];
      const updatedIds: string[] = [];
      for (const c of pendingProposal.commands) {
        if (c.op === 'add') addedIds.push(c.object.id);
        else if (c.op === 'update') updatedIds.push(c.id);
      }
      return { addedIds, updatedIds };
    }
    return recentAiHighlights ?? undefined;
  }, [pendingProposal, recentAiHighlights]);

  useEffect(() => {
    if (!showMoreMenu) return;
    const close = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [showMoreMenu]);

  useEffect(() => {
    try {
      sessionStorage.setItem('activelable.inDesigner.v1', showStartScreen ? '0' : '1');
    } catch {
      // ignore
    }
  }, [showStartScreen]);

  useEffect(() => {
    const onFocus = () => {
      if (!docState?.document) return;
      fetchWorkspaceState()
        .then((remoteWs) => {
          if (!remoteWs?.activeDoc) return;
          const remoteDoc = remoteWs.activeDoc;
          if (
            remoteDoc.id === docState.document.id &&
            remoteDoc.revision > docState.document.revision
          ) {
            const list = (remoteWs.versionsByDocId?.[remoteDoc.id] || []) as LabelVersionEntry[];
            setExternalUpdate({
              revision: remoteDoc.revision,
              author: list[0]?.author || 'ผู้ใช้อื่น',
            });
          }
        })
        .catch(() => {});
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [docState?.document]);

  useEffect(() => {
    if (showStartScreen || isSavedFile || !hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [showStartScreen, isSavedFile, hasUnsavedChanges]);

  const requestLeaveDesigner = (target: 'overview' | 'settings') => {
    if (!isSavedFile && hasUnsavedChanges) {
      setPendingLeaveTarget(target);
      return;
    }
    runSmoothTransition(() => {
      setStartNav(target);
      setShowStartScreen(true);
    }, 'back');
  };

  const syncRecentDoc = (
    doc: LabelDocument,
    source?: 'local' | 'cloud',
    versionMeta?: { author: string; source: LabelVersionEntry['source']; summary: string },
    opts?: { isDraft?: boolean },
  ) => {
    setLastSavedAt(Date.now());
    setExternalUpdate(null);
    let versionEntry: LabelVersionEntry | undefined;
    if (versionMeta) {
      versionEntry = {
        id: `${doc.id}-rev-${doc.revision}-${Date.now()}`,
        docId: doc.id,
        revision: doc.revision,
        author: versionMeta.author,
        source: versionMeta.source,
        summary: versionMeta.summary,
        timestamp: Date.now(),
        snapshot: structuredClone(doc),
      };
      setVersionsByDocId((prev) => {
        const list = prev[doc.id] || [];
        const updatedMap = {
          ...prev,
          [doc.id]: [versionEntry!, ...list].slice(0, 30),
        };
        try {
          localStorage.setItem('activelable.versions.v1', JSON.stringify(updatedMap));
        } catch {
          // ignore
        }
        return updatedMap;
      });
    }
    setRecentJobs((prev) => {
      const existing = prev.find((item) => item.id === doc.id);
      const updated = dedupeRecentJobs([
        {
          id: doc.id,
          updatedAt: Date.now(),
          source: source ?? existing?.source ?? 'local',
          isDraft: opts?.isDraft ?? false,
          doc,
        },
        ...prev.filter((item) => item.id !== doc.id),
      ]).slice(0, 12);
      try {
        localStorage.setItem('activelable.recent.v2', JSON.stringify(updated));
      } catch {
        // ignore
      }
      saveWorkspaceState({ activeDoc: doc, recentJobs: updated, versionEntry });
      return updated;
    });
  };

  const commit = async (
    commands: Command[],
    versionOverride?: { author: string; source: LabelVersionEntry['source']; summary: string },
  ) => {
    try {
      setErrorBanner(null);
      const prevDoc = docState?.document ?? null;
      const next = await executeCommands(commands);
      setDocState(next);
      if (isSavedFile) {
        syncRecentDoc(next.document, saveLocation, versionOverride ?? {
          author: authorName.trim() || 'Operator',
          source: 'manual',
          summary: summarizeCommands(commands, prevDoc),
        }, { isDraft: false });
      } else {
        setHasUnsavedChanges(true);
      }
    } catch (e) {
      setErrorBanner(String(e));
    }
  };

  const duplicateSelected = () => {
    if (!selectedObj || !activeDoc) return;
    const id = `${selectedObj.kind}-${Date.now()}`;
    const copy: LabelObject = {
      ...structuredClone(selectedObj),
      id,
      name: `${selectedObj.name} copy`,
      x: Math.min(activeDoc.width - selectedObj.width, selectedObj.x + 2),
      y: Math.min(activeDoc.height - selectedObj.height, selectedObj.y + 2),
      locked: false,
    };
    commit([{ op: 'add', object: copy }]);
    setSelectedId(id);
  };

  // Keyboard shortcuts: Undo/Redo, Duplicate, Delete, Arrow nudge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pendingPlacement) {
        setPendingPlacement(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redoDocument().then(setDocState).catch(() => {});
        } else {
          undoDocument().then(setDocState).catch(() => {});
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && selectedObj) {
        e.preventDefault();
        duplicateSelected();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObj && !selectedObj.locked && !pendingDelete) {
        e.preventDefault();
        setPendingDelete(selectedObj);
        return;
      }

      if (selectedObj && !selectedObj.locked && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        commit([
          {
            op: 'update',
            id: selectedObj.id,
            changes: {
              x: Math.max(0, Number((selectedObj.x + dx).toFixed(2))),
              y: Math.max(0, Number((selectedObj.y + dy).toFixed(2))),
            },
          },
        ]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (sessionVerifying) {
    return (
      <div className="sa-verify-screen" role="status" aria-live="polite">
        <BrandLogo />
        <div className="sa-verify-spinner" aria-hidden="true" />
        <span style={{ fontSize: 13.5, fontWeight: 500, color: '#475569' }}>
          กำลังตรวจสอบสถานะบัญชี...
        </span>
      </div>
    );
  }

  if (!studioSession) {
    if (unauthView === 'auth') {
      return (
        <div key="auth-page-view" className="view-transition-enter" style={{ height: '100%' }}>
          <AuthPage
            initialTab={authModalTab}
            preselectedPlan={authPreselectedPlan}
            sessionNotice={authNotice}
            onBack={() => {
              setAuthNotice(null);
              runSmoothTransition(() => setUnauthView('landing'), 'back');
            }}
            onAuthenticated={(sess) => {
              setAuthNotice(null);
              setShowStartScreen(true);
              setUnauthView('landing');
              void syncAfterAuth(sess);
            }}
          />
        </div>
      );
    }

    return (
      <div key="landing-view" className="view-transition-enter" style={{ height: '100%' }}>
        <LandingPage
          onOpenAuth={(tab, planCode) => {
            setAuthModalTab(tab);
            setAuthPreselectedPlan(planCode);
            runSmoothTransition(() => setUnauthView('auth'), 'forward');
          }}
          onContinueLocal={() => {
            const guest = createGuestSession();
            setShowStartScreen(true);
            void syncAfterAuth(guest);
          }}
          onQuickDemoLogin={async () => {
            const sess = await loginStudioAccount({
              email: 'demo@siamfresh.co.th',
              password: 'demo1234',
            });
            setShowStartScreen(true);
            await syncAfterAuth(sess);
          }}
        />
      </div>
    );
  }

  if (!docState || !activeDoc) {
    return (
      <div className="atelier" style={{ display: 'grid', placeItems: 'center' }}>
        Loading activeLABEL Studio...
      </div>
    );
  }

  if (showStartScreen) {
    return (
      <div key="start-view" className="view-transition-enter" style={{ height: '100%' }}>
        <StartScreen
        recentJobs={recentJobs}
        hasActiveDoc={docState !== null}
        aiStatus={aiStatus}
        initialNav={startNav}
        studioSession={studioSession}
        onOpenAuth={() => {
          setAuthModalTab('login');
          setAuthPreselectedPlan(undefined);
          setShowAuthModal(true);
        }}
        onSignOut={async () => {
          await logoutStudioAccount(studioSession);
          setStudioSession(null);
          setUnauthView('landing');
          setShowStartScreen(true);
          setShowAuthModal(false);
        }}
        onSessionUpdated={(updated) => setStudioSession(updated)}
        onAccountCancelled={() => {
          setStudioSession(null);
          setUnauthView('landing');
          setShowStartScreen(true);
          setShowAuthModal(false);
        }}
        onRequestUpgrade={(reason) => setUpgradeReason(reason)}
        onDeleteRecentJob={(jobId) => {
          void handleDeleteRecentJob(jobId);
        }}
        onSaveAiConfig={async (cfg) => {
          setAiStatus(await setAiConfig(cfg));
        }}
        onResumeCurrent={() => runSmoothTransition(() => setShowStartScreen(false))}
        onQuickPrint={async (doc, source = 'local', copies = 1) => {
          const next = await loadDocument(doc);
          runSmoothTransition(() => {
            setDocState(next);
            setSelectedId(null);
            setPendingProposal(null);
            setZoomPct(null);
            setPrintCopies(copies);
            setShowStartScreen(false);
            setShowPrintDialog(true);
          });
          syncRecentDoc(doc, source);
        }}
        onOpenDocument={async (doc, source = 'local', options) => {
          const next = await loadDocument(doc);
          runSmoothTransition(() => {
            setDocState(next);
            setSelectedId(null);
            setPendingProposal(null);
            setZoomPct(null);
            setSaveLocation(source);
            if (options?.fromTemplate) {
              setIsSavedFile(false);
              setHasUnsavedChanges(false);
            } else if (options?.isDraft) {
              setIsSavedFile(false);
              setHasUnsavedChanges(true);
            } else {
              setIsSavedFile(true);
              setHasUnsavedChanges(false);
              syncRecentDoc(doc, source, undefined, { isDraft: false });
            }
            setShowStartScreen(false);
          });
        }}
      />
      {showAuthModal && (
        <AuthModal
          canDismiss={studioSession !== null}
          initialTab={authModalTab}
          preselectedPlan={authPreselectedPlan}
          onAuthenticated={(sess) => {
            void syncAfterAuth(sess);
          }}
          onClose={() => setShowAuthModal(false)}
        />
      )}
      {upgradeReason && (
        <UpgradeModal
          session={studioSession}
          reason={upgradeReason}
          onClose={() => setUpgradeReason(null)}
          onSessionUpdated={(sess) => setStudioSession(sess)}
          onOpenAuth={() => {
            setAuthModalTab('login');
            setAuthPreselectedPlan(undefined);
            setShowAuthModal(true);
          }}
        />
      )}
      </div>
    );
  }

  if (showSupplyModal) {
    return (
      <div key="supply-view" className="view-transition-enter" style={{ height: '100%' }}>
        <SupplyDashboardPage onBack={() => setShowSupplyModal(false)} />
      </div>
    );
  }

  if (showDppModal) {
    return (
      <DppDialog
        onClose={() => setShowDppModal(false)}
        onInsertQr={(digitalLink, gtin) => {
          addObject('barcode', {
            name: `DPP QR (${gtin})`,
            symbology: 'qrcode',
            content: digitalLink,
            width: 14,
            height: 14,
          });
        }}
        onCreateFullLabel={async (dpp) => {
          setPendingProposal(null);
          setSelectedId(null);
          setDocState(await applyDppLabel(dpp));
        }}
      />
    );
  }

  // Dynamic Fit-to-Page: maximize label size inside the available studio area for easy reading
  const availW = Math.max(240, viewportSize.width - 210);
  const availH = Math.max(200, viewportSize.height - 210);
  const fitPxPerMm = Math.min(availW / activeDoc.width, availH / activeDoc.height);
  const fitPct = Math.min(600, Math.max(80, Math.round((fitPxPerMm / 5) * 100)));
  const effectivePct = zoomPct ?? fitPct;
  const scalePxPerMm = (effectivePct / 100) * 5;

  const armPlacement = (kind: Kind, label: string, overrides: Partial<LabelObject> = {}) => {
    const width = overrides.width ?? (kind === 'barcode' ? 35 : kind === 'image' ? 10 : 20);
    const height = overrides.height ?? (kind === 'barcode' ? 8 : kind === 'image' ? 10 : kind === 'line' ? 1 : 5);
    setPendingPlacement({
      kind,
      label,
      width,
      height,
      overrides: {
        content: kind === 'barcode' ? 'SKU-10042' : kind === 'text' ? 'New text' : '',
        fontSize: 3,
        symbology: 'code128',
        ...overrides,
        width,
        height,
      },
    });
  };

  const addObject = (kind: Kind, overrides: Partial<LabelObject> = {}) => {
    const id = `${kind}-${Date.now()}`;
    const obj: LabelObject = {
      id,
      name: kind === 'barcode' ? 'Barcode' : kind === 'text' ? 'Text' : kind === 'box' ? 'Box' : kind === 'image' ? 'Image' : 'Line',
      kind,
      x: 4,
      y: 4,
      width: kind === 'barcode' ? 35 : kind === 'image' ? 12 : 20,
      height: kind === 'barcode' ? 8 : kind === 'image' ? 12 : kind === 'line' ? 1 : 5,
      content: kind === 'barcode' ? 'SKU-10042' : kind === 'text' ? 'New text' : '',
      fontSize: 3,
      bold: false,
      locked: false,
      symbology: 'code128',
      fontName: 'Noto Sans',
      ...overrides,
    };
    commit([{ op: 'add', object: obj }]);
    setSelectedId(id);
    setPropertiesOpen(true);
  };

  const updateSelected = (changes: Partial<Omit<LabelObject, 'id' | 'kind'>>) => {
    if (!selectedObj) return;
    commit([{ op: 'update', id: selectedObj.id, changes }]);
  };

  const exportSvg = () => {
    const svgEl = document.getElementById('activelabel-canvas-svg');
    if (!svgEl) return;
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.querySelectorAll('[data-editor-only="1"]').forEach((el) => el.remove());
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    downloadFile(`${activeDoc.title || 'label'}.svg`, clone.outerHTML, 'image/svg+xml');
  };

  const exportJson = () => {
    downloadFile(
      `${activeDoc.title || 'label'}.json`,
      JSON.stringify(activeDoc, null, 2),
      'application/json',
    );
  };

  return (
    <div key="designer-view" className="atelier view-transition-enter">
      <header>
        <button
          type="button"
          className="icon-btn"
          title="Start Screen (Templates & Recent)"
          aria-label="Home"
          onClick={() => requestLeaveDesigner('overview')}
        >
          <Home size={18} />
        </button>
        <BrandLogo />

        <input
          className="title"
          aria-label="Document title"
          placeholder="Untitled Label"
          value={activeDoc.title}
          onChange={(e) => commit([{ op: 'setTitle', title: e.target.value }])}
        />

        {isSavedFile ? (
          <span
            className="autosave-pill"
            title={
              lastSavedAt
                ? `บันทึกล่าสุดเมื่อ ${new Date(lastSavedAt).toLocaleTimeString('th-TH')}`
                : 'บันทึกการแก้ไขลงเครื่องอัตโนมัติ'
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11.5,
              fontWeight: 500,
              color: '#15803d',
              background: '#f0fdf4',
              border: '1px solid #bbf7d0',
              borderRadius: 999,
              padding: '3px 10px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: '#6EB43F',
                display: 'inline-block',
              }}
            />
            <span>บันทึกอัตโนมัติ ({saveLocation === 'cloud' ? 'Cloud' : 'Local'})</span>
          </span>
        ) : (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <span
              className="autosave-pill"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11.5,
                fontWeight: 500,
                color: '#b45309',
                background: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: 999,
                padding: '3px 10px',
                whiteSpace: 'nowrap',
              }}
            >
              <span>● ยังไม่ได้บันทึก</span>
            </span>
            <button
              type="button"
              className="primary"
              style={{ minHeight: 30, fontSize: 12, padding: '0 10px', whiteSpace: 'nowrap' }}
              onClick={() => {
                setSaveModalMode('save');
                setSaveNameDraft(activeDoc.title);
                setSaveTargetDraft(saveLocation);
                setShowSaveModal(true);
              }}
            >
              <Save size={13} />
              <span>Save</span>
            </button>
          </div>
        )}

        {externalUpdate && (
          <button
            type="button"
            className="primary"
            style={{ minHeight: 28, fontSize: 11.5, padding: '0 10px', whiteSpace: 'nowrap' }}
            onClick={async () => {
              const remoteWs = await fetchWorkspaceState();
              if (remoteWs?.activeDoc) {
                const restored = await loadDocument(remoteWs.activeDoc);
                setDocState(restored);
                if (remoteWs.versionsByDocId) {
                  setVersionsByDocId(remoteWs.versionsByDocId as Record<string, LabelVersionEntry[]>);
                }
              }
              setExternalUpdate(null);
            }}
          >
            มีการแก้ไขจาก {externalUpdate.author} (Rev {externalUpdate.revision}) · โหลดล่าสุด
          </button>
        )}

        <div className="history" style={{ marginLeft: 'auto', flexShrink: 0 }}>
          <button
            disabled={!docState.canUndo}
            title="Undo (Cmd/Ctrl+Z)"
            onClick={async () => {
              setPendingProposal(null);
              setDocState(await undoDocument());
            }}
          >
            <Undo2 size={16} />
          </button>
          <button
            disabled={!docState.canRedo}
            title="Redo (Cmd/Ctrl+Shift+Z)"
            onClick={async () => {
              setPendingProposal(null);
              setDocState(await redoDocument());
            }}
          >
            <Redo2 size={16} />
          </button>
        </div>

        <div className="header-actions" style={{ flexShrink: 0, gap: 6 }}>
          <button
            type="button"
            title="ประวัติเวอร์ชัน (Version History)"
            onClick={() => setShowHistoryModal(true)}
            style={{ minHeight: 32, padding: '0 10px', gap: 5, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}
          >
            <History size={14} color="#008CD2" />
            <span>Rev {activeDoc.revision}</span>
          </button>

          {isSavedFile && (
            <button
              type="button"
              title="บันทึกเป็นไฟล์ใหม่ (Save As)"
              style={{ minHeight: 32, fontSize: 12, padding: '0 10px', gap: 5, whiteSpace: 'nowrap' }}
              onClick={() => {
                setSaveModalMode('saveAs');
                setSaveNameDraft(`${activeDoc.title} (Copy)`);
                setSaveTargetDraft(saveLocation);
                setShowSaveModal(true);
              }}
            >
              <Save size={13.5} />
              <span>Save As</span>
            </button>
          )}

          <div ref={moreMenuRef} style={{ position: 'relative' }}>
            <button
              type="button"
              aria-label="More actions"
              title="ส่งออกและเครื่องมือเพิ่มเติม"
              style={{ minHeight: 32, width: 34, padding: 0 }}
              onClick={() => setShowMoreMenu((v) => !v)}
            >
              <MoreHorizontal size={16} />
            </button>
            {showMoreMenu && (
              <div
                className="modal-card-enter"
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  right: 0,
                  width: 220,
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  boxShadow: '0 12px 28px rgba(15, 23, 42, 0.14)',
                  padding: 6,
                  display: 'grid',
                  gap: 2,
                  zIndex: 80,
                }}
              >
                <button
                  type="button"
                  style={{ justifyContent: 'flex-start', borderColor: 'transparent', background: 'transparent', minHeight: 32, fontSize: 12.5 }}
                  onClick={() => {
                    setShowMoreMenu(false);
                    exportJson();
                  }}
                >
                  <Download size={14} />
                  <span>Export JSON</span>
                </button>
                <button
                  type="button"
                  style={{ justifyContent: 'flex-start', borderColor: 'transparent', background: 'transparent', minHeight: 32, fontSize: 12.5 }}
                  onClick={() => {
                    setShowMoreMenu(false);
                    exportSvg();
                  }}
                >
                  <Download size={14} />
                  <span>Export Vector SVG</span>
                </button>
                <button
                  type="button"
                  style={{ justifyContent: 'flex-start', borderColor: 'transparent', background: 'transparent', minHeight: 32, fontSize: 12.5 }}
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowDppModal(true);
                  }}
                >
                  <ShieldCheck size={14} color="#008cd2" />
                  <span>Digital Product Passport</span>
                </button>
                <button
                  type="button"
                  style={{ justifyContent: 'flex-start', borderColor: 'transparent', background: 'transparent', minHeight: 32, fontSize: 12.5 }}
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowSupplyModal(true);
                  }}
                >
                  <BarChart3 size={14} />
                  <span>Supply Analytics</span>
                </button>
                <button
                  type="button"
                  style={{ justifyContent: 'flex-start', borderColor: 'transparent', background: 'transparent', minHeight: 32, fontSize: 12.5 }}
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowToolsModal(true);
                  }}
                >
                  <Radio size={14} />
                  <span>RFID &amp; Platform Tools</span>
                </button>
                <div style={{ height: 1, background: '#e2e8f0', margin: '4px 0' }} />
                <button
                  type="button"
                  style={{ justifyContent: 'flex-start', borderColor: 'transparent', background: 'transparent', minHeight: 32, fontSize: 12.5, color: '#64748b' }}
                  onClick={async () => {
                    setShowMoreMenu(false);
                    setPendingProposal(null);
                    setSelectedId(null);
                    setDocState(await resetDocument());
                  }}
                >
                  <RotateCcw size={14} />
                  <span>Reset Sample</span>
                </button>
              </div>
            )}
          </div>

          <button
            className="primary"
            style={{ minHeight: 32, padding: '0 14px', whiteSpace: 'nowrap' }}
            onClick={() => setShowPrintDialog(true)}
          >
            <Printer size={15} />
            <span>Print</span>
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="error-toast" role="alert">
          <span>{errorBanner}</span>
          <button onClick={() => setErrorBanner(null)}>×</button>
        </div>
      )}

      <main ref={studioRef} className="studio-main">
        {/* Hidden image uploader */}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') {
                armPlacement('image', file.name.replace(/\.[^.]+$/, ''), {
                  name: file.name.replace(/\.[^.]+$/, ''),
                  content: reader.result,
                  width: 14,
                  height: 14,
                });
              }
            };
            reader.readAsDataURL(file);
            e.target.value = '';
          }}
        />

        {/* Left Floating Tool Dock */}
        <nav className="tool-dock" aria-label="Object tools">
          <button
            className={!selectedId && !symbolsOpen && !pendingPlacement ? 'chosen' : ''}
            title="Select"
            onClick={() => {
              setSelectedId(null);
              setSymbolsOpen(false);
              setPendingPlacement(null);
            }}
          >
            <MousePointer2 size={18} />
          </button>
          <button
            className={pendingPlacement?.kind === 'text' ? 'chosen' : ''}
            title="Add Text (คลิกเพื่อวางบนฉลาก)"
            onClick={() => armPlacement('text', 'Text')}
          >
            <Type size={18} />
          </button>
          <button
            className={pendingPlacement?.kind === 'barcode' && pendingPlacement.overrides.symbology !== 'qrcode' ? 'chosen' : ''}
            title="Add 1D Barcode (คลิกเพื่อวางบนฉลาก)"
            onClick={() => armPlacement('barcode', 'Barcode')}
          >
            <Barcode size={18} />
          </button>
          <button
            className={pendingPlacement?.kind === 'barcode' && pendingPlacement.overrides.symbology === 'qrcode' ? 'chosen' : ''}
            title="Add QR Code (คลิกเพื่อวางบนฉลาก)"
            onClick={() =>
              armPlacement('barcode', 'QR Code', {
                name: 'QR Code',
                symbology: 'qrcode',
                content: 'https://example.com/product',
                width: 12,
                height: 12,
              })
            }
          >
            <QrCode size={18} />
          </button>
          <button
            className={pendingPlacement?.kind === 'box' ? 'chosen' : ''}
            title="Add Box (คลิกเพื่อวางบนฉลาก)"
            onClick={() => armPlacement('box', 'Box')}
          >
            <Square size={18} />
          </button>
          <button
            className={pendingPlacement?.kind === 'line' ? 'chosen' : ''}
            title="Add Line (คลิกเพื่อวางบนฉลาก)"
            onClick={() => armPlacement('line', 'Line')}
          >
            <Minus size={18} />
          </button>
          <button title="Upload Image / Logo" onClick={() => imageInputRef.current?.click()}>
            <ImageIcon size={18} />
          </button>
          <button
            className={symbolsOpen ? 'chosen' : ''}
            title="Label Symbols & Icons"
            onClick={() => setSymbolsOpen((v) => !v)}
          >
            <Shapes size={18} />
          </button>
          <div className="tool-divider" />
          <button
            className={layersOpen ? 'chosen' : ''}
            title="Layers"
            onClick={() => setLayersOpen((v) => !v)}
          >
            <Layers size={18} />
          </button>
          <button
            className={propertiesOpen ? 'chosen' : ''}
            title="Properties"
            onClick={() => setPropertiesOpen((v) => !v)}
          >
            <SlidersHorizontal size={18} />
          </button>
        </nav>

        {pendingPlacement && (
          <div
            className="preview-pill"
            style={{ background: '#e8f5fc', color: '#008cd2', borderColor: '#9cd4f0' }}
          >
            เลื่อนเมาส์เพื่อเลือกตำแหน่งวาง <strong>{pendingPlacement.label}</strong> · คลิกบนฉลากเพื่อวาง · กด Esc ยกเลิก
          </div>
        )}

        {/* Symbol Picker Popover */}
        {symbolsOpen && (
          <SymbolPickerPopover
            onClose={() => setSymbolsOpen(false)}
            onSelectSymbol={(sym, dataUrl) => {
              const isWideFda = sym.id === 'fda-thai' || sym.id === 'fda-thai-blank';
              armPlacement('image', sym.name.split(' (')[0], {
                name: sym.name.split(' (')[0],
                content: dataUrl,
                width: isWideFda ? 24 : 8,
                height: isWideFda ? 6 : 8,
              });
            }}
          />
        )}

        {/* Center Label Canvas */}
        <LabelCanvas
          doc={activeDoc}
          selectedId={selectedId}
          scalePxPerMm={scalePxPerMm}
          isPreview={Boolean(pendingProposal)}
          aiHighlights={activeAiHighlights}
          pendingPlacement={pendingPlacement}
          onSelect={(id) => setSelectedId(id)}
          onOpenProperties={(id) => {
            setSelectedId(id);
            setPropertiesOpen(true);
          }}
          onOpenSize={() => {
            setSelectedId(null);
            setPropertiesOpen(true);
          }}
          onCursorMove={setCursorPos}
          onPlacePending={(x, y) => {
            if (!pendingPlacement) return;
            addObject(pendingPlacement.kind, {
              ...pendingPlacement.overrides,
              x,
              y,
            });
            setPendingPlacement(null);
          }}
          onCommitCommands={commit}
        />

        {/* Bottom-left Document Controls & Live Cursor */}
        <div className="document-controls">
          <button onClick={() => setLayersOpen((v) => !v)}>
            <Layers size={14} /> Layers ({activeDoc.objects.length})
          </button>
          <button
            className="document-size"
            onClick={() => {
              setSelectedId(null);
              setPropertiesOpen(true);
            }}
            style={
              !validatePaperAndLabelLayout(activeDoc).valid
                ? { borderColor: '#fca5a5', background: '#fef2f2', color: '#b91c1c' }
                : undefined
            }
          >
            {(() => {
              const paperLayout = buildMultiAcrossDocument(activeDoc);
              const validation = validatePaperAndLabelLayout(activeDoc);
              const hasPaperOverride =
                paperLayout.cols > 1 ||
                paperLayout.paperWidthMm > activeDoc.width ||
                paperLayout.paperHeightMm > activeDoc.height;
              return (
                <>
                  Label: {fromMm(activeDoc.width, activeDoc.settings.unit, activeDoc.settings.dpi)} ×{' '}
                  {fromMm(activeDoc.height, activeDoc.settings.unit, activeDoc.settings.dpi)}{' '}
                  {activeDoc.settings.unit} · Rev {activeDoc.revision}
                  {!validation.valid && ' · ⚠ ขนาดฉลากเกินกระดาษ'}
                  {validation.valid && hasPaperOverride && ` · Paper: ${paperLayout.paperWidthMm}×${paperLayout.paperHeightMm} mm (${paperLayout.cols} across)`}
                </>
              );
            })()}
          </button>
          {(() => {
            const report = analyzePrintQuality(activeDoc);
            const hasErr = report.errorCount > 0;
            const totalIssues = report.issues.length;
            return (
              <div style={{ position: 'relative', display: 'inline-flex' }}>
                <button
                  type="button"
                  title="วิเคราะห์ความคมชัดสำหรับเครื่องพิมพ์จริง (DPI)"
                  onClick={() => setShowQualityPopover((v) => !v)}
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    minHeight: 32,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: report.ok
                      ? '1px solid #bbf7d0'
                      : hasErr
                        ? '1px solid #fca5a5'
                        : '1px solid #fcd34d',
                    background: report.ok
                      ? '#f0fdf4'
                      : hasErr
                        ? '#fef2f2'
                        : '#fffbeb',
                    color: report.ok
                      ? '#15803d'
                      : hasErr
                        ? '#b91c1c'
                        : '#b45309',
                  }}
                >
                  {report.ok
                    ? `✓ ${report.dpi} DPI OK`
                    : `⚠ ${totalIssues} ความคมชัด (${report.dpi} DPI)`}
                </button>
                {showQualityPopover && (
                  <div
                    role="dialog"
                    aria-label="Print Quality Report"
                    style={{
                      position: 'absolute',
                      bottom: 42,
                      left: 0,
                      width: 330,
                      maxHeight: 300,
                      overflowY: 'auto',
                      background: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: 12,
                      boxShadow: '0 14px 36px rgba(15, 23, 42, 0.16)',
                      padding: 12,
                      zIndex: 25,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: 12.5, color: '#0f172a' }}>
                        วิเคราะห์ความเหมาะสม ({report.dpi} DPI)
                      </strong>
                      <button
                        type="button"
                        className="context-prop-btn"
                        aria-label="Close quality report"
                        onClick={() => setShowQualityPopover(false)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                    {report.ok ? (
                      <div style={{ fontSize: 12, color: '#15803d', background: '#f0fdf4', padding: '8px 10px', borderRadius: 8, border: '1px solid #bbf7d0' }}>
                        ทุกวัตถุมีความละเอียดและระยะปลอดภัยเหมาะกับการพิมพ์ที่ {report.dpi} DPI แล้วครับ
                      </div>
                    ) : (
                      report.issues.map((issue, idx) => (
                        <button
                          key={`${issue.elementId}-${issue.code}-${idx}`}
                          type="button"
                          onClick={() => {
                            setSelectedId(issue.elementId);
                            setPropertiesOpen(true);
                            setShowQualityPopover(false);
                          }}
                          style={{
                            height: 'auto',
                            minHeight: 0,
                            padding: '8px 10px',
                            borderRadius: 8,
                            border: issue.severity === 'error' ? '1px solid #fecaca' : '1px solid #fde68a',
                            background: issue.severity === 'error' ? '#fef2f2' : '#fffbeb',
                            textAlign: 'left',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'stretch',
                            gap: 2,
                          }}
                        >
                          <span style={{ fontSize: 11.5, fontWeight: 700, color: issue.severity === 'error' ? '#b91c1c' : '#92400e' }}>
                            {issue.severity === 'error' ? '✕' : '⚠'} {issue.elementName} · {issue.code}
                          </span>
                          <span style={{ fontSize: 11, color: '#334155', lineHeight: 1.4 }}>{issue.message}</span>
                          <span style={{ fontSize: 10.5, color: '#0369a1' }}>แนะนำ: {issue.suggestion}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {cursorPos && (
            <span className="cursor-pill">
              X: {fromMm(cursorPos.x, activeDoc.settings.unit, activeDoc.settings.dpi)}{' '}
              Y: {fromMm(cursorPos.y, activeDoc.settings.unit, activeDoc.settings.dpi)}{' '}
              {activeDoc.settings.unit}
            </span>
          )}
        </div>

        {/* Bottom-right Canvas Toolbar */}
        <div className="canvas-toolbar">
          <div className="toolbar-group">
            <button
              className={`toolbar-toggle-btn ${activeDoc.settings.gridVisible ? 'chosen' : ''}`}
              title="Toggle grid"
              onClick={() =>
                commit([
                  {
                    op: 'setDocumentSettings',
                    settings: { ...activeDoc.settings, gridVisible: !activeDoc.settings.gridVisible },
                  },
                ])
              }
            >
              <Grid2X2 size={14} />
            </button>
            <button
              className={`toolbar-toggle-btn ${activeDoc.settings.snapToGrid ? 'chosen' : ''}`}
              title="Snap to grid"
              onClick={() =>
                commit([
                  {
                    op: 'setDocumentSettings',
                    settings: { ...activeDoc.settings, snapToGrid: !activeDoc.settings.snapToGrid },
                  },
                ])
              }
            >
              <Magnet size={14} />
            </button>
          </div>

          <div className="toolbar-group">
            <SelectField
              ariaLabel="Printer DPI"
              compact
              placement="top"
              align="right"
              style={{ width: 98 }}
              value={String(activeDoc.settings.dpi)}
              onChange={(val) =>
                commit([
                  {
                    op: 'setDocumentSettings',
                    settings: { ...activeDoc.settings, dpi: Number(val) },
                  },
                ])
              }
              options={[
                { value: '203', label: '203 DPI' },
                { value: '300', label: '300 DPI' },
                { value: '600', label: '600 DPI' },
              ]}
            />
          </div>

          <div className="toolbar-group">
            <button
              className={`toolbar-toggle-btn ${zoomPct === null ? 'chosen' : ''}`}
              title="Fit to page"
              onClick={() => setZoomPct(null)}
            >
              <Maximize size={13} />
            </button>
            <div className="zoom-pill">
              <button
                title="Zoom out"
                disabled={effectivePct <= 25}
                onClick={() => {
                  const steps = [25, 33, 50, 67, 75, 100, 125, 150, 200, 250, 300, 400, 500, 600, 800];
                  const prev = [...steps].reverse().find((s) => s < effectivePct) ?? 25;
                  setZoomDraft(null);
                  setZoomPct(prev);
                }}
              >
                <Minus size={12} />
              </button>
              <div className="zoom-input-wrap">
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Zoom percentage"
                  value={zoomDraft !== null ? zoomDraft : String(effectivePct)}
                  onFocus={(e) => {
                    setZoomDraft(String(effectivePct));
                    e.currentTarget.select();
                  }}
                  onChange={(e) => {
                    setZoomDraft(e.target.value.replace(/[^0-9]/g, ''));
                  }}
                  onBlur={() => {
                    if (zoomDraft !== null) {
                      const parsed = Number(zoomDraft);
                      if (Number.isFinite(parsed) && parsed > 0) {
                        setZoomPct(Math.max(25, Math.min(800, Math.round(parsed))));
                      }
                      setZoomDraft(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      setZoomDraft(null);
                      e.currentTarget.blur();
                    }
                  }}
                />
                <span>%</span>
              </div>
              <button
                title="Zoom in"
                disabled={effectivePct >= 800}
                onClick={() => {
                  const steps = [25, 33, 50, 67, 75, 100, 125, 150, 200, 250, 300, 400, 500, 600, 800];
                  const next = steps.find((s) => s > effectivePct) ?? 800;
                  setZoomDraft(null);
                  setZoomPct(next);
                }}
              >
                <Plus size={12} />
              </button>
            </div>
          </div>
        </div>

        {/* Floating Context Bar with Alignment, Duplicate, Quick Format (hidden when Properties window is open) */}
        {selectedObj && !propertiesOpen && (
          <div className="context-bar">
            <span style={{ fontSize: 12, fontWeight: 600, padding: '0 4px' }}>
              {selectedObj.name}
            </span>
            <span className="context-divider" />

            {selectedObj.kind === 'text' && (
              <>
                <FontPickerDropdown
                  value={selectedObj.fontName || 'Noto Sans'}
                  disabled={selectedObj.locked}
                  placement="up"
                  width={148}
                  onChange={(fontName) => updateSelected({ fontName })}
                />
                <NumberField
                  ariaLabel="Font size (mm)"
                  compact
                  step={1}
                  min={1}
                  max={30}
                  style={{ width: 88 }}
                  disabled={selectedObj.locked}
                  value={Math.max(1, Math.round(selectedObj.fontSize))}
                  onChange={(val) => updateSelected({ fontSize: Math.max(1, Math.round(val)) })}
                />
                <button
                  className={`context-prop-btn ${selectedObj.bold ? 'chosen' : ''}`}
                  disabled={selectedObj.locked}
                  onClick={() => updateSelected({ bold: !selectedObj.bold })}
                >
                  <b>B</b>
                </button>
                <button
                  className={`context-prop-btn ${selectedObj.italic ? 'chosen' : ''}`}
                  disabled={selectedObj.locked}
                  onClick={() => updateSelected({ italic: !selectedObj.italic })}
                >
                  <i>I</i>
                </button>
                <button
                  className={`context-prop-btn ${selectedObj.underline ? 'chosen' : ''}`}
                  disabled={selectedObj.locked}
                  onClick={() => updateSelected({ underline: !selectedObj.underline })}
                >
                  <u>U</u>
                </button>
                <span className="context-divider" />
                <button
                  className={`context-prop-btn ${selectedObj.autoSize !== false ? 'chosen' : ''}`}
                  title="Toggle Auto Size (turn off to align & wrap within box)"
                  aria-label="Toggle Auto Size"
                  disabled={selectedObj.locked}
                  onClick={() => updateSelected({ autoSize: selectedObj.autoSize === false })}
                  style={{ width: 'auto', padding: '0 7px', fontSize: 11, fontWeight: 600 }}
                >
                  Auto
                </button>
                {([
                  { val: 'left', icon: AlignLeft, label: 'Align text left' },
                  { val: 'center', icon: AlignCenter, label: 'Align text center' },
                  { val: 'right', icon: AlignRight, label: 'Align text right' },
                ] as const).map((al) => {
                  const Icon = al.icon;
                  const active = (selectedObj.textAlign ?? 'left') === al.val;
                  return (
                    <button
                      key={al.val}
                      className={`context-prop-btn ${active ? 'chosen' : ''}`}
                      title={selectedObj.autoSize !== false ? 'Turn off Auto Size to align text' : al.label}
                      aria-label={al.label}
                      disabled={selectedObj.locked || selectedObj.autoSize !== false}
                      onClick={() => updateSelected({ textAlign: al.val as TextAlign })}
                    >
                      <Icon size={13} />
                    </button>
                  );
                })}
                <button
                  className={`context-prop-btn ${selectedObj.wordWrap ? 'chosen' : ''}`}
                  title={selectedObj.autoSize !== false ? 'Turn off Auto Size to enable word wrap' : 'Toggle word wrap'}
                  aria-label="Toggle word wrap"
                  disabled={selectedObj.locked || selectedObj.autoSize !== false}
                  onClick={() => updateSelected({ wordWrap: !selectedObj.wordWrap })}
                >
                  <WrapText size={13} />
                </button>
                <span className="context-divider" />
              </>
            )}

            {selectedObj.kind === 'barcode' && (
              <>
                <SelectField
                  ariaLabel="Barcode Symbology"
                  compact
                  placement="top"
                  disabled={selectedObj.locked}
                  style={{ width: 120 }}
                  value={selectedObj.symbology}
                  onChange={(val) => updateSelected({ symbology: val as Symbology })}
                  options={[
                    { value: 'code128', label: 'Code 128' },
                    { value: 'ean13', label: 'EAN-13' },
                    { value: 'ean8', label: 'EAN-8' },
                    { value: 'upca', label: 'UPC-A' },
                    { value: 'code39', label: 'Code 39' },
                    { value: 'qrcode', label: 'QR Code' },
                    { value: 'datamatrix', label: 'Data Matrix' },
                  ]}
                />
                <input
                  type="text"
                  style={{ width: 105 }}
                  disabled={selectedObj.locked}
                  value={selectedObj.content}
                  onChange={(e) => updateSelected({ content: e.target.value })}
                />
                {selectedObj.symbology !== 'qrcode' && selectedObj.symbology !== 'datamatrix' && (
                  <>
                    <button
                      className={`context-prop-btn ${selectedObj.showHumanReadable !== false ? 'chosen' : ''}`}
                      title={selectedObj.showHumanReadable !== false ? 'Hide human-readable text' : 'Show human-readable text'}
                      aria-label="Toggle human-readable text"
                      disabled={selectedObj.locked}
                      onClick={() => updateSelected({ showHumanReadable: selectedObj.showHumanReadable === false })}
                    >
                      {selectedObj.showHumanReadable !== false ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                    {([
                      { val: 'left', icon: AlignLeft, label: 'Human text left' },
                      { val: 'center', icon: AlignCenter, label: 'Human text center' },
                      { val: 'right', icon: AlignRight, label: 'Human text right' },
                    ] as const).map((al) => {
                      const Icon = al.icon;
                      const active = (selectedObj.textAlign ?? 'center') === al.val;
                      return (
                        <button
                          key={al.val}
                          className={`context-prop-btn ${active ? 'chosen' : ''}`}
                          title={al.label}
                          aria-label={al.label}
                          disabled={selectedObj.locked || selectedObj.showHumanReadable === false}
                          onClick={() => updateSelected({ textAlign: al.val as TextAlign })}
                        >
                          <Icon size={13} />
                        </button>
                      );
                    })}
                    <NumberField
                      ariaLabel="Barcode HRI font size"
                      compact
                      min={0.8}
                      max={8}
                      step={0.5}
                      style={{ width: 86 }}
                      disabled={selectedObj.locked || selectedObj.showHumanReadable === false}
                      value={
                        selectedObj.hriFontSize && selectedObj.hriFontSize > 0
                          ? selectedObj.hriFontSize
                          : computeAutoHriFontMm(
                              selectedObj.width,
                              selectedObj.height,
                              selectedObj.content || 'SAMPLE',
                            )
                      }
                      onChange={(val) => {
                        if (Number.isFinite(val) && val > 0) {
                          updateSelected({
                            hriFontSize: Number(Math.max(0.8, Math.min(8, val)).toFixed(2)),
                          });
                        }
                      }}
                    />
                    <button
                      className={`context-prop-btn ${!(selectedObj.hriFontSize && selectedObj.hriFontSize > 0) ? 'chosen' : ''}`}
                      title="Auto human-readable font size"
                      aria-label="Auto HRI font size"
                      disabled={selectedObj.locked || selectedObj.showHumanReadable === false}
                      onClick={() => updateSelected({ hriFontSize: 0 })}
                      style={{ width: 'auto', padding: '0 6px', fontSize: 10.5, fontWeight: 600 }}
                    >
                      Auto
                    </button>
                  </>
                )}
                <span className="context-divider" />
              </>
            )}

            {selectedObj.kind === 'image' && (() => {
              const fdaNum = extractThaiFdaNumber(selectedObj.content);
              if (fdaNum === null) return null;
              return (
                <>
                  <input
                    type="text"
                    aria-label="Thai FDA number"
                    title="เลขสารบบอาหาร อย. (13 หลัก)"
                    placeholder="12-3-45678-9-0000"
                    style={{ width: 146 }}
                    disabled={selectedObj.locked}
                    value={fdaNum}
                    onChange={(e) =>
                      updateSelected({
                        content: symbolToDataUrl(buildThaiFdaSvg(e.target.value)),
                      })
                    }
                  />
                  <span className="context-divider" />
                </>
              );
            })()}

            {/* Quick Alignment relative to label */}
            <button
              className="context-prop-btn"
              title="Align Left"
              disabled={selectedObj.locked}
              onClick={() => updateSelected({ x: 0 })}
            >
              <AlignLeft size={14} />
            </button>
            <button
              className="context-prop-btn"
              title="Center Horizontally"
              disabled={selectedObj.locked}
              onClick={() => updateSelected({ x: Math.max(0, (activeDoc.width - selectedObj.width) / 2) })}
            >
              <AlignCenterHorizontal size={14} />
            </button>
            <button
              className="context-prop-btn"
              title="Align Right"
              disabled={selectedObj.locked}
              onClick={() => updateSelected({ x: Math.max(0, activeDoc.width - selectedObj.width) })}
            >
              <AlignRight size={14} />
            </button>
            <button
              className="context-prop-btn"
              title="Center Vertically"
              disabled={selectedObj.locked}
              onClick={() => updateSelected({ y: Math.max(0, (activeDoc.height - selectedObj.height) / 2) })}
            >
              <AlignCenterVertical size={14} />
            </button>
            <span className="context-divider" />

            <button
              className="context-prop-btn"
              title="Duplicate (Cmd/Ctrl+D)"
              onClick={duplicateSelected}
            >
              <Copy size={14} />
            </button>
            <button
              className={`context-prop-btn ${selectedObj.locked ? 'chosen' : ''}`}
              title={selectedObj.locked ? 'Unlock' : 'Lock'}
              onClick={() => updateSelected({ locked: !selectedObj.locked })}
            >
              {selectedObj.locked ? <Lock size={14} /> : <Unlock size={14} />}
            </button>
            <button
              className={`context-prop-btn ${propertiesOpen ? 'chosen' : ''}`}
              title="Properties"
              onClick={() => setPropertiesOpen((v) => !v)}
            >
              <SlidersHorizontal size={14} />
            </button>
            <button
              className="context-prop-btn"
              title="Delete (Del)"
              disabled={selectedObj.locked}
              onClick={() => setPendingDelete(selectedObj)}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}

        {/* Floating Layers Popover */}
        {layersOpen && (
          <aside className="layers-popover">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 13 }}>Layers ({activeDoc.objects.length})</strong>
              <button className="context-prop-btn" onClick={() => setLayersOpen(false)}>
                <X size={14} />
              </button>
            </div>
            {activeDoc.objects.map((o) => (
              <button
                key={o.id}
                className={`layer-item ${selectedId === o.id ? 'chosen' : ''}`}
                onClick={() => setSelectedId(o.id)}
              >
                <span>{o.name}</span>
                <span style={{ fontSize: 10, opacity: 0.7 }}>{o.kind}</span>
              </button>
            ))}
          </aside>
        )}

        {/* Floating Properties Popover */}
        {propertiesOpen && (
          <Inspector
            doc={activeDoc}
            selected={selectedObj}
            onCommit={commit}
            onRequestDelete={(obj) => setPendingDelete(obj)}
            onClose={() => setPropertiesOpen(false)}
          />
        )}

        {/* Floating Bottom-Center AI Composer */}
        {hasStudioFeature(studioSession, 'aiDesigner') ? (
          <AiChatPanel
            aiStatus={aiStatus}
            pendingProposal={pendingProposal}
            onPropose={async (prompt) => {
              const proposal = await aiPropose(prompt, selectedId);
              if (proposal.commands.length > 0) {
                setPendingProposal(proposal);
              }
              return proposal;
            }}
            onProposeReference={async (imageData, mimeType, widthMm, heightMm, notes) => {
              const proposal = await aiProposeReference(imageData, mimeType, widthMm, heightMm, notes);
              setPendingProposal(proposal);
            }}
            onApplyProposal={async (proposal) => {
              const addedIds: string[] = [];
              const updatedIds: string[] = [];
              for (const c of proposal.commands) {
                if (c.op === 'add') addedIds.push(c.object.id);
                else if (c.op === 'update') updatedIds.push(c.id);
              }
              await commit(proposal.commands, {
                author: aiStatus.configured ? `AI (${aiStatus.model || 'Model'})` : 'AI Assistant',
                source: 'ai',
                summary: proposal.message || summarizeCommands(proposal.commands, activeDoc),
              });
              setPendingProposal(null);
              if (addedIds.length > 0 || updatedIds.length > 0) {
                setSelectedId(addedIds[0] ?? updatedIds[0] ?? null);
                setRecentAiHighlights({ addedIds, updatedIds });
                setTimeout(() => setRecentAiHighlights(null), 8000);
              }
            }}
            onRejectProposal={() => setPendingProposal(null)}
            onOpenSettings={() => requestLeaveDesigner('settings')}
          />
        ) : (
          <button
            type="button"
            className="btn-sm"
            onClick={() =>
              setUpgradeReason(
                'AI Label Designer (text & image-to-label) requires the Pro or Team package.',
              )
            }
            style={{
              position: 'absolute',
              bottom: 54,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 40,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              height: 36,
              padding: '0 16px',
              borderRadius: 999,
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              boxShadow: '0 8px 24px rgba(15,23,42,0.1)',
              color: '#334155',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Lock size={13} color="#008CD2" />
            <span>AI Label Designer</span>
            <span className="sa-badge amber">PRO</span>
          </button>
        )}
      </main>

      {showPrintDialog && (
        <PrintDialog
          doc={activeDoc}
          initialCopies={printCopies}
          canBatchPrint={hasStudioFeature(studioSession, 'batchPrint')}
          onRequestUpgrade={(reason) => {
            setShowPrintDialog(false);
            setUpgradeReason(reason);
          }}
          onAdvanceSerialStarts={(updates) => {
            const cmds: Command[] = [];
            for (const o of activeDoc.objects) {
              const nextStart = updates[o.id];
              if (nextStart === undefined || !o.dataBinding) continue;
              const nextBinding = { ...o.dataBinding, serialStart: nextStart };
              cmds.push({
                op: 'update',
                id: o.id,
                changes: {
                  dataBinding: nextBinding,
                  content: resolveDataBinding(nextBinding, { doc: activeDoc, recordIndex: 0 }),
                },
              });
            }
            if (cmds.length > 0) {
              commit(cmds, {
                author: authorName.trim() || 'Operator',
                source: 'manual',
                summary: 'อัปเดตเลข Serial ต่อเนื่องหลังพิมพ์',
              });
            }
          }}
          onClose={() => {
            setShowPrintDialog(false);
            setPrintCopies(1);
          }}
        />
      )}
      {showToolsModal && (
        <PlatformToolsDialog onClose={() => setShowToolsModal(false)} />
      )}

      {showHistoryModal && (
        <VersionHistoryModal
          docTitle={activeDoc.title}
          currentRevision={activeDoc.revision}
          authorName={authorName}
          versions={versionsByDocId[activeDoc.id] || []}
          onChangeAuthorName={(name) => {
            setAuthorName(name);
            try {
              localStorage.setItem('activelable.authorName.v1', name);
            } catch {
              // ignore
            }
          }}
          onRestoreVersion={async (entry) => {
            const restoredSnapshot: LabelDocument = {
              ...structuredClone(entry.snapshot),
              revision: entry.revision,
            };
            const next = await loadDocument(restoredSnapshot);
            setDocState(next);
            setSelectedId(null);
            setPendingProposal(null);
            setLastSavedAt(Date.now());
            const currentList = versionsByDocId[activeDoc.id] || [];
            const idx = currentList.findIndex((v) => v.id === entry.id);
            const trimmedList = idx >= 0 ? currentList.slice(idx) : currentList;
            setVersionsByDocId((prev) => {
              const updatedMap = { ...prev, [activeDoc.id]: trimmedList };
              try {
                localStorage.setItem('activelable.versions.v1', JSON.stringify(updatedMap));
              } catch {
                // ignore
              }
              return updatedMap;
            });
            setRecentJobs((prev) => {
              const existing = prev.find((item) => item.id === next.document.id);
              const updated = dedupeRecentJobs([
                {
                  id: next.document.id,
                  updatedAt: Date.now(),
                  source: existing?.source ?? saveLocation,
                  doc: next.document,
                },
                ...prev.filter((item) => item.id !== next.document.id),
              ]).slice(0, 12);
              try {
                localStorage.setItem('activelable.recent.v2', JSON.stringify(updated));
              } catch {
                // ignore
              }
              saveWorkspaceState({
                activeDoc: next.document,
                recentJobs: updated,
                versionsForDoc: { docId: activeDoc.id, versions: trimmedList },
              });
              return updated;
            });
            setShowHistoryModal(false);
          }}
          onClose={() => setShowHistoryModal(false)}
        />
      )}

      {showSaveModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Save Label File"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setShowSaveModal(false);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.35)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 95,
            padding: 16,
          }}
        >
          <div
            className="modal-card-enter"
            style={{
              width: 'min(440px, 100%)',
              background: '#ffffff',
              borderRadius: 14,
              border: '1px solid #e2e8f0',
              boxShadow: '0 24px 48px rgba(15, 23, 42, 0.18)',
              padding: 20,
              display: 'grid',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15, color: '#0f172a' }}>
                {saveModalMode === 'saveAs'
                  ? 'บันทึกเป็นไฟล์ใหม่ (Save As) — เลือกที่เก็บ'
                  : 'บันทึกไฟล์งานใหม่ — เลือกที่เก็บ'}
              </strong>
              <button type="button" className="context-prop-btn" onClick={() => setShowSaveModal(false)}>
                <X size={16} />
              </button>
            </div>

            <label className="field-stack">
              <span>ชื่อไฟล์ฉลาก</span>
              <input
                value={saveNameDraft}
                onChange={(e) => setSaveNameDraft(e.target.value)}
                placeholder="ตั้งชื่อไฟล์ฉลาก..."
              />
            </label>

            <div className="field-stack">
              <span>เลือกที่เก็บ</span>
              <div className="segmented-tabs" role="tablist" aria-label="Save Location">
                <button
                  type="button"
                  role="tab"
                  aria-selected={saveTargetDraft === 'local'}
                  className={`segmented-tab ${saveTargetDraft === 'local' ? 'active' : ''}`}
                  onClick={() => setSaveTargetDraft('local')}
                >
                  <HardDrive size={14} />
                  <span>Local Workspace</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={saveTargetDraft === 'cloud'}
                  className={`segmented-tab ${saveTargetDraft === 'cloud' ? 'active' : ''}`}
                  onClick={() => setSaveTargetDraft('cloud')}
                >
                  <Cloud size={14} />
                  <span>Cloud Drive</span>
                </button>
              </div>
            </div>

            <div style={{ fontSize: 12, color: '#64748b' }}>
              หลังจากบันทึกครั้งแรกแล้ว ระบบจะเปิดการบันทึกอัตโนมัติ (Auto-Save) ให้อัตโนมัติ
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setShowSaveModal(false)}>
                ยกเลิก
              </button>
              <button
                type="button"
                className="primary"
                onClick={async () => {
                  const finalTitle = saveNameDraft.trim() || activeDoc.title || 'Untitled Label';
                  if (saveModalMode === 'saveAs') {
                    const rand = Math.random().toString(36).slice(2, 6);
                    const clonedDoc: LabelDocument = {
                      ...structuredClone(activeDoc),
                      id: `work-${Date.now()}-${rand}`,
                      revision: 1,
                      title: finalTitle,
                    };
                    const okCloud = await tryPersistCloudLabel(clonedDoc);
                    if (!okCloud) {
                      setShowSaveModal(false);
                      return;
                    }
                    const nextState = await loadDocument(clonedDoc);
                    setDocState(nextState);
                    setSelectedId(null);
                    setPendingProposal(null);
                    setIsSavedFile(true);
                    setHasUnsavedChanges(false);
                    const targetSrc = studioSession?.mode === 'account' ? 'cloud' : saveTargetDraft;
                    setSaveLocation(targetSrc);
                    syncRecentDoc(nextState.document, targetSrc, {
                      author: authorName.trim() || 'Operator',
                      source: 'manual',
                      summary: `บันทึกเป็นไฟล์ใหม่ (Save As → ${targetSrc === 'cloud' ? 'Cloud Drive' : 'Local Workspace'})`,
                    }, { isDraft: false });
                    setShowSaveModal(false);
                    return;
                  }
                  let nextDoc = activeDoc;
                  if (finalTitle !== activeDoc.title) {
                    const updatedState = await executeCommands([{ op: 'setTitle', title: finalTitle }]);
                    setDocState(updatedState);
                    nextDoc = updatedState.document;
                  }
                  const okCloud = await tryPersistCloudLabel(nextDoc);
                  if (!okCloud) {
                    setShowSaveModal(false);
                    return;
                  }
                  setIsSavedFile(true);
                  setHasUnsavedChanges(false);
                  const targetSrc = studioSession?.mode === 'account' ? 'cloud' : saveTargetDraft;
                  setSaveLocation(targetSrc);
                  syncRecentDoc(nextDoc, targetSrc, {
                    author: authorName.trim() || 'Operator',
                    source: 'manual',
                    summary: `บันทึกไฟล์ใหม่ (${targetSrc === 'cloud' ? 'Cloud Drive' : 'Local Workspace'})`,
                  }, { isDraft: false });
                  setShowSaveModal(false);
                }}
              >
                <Save size={14} />
                <span>{saveModalMode === 'saveAs' ? 'บันทึกเป็นไฟล์ใหม่' : 'บันทึกไฟล์'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingLeaveTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="ยังไม่ได้บันทึกฉลาก">
          <div className="modal-card" style={{ maxWidth: 440 }}>
            <div className="modal-head">
              <h2>ยังไม่ได้บันทึกฉลากนี้</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPendingLeaveTarget(null)}
                aria-label="ปิดหน้าต่าง"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 13, color: '#334155', lineHeight: 1.55 }}>
                ฉลาก <strong>{activeDoc.title || 'Untitled Label'}</strong> มีการแก้ไขที่ยังไม่ได้บันทึก
                ต้องการบันทึกเป็น Draft ไว้เปิดดูภายหลัง บันทึกเป็นไฟล์ หรือออกโดยไม่บันทึก?
              </p>
            </div>
            <div className="modal-foot" style={{ flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                onClick={() => setPendingLeaveTarget(null)}
              >
                อยู่หน้านี้ต่อ
              </button>
              <button
                type="button"
                style={{ color: '#b91c1c', borderColor: '#fecaca', background: '#fef2f2' }}
                onClick={() => {
                  const target = pendingLeaveTarget;
                  setHasUnsavedChanges(false);
                  setPendingLeaveTarget(null);
                  runSmoothTransition(() => {
                    setStartNav(target);
                    setShowStartScreen(true);
                  }, 'back');
                }}
              >
                ออกโดยไม่บันทึก
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingLeaveTarget(null);
                  setSaveNameDraft(activeDoc.title || 'Untitled Label');
                  setSaveTargetDraft(saveLocation);
                  setSaveModalMode('save');
                  setShowSaveModal(true);
                }}
              >
                <Save size={14} />
                <span>บันทึกไฟล์...</span>
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const target = pendingLeaveTarget;
                  syncRecentDoc(
                    activeDoc,
                    'local',
                    {
                      author: authorName.trim() || 'Operator',
                      source: 'manual',
                      summary: 'บันทึกเป็น Draft ก่อนออกจากหน้าออกแบบ',
                    },
                    { isDraft: true },
                  );
                  setHasUnsavedChanges(false);
                  setPendingLeaveTarget(null);
                  runSmoothTransition(() => {
                    setStartNav(target);
                    setShowStartScreen(true);
                  }, 'back');
                }}
              >
                บันทึกเป็น Draft แล้วออก
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDelete && (
        <DeleteConfirmDialog
          target={pendingDelete}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            commit([{ op: 'remove', id: pendingDelete.id }]);
            setSelectedId(null);
            setPropertiesOpen(false);
            setPendingDelete(null);
          }}
        />
      )}

      {showAuthModal && (
        <AuthModal
          canDismiss={studioSession !== null}
          initialTab={authModalTab}
          preselectedPlan={authPreselectedPlan}
          onAuthenticated={(sess) => {
            void syncAfterAuth(sess);
          }}
          onClose={() => setShowAuthModal(false)}
        />
      )}

      {upgradeReason && (
        <UpgradeModal
          session={studioSession}
          reason={upgradeReason}
          onClose={() => setUpgradeReason(null)}
          onSessionUpdated={(sess) => setStudioSession(sess)}
          onOpenAuth={() => {
            setAuthModalTab('login');
            setAuthPreselectedPlan(undefined);
            setShowAuthModal(true);
          }}
        />
      )}
    </div>
  );
};
