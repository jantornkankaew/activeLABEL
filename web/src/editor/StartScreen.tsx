import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Boxes,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  FolderOpen,
  HardDrive,
  Home,
  LayoutGrid,
  Lock,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  UserCircle2,
  Wrench,
  X,
} from 'lucide-react';
import {
  DEFAULT_FREE_ENTITLEMENTS,
  cancelStudioMembership,
  changeStudioPassword,
  hasStudioFeature,
  isQuotaFull,
  updateStudioProfile,
  type StudioSession,
} from '../auth/studioAuth';
import '../auth/auth.css';
import { discoverOsPrinters, getSupplySummary, type OsPrinterInfo } from '../bridge';
import { getTelemetrySettings } from '../telemetry';
import { SelectField } from '../components/SelectField';
import { NumberField } from '../components/NumberField';
import type { AiProviderConfig, AiStatusDto, LabelDocument, SupplySummary } from '../types';
import { AiProviderSettings } from '../chat/AiProviderSettings';
import { BrandLogo } from './BrandLogo';
import { LabelSvgRenderer } from './LabelSvgRenderer';
import {
  INDUSTRY_CATEGORIES,
  INDUSTRY_TEMPLATES,
  type IndustryCategory,
} from './industryTemplates';
import {
  deriveLearnedInsights,
  loadHabitProfile,
  recordHabitEvent,
  resetHabitProfile,
  saveHabitProfile,
  type HabitProfile,
} from './habitEngine';
import './start-screen.css';

export function createNewDocFromTemplate(templateDoc: LabelDocument): LabelDocument {
  const cloned = structuredClone(templateDoc);
  const rand = Math.random().toString(36).slice(2, 6);
  const baseTitle = (cloned.title || 'Untitled Label').replace(/\s+\(Copy(?:\s+\d+)?\)$/i, '').trim();
  return {
    ...cloned,
    id: `work-${Date.now()}-${rand}`,
    revision: 1,
    title: `${baseTitle} (Copy)`,
  };
}

export interface RecentJobEntry {
  id: string;
  updatedAt: number;
  source: 'local' | 'cloud';
  isDraft?: boolean;
  doc: LabelDocument;
}

export const DRAFT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function dedupeRecentJobs(list: RecentJobEntry[], now = Date.now()): RecentJobEntry[] {
  const seenIds = new Set<string>();
  const seenFiles = new Set<string>();
  const sorted = [...list].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const out: RecentJobEntry[] = [];
  for (const entry of sorted) {
    if (!entry || !entry.doc) continue;
    if (entry.isDraft && now - (entry.updatedAt || 0) > DRAFT_RETENTION_MS) continue;
    const fileKey = `${(entry.doc.title || '').trim().toLowerCase()}::${entry.doc.width}x${entry.doc.height}`;
    if (seenIds.has(entry.id) || seenFiles.has(fileKey)) continue;
    seenIds.add(entry.id);
    seenFiles.add(fileKey);
    out.push(entry);
  }
  return out;
}

interface StartScreenProps {
  recentJobs: RecentJobEntry[];
  hasActiveDoc: boolean;
  aiStatus: AiStatusDto;
  initialNav?: NavSection;
  studioSession?: StudioSession | null;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
  onSessionUpdated?: (session: StudioSession) => void;
  onAccountCancelled?: (info: { retentionDays: number; backedUpLabels: number; purgeAfter: number }) => void;
  onRequestUpgrade?: (reason: string) => void;
  onDeleteRecentJob?: (jobId: string) => void;
  onSaveAiConfig: (config: AiProviderConfig | null) => Promise<void>;
  onResumeCurrent: () => void;
  onQuickPrint: (doc: LabelDocument, source?: 'local' | 'cloud', copies?: number) => void;
  onOpenDocument: (
    doc: LabelDocument,
    source?: 'local' | 'cloud',
    options?: { fromTemplate?: boolean; isDraft?: boolean },
  ) => void;
}

type NavSection =
  | 'overview'
  | 'templates'
  | 'print'
  | 'rfid'
  | 'usage'
  | 'supplies'
  | 'printers'
  | 'marketplace'
  | 'rfq'
  | 'cloud'
  | 'profile'
  | 'settings';

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleDateString();
}

const BLANK_DOC: LabelDocument = {
  schemaVersion: 1,
  id: 'tpl-blank',
  revision: 0,
  title: 'Untitled Label',
  width: 50,
  height: 30,
  settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
  objects: [],
};

const STOCK_ITEMS = [
  {
    sku: 'LBL-50x25-DT',
    name: 'Direct Thermal 50×25 mm (2,000/roll)',
    onHand: 3,
    reorderPoint: 5,
    maxStock: 12,
    unit: 'rolls',
    trend: [9, 8, 7, 6, 5, 4, 3],
    delta: -1,
    status: 'Reorder Soon',
  },
  {
    sku: 'LBL-100x150-DT',
    name: 'Shipping Thermal 100×150 mm (500/roll)',
    onHand: 14,
    reorderPoint: 6,
    maxStock: 20,
    unit: 'rolls',
    trend: [10, 9, 18, 17, 16, 15, 14],
    delta: -1,
    status: 'Healthy',
  },
  {
    sku: 'RBN-WAX-110x300',
    name: 'Wax-Resin Ribbon 110 mm × 300 m',
    onHand: 8,
    reorderPoint: 4,
    maxStock: 12,
    unit: 'rolls',
    trend: [4, 11, 10, 10, 9, 8, 8],
    delta: 0,
    status: 'Healthy',
  },
  {
    sku: 'RFID-UHF-70x25',
    name: 'RAIN UHF Inlay Label 70×25 mm (M730)',
    onHand: 2,
    reorderPoint: 3,
    maxStock: 10,
    unit: 'rolls',
    trend: [7, 6, 5, 5, 4, 3, 2],
    delta: -1,
    status: 'Reorder Soon',
  },
];

function StockSparkline({ data, isLow, id }: { data: number[]; isLow: boolean; id: string }) {
  const w = 64;
  const h = 24;
  const padY = 3;
  const min = Math.min(...data, 0);
  const max = Math.max(...data, 1);
  const span = Math.max(1, max - min);
  const pts = data.map((v, i) => {
    const x = (i / Math.max(1, data.length - 1)) * (w - 4) + 2;
    const y = h - padY - ((v - min) / span) * (h - padY * 2);
    return { x, y };
  });
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${h} L ${pts[0].x.toFixed(1)} ${h} Z`;
  const stroke = isLow ? '#dc2626' : '#6eb43f';
  const fillId = `spark-grad-${id.replace(/[^a-zA-Z0-9]/g, '')}`;
  const last = pts[pts.length - 1];

  return (
    <svg
      className="stock-spark-svg"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${fillId})`} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="2.4" fill={stroke} stroke="#ffffff" strokeWidth="1" />
    </svg>
  );
}

const PRINTER_ASSETS = [
  { name: 'Zebra ZD421 (203 DPI)', adapter: 'ZPL II / TCP', feedback: 'L2 Buffer', status: 'Simulator Verified', headKm: '12.4 / 50 km' },
  { name: 'TSC TE210 (300 DPI)', adapter: 'TSPL / TCP', feedback: 'L1 Ready/Busy', status: 'Untested', headKm: '4.1 / 30 km' },
  { name: 'Xprinter XP-365B (203 DPI)', adapter: 'TSPL / USB', feedback: 'L0 No Feedback', status: 'Untested', headKm: '1.8 / 25 km' },
];

const MARKETPLACE_ITEMS = [
  { sku: 'LBL-50x25-DT', title: '50×25 mm Direct Thermal Roll (2,000 pcs)', seller: 'Direct Store', compat: 'Verified Fit', price: '165 THB / roll', moq: 'MOQ 10 rolls · Lead 2d' },
  { sku: 'LBL-100x150-DT', title: '100×150 mm Courier Waybill (500 pcs)', seller: 'Direct Store', compat: 'Verified Fit', price: '145 THB / roll', moq: 'MOQ 10 rolls · Lead 1d' },
  { sku: 'RFID-UHF-70x25', title: '70×25 mm RAIN UHF RFID Label (M730)', seller: 'Siam Auto-ID Supply', compat: 'Conditional (Calibration)', price: '4.20 THB / tag', moq: 'MOQ 1,000 pcs · Lead 5d' },
  { sku: 'RBN-WAX-110x300', title: '110 mm × 300 m Wax-Resin Ribbon', seller: 'Direct Store', compat: 'Verified Fit', price: '190 THB / roll', moq: 'MOQ 5 rolls · Lead 1d' },
];

const CLOUD_DRIVE_FILES: { id: string; folder: string; doc: LabelDocument }[] = [
  { id: 'cloud-1', folder: 'Shared Cloud / Logistics', doc: { ...INDUSTRY_TEMPLATES[0].doc, id: 'cloud-ship-1', title: 'Warehouse Export 100×150 (Cloud)' } },
  { id: 'cloud-2', folder: 'Shared Cloud / Manufacturing', doc: { ...INDUSTRY_TEMPLATES[14].doc, id: 'cloud-rfid-1', title: 'Pallet UHF RFID Tag (Cloud)' } },
];

const MiniPreview: React.FC<{ doc: LabelDocument; large?: boolean }> = ({ doc, large = false }) => {
  const maxW = large ? 186 : 164;
  const maxH = large ? 156 : 84;
  const docW = Math.max(1, doc.width);
  const docH = Math.max(1, doc.height);
  const scale = Math.min(maxW / docW, maxH / docH);
  const w = Math.max(24, Math.round(docW * scale));
  const h = Math.max(24, Math.round(docH * scale));

  return (
    <div className="mini-paper" style={{ width: w, height: h, flexShrink: 0 }}>
      <LabelSvgRenderer doc={doc} widthPx={w} heightPx={h} />
    </div>
  );
};

interface CentralRfqItem {
  id: string;
  customerId: string;
  customerName: string;
  sku: string;
  itemName: string;
  qty: number;
  unit: string;
  status: 'rfq_requested' | 'quoted' | 'ordered' | 'invoiced' | 'shipped' | 'received';
  qtNo?: string | null;
  poNo?: string | null;
  invNo?: string | null;
  doNo?: string | null;
  grnNo?: string | null;
  vatAmount?: number | null;
  grandTotal?: number | null;
  supplier: string;
  quotedUnitPrice: number | null;
  quotedTotal: number | null;
  leadTimeDays: number | null;
  carrier?: string;
  trackingNo?: string;
  createdAt: number;
  receivedAt?: number | null;
}

const STOCK_STORAGE_KEY = 'activelabel.stock.v1';

function loadInitialStock() {
  try {
    const raw = localStorage.getItem(STOCK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as typeof STOCK_ITEMS;
    }
  } catch {
    // ignore
  }
  return STOCK_ITEMS;
}

function getUserInitials(name?: string | null, email?: string | null): string {
  const src = (name || email || 'U').trim();
  const words = src
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9\u0E00-\u0E7F]+/, ''))
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const clean = src.replace(/[^A-Za-z0-9\u0E00-\u0E7F]+/g, '');
  return (clean || 'U').slice(0, 2).toUpperCase();
}

export const StartScreen: React.FC<StartScreenProps> = ({
  recentJobs,
  hasActiveDoc,
  aiStatus,
  initialNav = 'overview',
  studioSession = null,
  onOpenAuth,
  onSignOut,
  onSessionUpdated,
  onAccountCancelled,
  onRequestUpgrade,
  onDeleteRecentJob,
  onSaveAiConfig,
  onResumeCurrent,
  onQuickPrint,
  onOpenDocument,
}) => {
  const ent = studioSession?.entitlements || DEFAULT_FREE_ENTITLEMENTS;
  const savedCount = useMemo(() => recentJobs.filter((j) => !j.isDraft).length, [recentJobs]);
  const effectiveUsed = studioSession?.mode === 'account' ? Math.max(ent.usedLabels, savedCount) : savedCount;
  const quotaReached = isQuotaFull(studioSession, savedCount);
  const canRfid = hasStudioFeature(studioSession, 'rfidEncode');

  const guardNewLabel = (proceed: () => void) => {
    if (quotaReached && onRequestUpgrade) {
      onRequestUpgrade(
        `You have reached the ${ent.maxLabels}-label limit on the ${ent.planName} plan. Delete an existing label or upgrade for unlimited labels.`,
      );
      return;
    }
    proceed();
  };
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [habitProfile, setHabitProfile] = useState<HabitProfile>(() => loadHabitProfile());
  const insights = useMemo(() => deriveLearnedInsights(habitProfile), [habitProfile]);

  const [nav, setNav] = useState<NavSection>(initialNav === 'settings' || initialNav === 'profile' ? 'overview' : initialNav);
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(initialNav === 'settings' || initialNav === 'profile');
  const [settingsTab, setSettingsTab] = useState<'account' | 'security' | 'ai' | 'privacy' | 'cancel'>(
    initialNav === 'settings' ? 'ai' : 'account',
  );
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const openSettingsModal = (tab: 'account' | 'security' | 'ai' | 'privacy' | 'cancel') => {
    setSettingsTab(tab);
    setSettingsModalOpen(true);
    setProfileMenuOpen(false);
  };

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!settingsModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsModalOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [settingsModalOpen]);
  const [profFullName, setProfFullName] = useState(studioSession?.user?.fullName || '');
  const [profCompany, setProfCompany] = useState(studioSession?.org?.name || '');
  const [profPhone, setProfPhone] = useState(studioSession?.user?.phone || '');
  const [profMsg, setProfMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [profBusy, setProfBusy] = useState(false);

  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwShowCur, setPwShowCur] = useState(false);
  const [pwShowNew, setPwShowNew] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [cancelConfirmText, setCancelConfirmText] = useState('');
  const [cancelPassword, setCancelPassword] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelMsg, setCancelMsg] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  useEffect(() => {
    setProfFullName(studioSession?.user?.fullName || '');
    setProfCompany(studioSession?.org?.name || '');
    setProfPhone(studioSession?.user?.phone || '');
  }, [studioSession?.user?.fullName, studioSession?.org?.name, studioSession?.user?.phone]);
  const [industry, setIndustry] = useState<IndustryCategory>('All');
  const [query, setQuery] = useState('');
  const [newLabelModalOpen, setNewLabelModalOpen] = useState(false);
  const [modalIndustry, setModalIndustry] = useState<IndustryCategory>('All');
  const [modalQuery, setModalQuery] = useState('');
  const [blankWidthMm, setBlankWidthMm] = useState(50);
  const [blankHeightMm, setBlankHeightMm] = useState(30);

  useEffect(() => {
    if (!newLabelModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNewLabelModalOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [newLabelModalOpen]);

  const modalFilteredTemplates = useMemo(() => {
    const q = modalQuery.trim().toLowerCase();
    return INDUSTRY_TEMPLATES.filter((t) => {
      const catOk = modalIndustry === 'All' || t.industry === modalIndustry;
      const qOk =
        !q ||
        t.doc.title.toLowerCase().includes(q) ||
        t.industry.toLowerCase().includes(q) ||
        t.useCase.toLowerCase().includes(q) ||
        t.sizeLabel.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [modalIndustry, modalQuery]);
  const [quickCopies, setQuickCopies] = useState<number>(() => insights.preferredCopies);
  const [selectedPrinter, setSelectedPrinter] = useState<string>(
    () => insights.topPrinter ?? 'Zebra ZD421 (203 DPI · ZPL II)',
  );
  const [openError, setOpenError] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('activelabel.sidebarCollapsed') === 'true';
    } catch {
      return false;
    }
  });
  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('activelabel.sidebarCollapsed', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const trackHabit = (event: Parameters<typeof recordHabitEvent>[1]) => {
    setHabitProfile((prev) => {
      const next = recordHabitEvent(prev, event);
      saveHabitProfile(next);
      return next;
    });
  };
  const [stockItems, setStockItems] = useState<typeof STOCK_ITEMS>(() => loadInitialStock());
  const [rfqDrafts, setRfqDrafts] = useState<CentralRfqItem[]>([]);
  const [rfqNotice, setRfqNotice] = useState<string | null>(null);
  const [supplySummary, setSupplySummary] = useState<SupplySummary | null>(null);

  const hubEndpoint = () => getTelemetrySettings().endpoint || 'http://127.0.0.1:4180';

  const refreshCentralRfqs = async () => {
    try {
      const res = await fetch(`${hubEndpoint()}/api/rfq`);
      if (!res.ok) return;
      const data = (await res.json()) as { rfqs?: CentralRfqItem[] };
      if (Array.isArray(data.rfqs)) setRfqDrafts(data.rfqs);
    } catch {
      // keep existing local list if central hub is offline
    }
  };

  const submitReorderRfq = async (item: { sku: string; name: string; qty: number; unit: string }) => {
    const settings = getTelemetrySettings();
    setRfqNotice(null);
    try {
      const res = await fetch(`${hubEndpoint()}/api/rfq`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: settings.customerId || 'siam-apparel',
          customerName: settings.customerName && settings.customerName !== 'Unassigned' ? settings.customerName : 'Siam Apparel Co.',
          sku: item.sku,
          itemName: item.name,
          qty: item.qty,
          unit: item.unit,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { rfq: CentralRfqItem };
        setRfqDrafts((prev) => [data.rfq, ...prev.filter((x) => x.id !== data.rfq.id)]);
        setRfqNotice(`ส่งคำขอ ${data.rfq.id} เข้า Marketplace เว็บกลางแล้ว`);
        setNav('rfq');
        return;
      }
    } catch {
      // fallback to local draft when offline
    }
    const localRfq: CentralRfqItem = {
      id: `LOCAL-${String(Date.now()).slice(-5)}`,
      customerId: settings.customerId || 'siam-apparel',
      customerName: settings.customerName || 'Siam Apparel Co.',
      sku: item.sku,
      itemName: item.name,
      qty: item.qty,
      unit: item.unit,
      status: 'rfq_requested',
      supplier: 'Active 5 Direct Store',
      quotedUnitPrice: null,
      quotedTotal: null,
      leadTimeDays: null,
      createdAt: Math.floor(Date.now() / 1000),
    };
    setRfqDrafts((prev) => [localRfq, ...prev]);
    setRfqNotice('เว็บกลางออฟไลน์ — บันทึกคำขอ RFQ ไว้ชั่วคราวในเครื่อง');
    setNav('rfq');
  };

  const handleRfqAction = async (rfq: CentralRfqItem, action: 'accept' | 'receive') => {
    try {
      const res = await fetch(`${hubEndpoint()}/api/rfq/${encodeURIComponent(rfq.id)}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        const data = (await res.json()) as { rfq: CentralRfqItem };
        setRfqDrafts((prev) => prev.map((x) => (x.id === rfq.id ? data.rfq : x)));
        if (action === 'receive') {
          setStockItems((prev) => {
            const next = prev.map((s) => {
              if (s.sku !== rfq.sku) return s;
              const nextOnHand = s.onHand + rfq.qty;
              return {
                ...s,
                onHand: nextOnHand,
                delta: rfq.qty,
                trend: [...s.trend.slice(-6), nextOnHand],
                status: nextOnHand > s.reorderPoint ? 'Healthy' : 'Reorder Soon',
              };
            });
            try {
              localStorage.setItem(STOCK_STORAGE_KEY, JSON.stringify(next));
            } catch {
              // ignore
            }
            return next;
          });
          setRfqNotice(`รับสินค้า ${rfq.sku} +${rfq.qty} ${rfq.unit} เข้า Stock เรียบร้อยแล้ว`);
        } else {
          setRfqNotice(`ยืนยันคำสั่งซื้อ ${rfq.id} แล้ว — รอเว็บกลางจัดส่ง`);
        }
      }
    } catch {
      setRfqNotice('ไม่สามารถติดต่อเว็บกลางได้');
    }
  };
  const [osPrinters, setOsPrinters] = useState<OsPrinterInfo[]>([]);
  const [printersLoading, setPrintersLoading] = useState(false);

  const refreshOsPrinters = (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setPrintersLoading(true);
    discoverOsPrinters()
      .then((res) => setOsPrinters(res.printers))
      .catch(() => {})
      .finally(() => {
        if (!opts?.silent) setPrintersLoading(false);
      });
  };

  useEffect(() => {
    getSupplySummary().then(setSupplySummary).catch(() => {});
    refreshOsPrinters();
    void refreshCentralRfqs();
    const timer = window.setInterval(() => {
      refreshOsPrinters({ silent: true });
      void refreshCentralRfqs();
    }, 5000);
    const onFocus = () => {
      refreshOsPrinters({ silent: true });
      void refreshCentralRfqs();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INDUSTRY_TEMPLATES.filter((t) => {
      const catOk = industry === 'All' || t.industry === industry;
      const qOk =
        !q ||
        t.doc.title.toLowerCase().includes(q) ||
        t.industry.toLowerCase().includes(q) ||
        t.useCase.toLowerCase().includes(q) ||
        t.sizeLabel.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [industry, query]);

  const filteredRecent = useMemo(() => {
    const deduped = dedupeRecentJobs(recentJobs);
    const q = query.trim().toLowerCase();
    if (!q) return deduped;
    return deduped.filter((r) => r.doc.title.toLowerCase().includes(q));
  }, [recentJobs, query]);

  const recentRowRef = useRef<HTMLDivElement>(null);
  const [recentCanScroll, setRecentCanScroll] = useState({ left: false, right: false });

  const syncRecentScrollState = () => {
    const el = recentRowRef.current;
    if (!el) {
      setRecentCanScroll({ left: false, right: false });
      return;
    }
    setRecentCanScroll({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  };

  useEffect(() => {
    syncRecentScrollState();
    window.addEventListener('resize', syncRecentScrollState);
    return () => window.removeEventListener('resize', syncRecentScrollState);
  }, [filteredRecent.length, nav]);

  const scrollRecentBy = (delta: number) => {
    recentRowRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const reorderCount = STOCK_ITEMS.filter((s) => s.onHand <= s.reorderPoint).length;

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOpenError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as LabelDocument;
      if (!parsed || typeof parsed.width !== 'number' || !Array.isArray(parsed.objects)) {
        throw new Error('ไฟล์ JSON ไม่ตรงโครงสร้าง LabelDocument');
      }
      onOpenDocument(parsed, 'local');
    } catch (err) {
      setOpenError(String(err));
    } finally {
      e.target.value = '';
    }
  };

  const navBtn = (id: NavSection, label: string, icon: React.ReactNode, badge?: number | string) => (
    <button
      type="button"
      className={`start-nav-btn ${nav === id ? 'active' : ''}`}
      onClick={() => setNav(id)}
      title={sidebarCollapsed ? (badge !== undefined ? `${label} (${badge})` : label) : undefined}
      aria-label={label}
    >
      <span className="start-nav-icon">{icon}</span>
      {!sidebarCollapsed && <span className="start-nav-text">{label}</span>}
      {!sidebarCollapsed && badge !== undefined && (
        <span className="start-nav-badge tabular-nums">{badge}</span>
      )}
    </button>
  );

  return (
    <div className={`start-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className="start-sidebar" aria-label="Workspace Navigation">
        <div className="start-sidebar-head">
          <BrandLogo compact iconOnly={sidebarCollapsed} />
          <button
            type="button"
            className="sidebar-toggle-btn"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? 'ขยายเมนูด้านซ้าย' : 'ย่อเมนูด้านซ้าย'}
            aria-label={sidebarCollapsed ? 'ขยายเมนูด้านซ้าย' : 'ย่อเมนูด้านซ้าย'}
            aria-expanded={!sidebarCollapsed}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>

        <div className="start-nav-group">
          {navBtn('overview', 'Overview', <Home size={16} />)}
          {hasActiveDoc && (
            <button
              type="button"
              className="start-nav-btn"
              onClick={onResumeCurrent}
              title={sidebarCollapsed ? 'Label Designer' : undefined}
              aria-label="Label Designer"
            >
              <span className="start-nav-icon"><FolderOpen size={16} /></span>
              {!sidebarCollapsed && <span className="start-nav-text">Label Designer</span>}
            </button>
          )}
          {navBtn('templates', 'Templates', <LayoutGrid size={16} />, INDUSTRY_TEMPLATES.length)}
        </div>

        <div className="start-nav-label"><span>Printing &amp; RFID</span></div>
        <div className="start-nav-group">
          {navBtn('print', 'Print Center', <Printer size={16} />)}
          {navBtn('rfid', 'RFID Center', <Radio size={16} />)}
        </div>

        <div className="start-nav-label"><span>Operations</span></div>
        <div className="start-nav-group">
          {navBtn('usage', 'Usage & Cost', <Activity size={16} />)}
          {navBtn('supplies', 'My Supplies', <Boxes size={16} />)}
          {navBtn('printers', 'My Printers & Maint.', <Wrench size={16} />)}
        </div>

        <div className="start-nav-label"><span>Marketplace</span></div>
        <div className="start-nav-group">
          {navBtn('marketplace', 'Marketplace', <ShoppingBag size={16} />)}
          {navBtn('rfq', 'RFQ & Orders', <FileText size={16} />, rfqDrafts.length)}
        </div>

        <div className="start-sidebar-footer">
          <div className="start-divider" />
          {!sidebarCollapsed && (
            <div className="sa-compact-quota">
              <div className="sa-compact-quota-top">
                <span className={`sa-badge ${ent.planCode === 'FREE' ? 'slate' : ent.planCode === 'PRO' ? 'blue' : 'green'}`}>
                  {ent.planCode}
                </span>
                <span className="tabular-nums">
                  {effectiveUsed} / {ent.maxLabels === -1 ? '∞' : ent.maxLabels} labels
                </span>
              </div>
              {ent.maxLabels > 0 && (
                <div className="sa-quota-bar">
                  <div
                    className="sa-quota-fill"
                    style={{
                      width: `${Math.min(100, Math.round((effectiveUsed / ent.maxLabels) * 100))}%`,
                      background: quotaReached ? '#dc2626' : '#008cd2',
                    }}
                  />
                </div>
              )}
              {studioSession?.mode === 'account' ? (
                ent.planCode === 'FREE' && onRequestUpgrade && (
                  <button
                    type="button"
                    className="sa-btn-green"
                    style={{ width: '100%', height: 28, minHeight: 28, fontSize: 11.5, padding: '0 8px' }}
                    onClick={() => onRequestUpgrade('Upgrade to unlock unlimited labels, Batch Print, AI Designer, and RFID.')}
                  >
                    Upgrade Plan
                  </button>
                )
              ) : (
                onOpenAuth && (
                  <button
                    type="button"
                    className="sa-btn-secondary"
                    style={{ width: '100%', height: 28, minHeight: 28, fontSize: 11.5, padding: '0 8px' }}
                    onClick={onOpenAuth}
                  >
                    Sign In to Sync
                  </button>
                )
              )}
            </div>
          )}
          <button
            type="button"
            className="start-nav-btn"
            onClick={() => fileInputRef.current?.click()}
            title={sidebarCollapsed ? 'Open Local File...' : undefined}
            aria-label="Open Local File..."
          >
            <span className="start-nav-icon"><HardDrive size={16} /></span>
            {!sidebarCollapsed && <span className="start-nav-text">Open Local File...</span>}
          </button>
          {navBtn('cloud', 'Cloud Drive', <Cloud size={16} />)}
          <div className="start-sidebar-dock">
            <div className="sa-profile-anchor" ref={profileMenuRef}>
              {studioSession?.mode === 'account' && studioSession.user ? (
                <>
                  <button
                    type="button"
                    className="sa-dock-icon-btn sa-dock-profile"
                    aria-haspopup="menu"
                    aria-expanded={profileMenuOpen}
                    aria-label="เปิดเมนูโปรไฟล์และการตั้งค่า"
                    title={`${studioSession.user.fullName || studioSession.user.email} · ${ent.planCode}`}
                    onClick={() => setProfileMenuOpen((open) => !open)}
                  >
                    <span className="sa-topbar-avatar">
                      {getUserInitials(studioSession.user.fullName, studioSession.user.email)}
                    </span>
                  </button>
  
                  {profileMenuOpen && (
                    <div className="sa-profile-popover" role="menu">
                      <div className="sa-popover-header">
                        <div className="sa-popover-identity">
                          <span className="sa-popover-avatar">
                            {getUserInitials(studioSession.user.fullName, studioSession.user.email)}
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                              <div className="sa-quota-user">{studioSession.user.fullName}</div>
                              <span className={`sa-badge ${ent.planCode === 'FREE' ? 'slate' : ent.planCode === 'PRO' ? 'blue' : 'green'}`} style={{ flexShrink: 0 }}>
                                {ent.planCode}
                              </span>
                            </div>
                            <div className="sa-quota-email">{studioSession.user.email}</div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 500, color: '#64748b' }}>
                            <span>Saved Labels</span>
                            <span className="tabular-nums" style={{ fontWeight: 600, color: '#334155' }}>
                              {effectiveUsed} / {ent.maxLabels === -1 ? '∞' : ent.maxLabels}
                            </span>
                          </div>
                          {ent.maxLabels > 0 && (
                            <div className="sa-quota-bar" style={{ height: 4 }}>
                              <div
                                className="sa-quota-fill"
                                style={{
                                  width: `${Math.min(100, Math.round((effectiveUsed / ent.maxLabels) * 100))}%`,
                                  background: quotaReached ? '#dc2626' : '#008cd2',
                                }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
  
                      {ent.planCode === 'FREE' && onRequestUpgrade && (
                        <button
                          type="button"
                          role="menuitem"
                          className="sa-menu-item"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            onRequestUpgrade('Upgrade to unlock unlimited labels, Batch Print, AI Designer, and RFID.');
                          }}
                        >
                          <Sparkles size={15} color="#6eb43f" /> อัปเกรดแพ็กเกจ
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        className="sa-menu-item"
                        onClick={() => openSettingsModal('account')}
                      >
                        <UserCircle2 size={15} /> โปรไฟล์ &amp; บัญชี
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="sa-menu-item"
                        onClick={() => openSettingsModal('ai')}
                      >
                        <Settings size={15} /> การตั้งค่า (Settings)
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="sa-menu-item"
                        onClick={() => openSettingsModal('security')}
                      >
                        <ShieldCheck size={15} /> ความปลอดภัย &amp; รหัสผ่าน
                      </button>
                      {onSignOut && (
                        <>
                          <div className="sa-popover-divider" />
                          <button
                            type="button"
                            role="menuitem"
                            className="sa-menu-item danger"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              onSignOut();
                            }}
                          >
                            <LogOut size={15} /> ออกจากระบบ
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="sa-dock-icon-btn sa-dock-profile is-guest"
                    aria-haspopup="menu"
                    aria-expanded={profileMenuOpen}
                    aria-label="เปิดเมนู Local Workspace"
                    title="Local Workspace"
                    onClick={() => setProfileMenuOpen((open) => !open)}
                  >
                    <span className="sa-topbar-avatar guest">
                      <UserCircle2 size={18} />
                    </span>
                  </button>
  
                  {profileMenuOpen && (
                    <div className="sa-profile-popover" role="menu">
                      <div className="sa-popover-header">
                        <div className="sa-popover-identity">
                          <span className="sa-popover-avatar guest">L</span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="sa-quota-user">Local Workspace</div>
                            <div className="sa-quota-email">ใช้งานบนเครื่อง (ยังไม่ซิงค์)</div>
                          </div>
                        </div>
                      </div>
                      {onOpenAuth && (
                        <button
                          type="button"
                          role="menuitem"
                          className="sa-menu-item"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            onOpenAuth();
                          }}
                        >
                          <UserCircle2 size={15} color="#008cd2" /> เข้าสู่ระบบ / สมัครสมาชิกฟรี
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        className="sa-menu-item"
                        onClick={() => openSettingsModal('ai')}
                      >
                        <Settings size={15} /> การตั้งค่า (Settings)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="sa-dock-meta">
              <span className="sa-dock-name">
                {studioSession?.mode === 'account' && studioSession.user
                  ? studioSession.user.fullName || studioSession.user.email
                  : 'Local Workspace'}
              </span>
              <span className="sa-dock-sub">
                {studioSession?.mode === 'account' && studioSession.user
                  ? `${ent.planName || ent.planCode} Plan`
                  : 'ใช้งานบนเครื่อง'}
              </span>
            </div>
            <button
              type="button"
              className="sa-dock-icon-btn"
              aria-label="การตั้งค่า (Settings)"
              title="การตั้งค่า (Settings)"
              aria-expanded={settingsModalOpen}
              onClick={() => openSettingsModal(settingsTab === 'cancel' ? 'account' : settingsTab)}
            >
              <Settings size={18} />
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.activelable,application/json"
          style={{ display: 'none' }}
          onChange={handleLocalFileChange}
        />
      </aside>

      <main className="start-main">
        <div className="start-topbar">
          <div>
            <h1>
              {nav === 'overview' && (
                <>
                  <span>Workspace</span>
                  <span style={{ color: '#008cd2' }}>Overview</span>
                </>
              )}
              {nav === 'templates' && 'Industry Label Templates'}
              {nav === 'print' && 'Print Center (Local Print Queue)'}
              {nav === 'rfid' && 'RFID Center (RAIN UHF / GS1 TDS)'}
              {nav === 'usage' && 'Usage Analytics & Cost / ROI'}
              {nav === 'supplies' && 'My Supplies & Reorder Forecast'}
              {nav === 'printers' && 'My Printers & Maintenance'}
              {nav === 'marketplace' && 'Open B2B Supply Marketplace'}
              {nav === 'rfq' && 'Customer-Reviewed RFQ & Orders'}
              {nav === 'cloud' && 'Cloud Drive'}
            </h1>
            <p className="start-subtitle">
              Free, unlimited barcode &amp; RFID label studio — your data stays yours.
            </p>
          </div>
          <div className="start-actions-row">
            <div className="start-search">
              <Search size={15} color="#64748b" />
              <input
                type="text"
                placeholder="Search templates, sizes, recent..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setModalQuery('');
                setModalIndustry('All');
                setNewLabelModalOpen(true);
              }}
            >
              <FilePlus2 size={15} /> New Label
            </button>

          </div>
        </div>

        {openError && <div role="alert" style={{ color: '#dc2626', fontSize: 13 }}>{openError}</div>}

        <div key={nav} className="view-transition-enter" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16, minWidth: 0 }}>
        {nav === 'overview' && (
          <>
            {/* 1. Grand Quick Print Command Stage */}
            {(() => {
              const primaryJob = recentJobs[0]?.doc ?? INDUSTRY_TEMPLATES[3].doc;
              const primarySource = recentJobs[0]?.source ?? 'local';
              const estMeters = ((quickCopies * (primaryJob.height + 3)) / 1000).toFixed(2);
              const estSeconds = Math.max(1, Math.round(((primaryJob.height + 3) / (4 * 25.4)) * quickCopies));
              return (
                <section className="quick-print-stage" aria-label="Quick Print Command Stage">
                  <div className="qp-preview-mat">
                    <MiniPreview doc={primaryJob} large />
                    <span className="qp-preview-caption tabular-nums">
                      {primaryJob.width} × {primaryJob.height} mm · {primaryJob.settings.dpi} DPI
                    </span>
                  </div>

                  <div className="qp-console">
                    <div className="qp-header">
                      <div>
                        <div className="qp-status-line">
                          <span className="qp-live-dot" />
                          Ready to Print · {insights.dominantMode === 'print_heavy' ? 'Print-First Habit Learned' : 'Printer Queue Ready'}
                        </div>
                        <h2 className="qp-title">{primaryJob.title}</h2>
                        <div style={{ fontSize: 11, color: '#008cd2', marginTop: 2 }} className="tabular-nums">
                          {insights.fastestSummary}
                        </div>
                      </div>
                      <SelectField
                        ariaLabel="Target Printer"
                        value={selectedPrinter}
                        onChange={setSelectedPrinter}
                        align="right"
                        style={{ width: 230 }}
                        options={[
                          { value: 'Zebra ZD421 (203 DPI · ZPL II)', label: 'Zebra ZD421 (203 DPI · ZPL II)' },
                          { value: 'TSC TE210 (300 DPI · TSPL)', label: 'TSC TE210 (300 DPI · TSPL)' },
                          { value: 'Xprinter XP-365B (203 DPI)', label: 'Xprinter XP-365B (203 DPI)' },
                          { value: 'System Print Dialog', label: 'System Print Dialog' },
                        ]}
                      />
                    </div>

                    <div className="qp-controls-row">
                      <div className="qp-presets">
                        <span className="qp-presets-label">Copies:</span>
                        {[1, 5, 10, 25, 50, 100].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={`chip-btn tabular-nums ${quickCopies === preset ? 'active' : ''}`}
                            onClick={() => setQuickCopies(preset)}
                          >
                            {preset}
                          </button>
                        ))}
                        <NumberField
                          ariaLabel="Custom Copies"
                          compact
                          min={1}
                          max={10000}
                          value={quickCopies}
                          onChange={setQuickCopies}
                          style={{ width: 96 }}
                        />
                      </div>

                      <div className="qp-estimates tabular-nums">
                        <span>Est. Media: <strong>{estMeters} m</strong></span>
                        <span>Est. Time: <strong>~{estSeconds}s</strong></span>
                      </div>
                    </div>

                    <div className="qp-actions">
                      <button
                        type="button"
                        className="btn-primary btn-lg"
                        onClick={() => {
                          trackHabit({
                            kind: 'print',
                            docId: primaryJob.id,
                            title: primaryJob.title,
                            width: primaryJob.width,
                            height: primaryJob.height,
                            copies: quickCopies,
                            printer: selectedPrinter,
                          });
                          onQuickPrint(structuredClone(primaryJob), primarySource, quickCopies);
                        }}
                      >
                        <Printer size={17} /> Print Now ({quickCopies} labels)
                      </button>
                      <button
                        type="button"
                        className="btn-lg"
                        style={{ background: '#ffffff' }}
                        onClick={() => {
                          trackHabit({
                            kind: 'edit',
                            docId: primaryJob.id,
                            title: primaryJob.title,
                            width: primaryJob.width,
                            height: primaryJob.height,
                          });
                          const fromTpl = recentJobs.length === 0;
                          const docToOpen = fromTpl
                            ? createNewDocFromTemplate(primaryJob)
                            : structuredClone(primaryJob);
                          onOpenDocument(docToOpen, primarySource, { fromTemplate: fromTpl });
                        }}
                      >
                        Edit in Designer
                      </button>
                      <button type="button" onClick={() => setNav('templates')}>
                        Switch Template
                      </button>
                    </div>
                  </div>
                </section>
              );
            })()}

            {/* 2. Compact 1-Line Telemetry Strip (scannable status without bulky cards) */}
            <section className="telemetry-strip" aria-label="Operational Status">
              <div className="telemetry-item">
                <div className="telemetry-meta">
                  <span className="telemetry-label"><Boxes size={12} color="#d97706" /> Stock Alert</span>
                  <span className="telemetry-val tabular-nums">
                    {reorderCount > 0 ? `${reorderCount} SKUs Low` : 'All Healthy'}
                  </span>
                </div>
                <button type="button" className="btn-sm" onClick={() => setNav('supplies')}>
                  Stock
                </button>
              </div>

              <div className="telemetry-item">
                <div className="telemetry-meta">
                  <span className="telemetry-label"><Activity size={12} color="#008cd2" /> Printed</span>
                  <span className="telemetry-val tabular-nums">
                    {supplySummary ? `${supplySummary.totalLabels.toLocaleString()} labels` : '0 labels'}
                  </span>
                </div>
                <button type="button" className="btn-sm" onClick={() => setNav('usage')}>
                  Usage
                </button>
              </div>

              <div className="telemetry-item">
                <div className="telemetry-meta">
                  <span className="telemetry-label"><Printer size={12} color="#4d8e2b" /> Printer Queue</span>
                  <span className="telemetry-val">Idle · 0 Unknown</span>
                </div>
                <button type="button" className="btn-sm" onClick={() => setNav('printers')}>
                  Printers
                </button>
              </div>

              <div className="telemetry-item">
                <div className="telemetry-meta">
                  <span className="telemetry-label"><ShoppingBag size={12} color="#008cd2" /> Batch &amp; Media</span>
                  <span className="telemetry-val">CSV / Verified</span>
                </div>
                <button type="button" className="btn-sm" onClick={() => setNav('marketplace')}>
                  Market
                </button>
              </div>
            </section>

            {/* 3. Ready-to-Print Saved Labels */}
            <section className="start-section">
              <h2 className="recent-header-row">
                <span className="section-title-group">
                  <span className="section-icon-badge"><Clock size={14} /></span>
                  <span>Ready to Print — Recent Labels</span>
                  <span className="section-count-pill">{filteredRecent.length}</span>
                </span>
                {filteredRecent.length > 0 && (
                  <div className="recent-nav-btns">
                    <button
                      type="button"
                      className="recent-nav-btn"
                      aria-label="Scroll recent labels left"
                      disabled={!recentCanScroll.left}
                      onClick={() => scrollRecentBy(-480)}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <button
                      type="button"
                      className="recent-nav-btn"
                      aria-label="Scroll recent labels right"
                      disabled={!recentCanScroll.right}
                      onClick={() => scrollRecentBy(480)}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                )}
              </h2>
              {filteredRecent.length === 0 ? (
                <div className="empty-state">No matching labels found. Click New Label to start blank or choose a template.</div>
              ) : (
                <div
                  className="recent-row"
                  ref={recentRowRef}
                  onScroll={syncRecentScrollState}
                >
                  {filteredRecent.map((item) => (
                    <div key={item.id} className="recent-card">
                      <div className="template-thumb"><MiniPreview doc={item.doc} /></div>
                      <div className="template-meta">
                        <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.doc.title}
                          </span>
                          {item.isDraft && (
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                color: '#92400e',
                                background: '#fef3c7',
                                border: '1px solid #fde68a',
                                borderRadius: 999,
                                padding: '1px 6px',
                                flexShrink: 0,
                              }}
                            >
                              Draft
                            </span>
                          )}
                        </strong>
                        <span className="tabular-nums">
                          {item.doc.width} × {item.doc.height} mm · {item.isDraft ? 'Draft' : item.source === 'cloud' ? 'Cloud' : 'Local'} · {formatRelativeTime(item.updatedAt)}
                        </span>
                      </div>
                      <div className="recent-card-actions">
                        <button
                          type="button"
                          className="btn-sm"
                          onClick={() => {
                            trackHabit({
                              kind: 'edit',
                              docId: item.doc.id,
                              title: item.doc.title,
                              width: item.doc.width,
                              height: item.doc.height,
                            });
                            onOpenDocument(structuredClone(item.doc), item.source, { isDraft: item.isDraft });
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => {
                            trackHabit({
                              kind: 'print',
                              docId: item.doc.id,
                              title: item.doc.title,
                              width: item.doc.width,
                              height: item.doc.height,
                              copies: quickCopies,
                              printer: selectedPrinter,
                            });
                            onQuickPrint(structuredClone(item.doc), item.source, quickCopies);
                          }}
                        >
                          <Printer size={13} /> Print
                        </button>
                        {onDeleteRecentJob && (
                          <button
                            type="button"
                            className="btn-sm"
                            title="Delete saved label"
                            aria-label={`Delete ${item.doc.title}`}
                            style={{ padding: '0 7px', color: '#94a3b8' }}
                            onClick={() => onDeleteRecentJob(item.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {nav === 'overview' && (
          <section className="start-section">
            <h2>
              <span className="section-title-group">
                <span className="section-icon-badge"><Boxes size={14} /></span>
                <span>Stock &amp; Reorder Watchlist</span>
                <span className="section-count-pill">{STOCK_ITEMS.length}</span>
              </span>
              <button type="button" className="btn-sm" onClick={() => setNav('supplies')}>
                View All
              </button>
            </h2>
            <div className="watchlist-card">
              {stockItems.map((item) => {
                const isLow = item.onHand <= item.reorderPoint;
                const fillPct = Math.max(4, Math.min(100, (item.onHand / item.maxStock) * 100));
                const minPct = Math.max(5, Math.min(95, (item.reorderPoint / item.maxStock) * 100));
                const deltaLabel =
                  item.delta < 0 ? `▼ ${item.delta}` : item.delta > 0 ? `▲ +${item.delta}` : '• 0';
                return (
                  <div key={item.sku} className={`watchlist-row stock-row ${isLow ? 'is-low' : 'is-ok'}`}>
                    <div className="stock-meta">
                      <div className="stock-title-line">
                        <strong title={item.name}>{item.name}</strong>
                      </div>
                      <div className="stock-sub-line tabular-nums">
                        <span className="stock-sku-tag">{item.sku}</span>
                        <span className={`stock-delta ${item.delta < 0 ? 'down' : item.delta > 0 ? 'up' : 'flat'}`}>
                          {deltaLabel}
                        </span>
                        <span className="stock-min-label">
                          min {item.reorderPoint} / {item.maxStock} {item.unit}
                        </span>
                      </div>
                      <div className="stock-bar-track" title={`On-hand ${item.onHand} / ${item.maxStock} ${item.unit} (reorder ≤ ${item.reorderPoint})`}>
                        <div
                          className={`stock-bar-fill ${isLow ? 'low' : 'healthy'}`}
                          style={{ width: `${fillPct}%` }}
                        />
                        <span
                          className="stock-bar-min-mark"
                          style={{ left: `${minPct}%` }}
                          title={`Reorder point: ${item.reorderPoint} ${item.unit}`}
                        />
                      </div>
                    </div>

                    <div className="stock-spark-col" title={`7-day trend: ${item.trend.join(' → ')}`}>
                      <StockSparkline data={item.trend} isLow={isLow} id={item.sku} />
                    </div>

                    <div className="stock-right-col tabular-nums">
                      <div className={`stock-qty ${isLow ? 'low' : 'healthy'}`}>
                        <strong>{item.onHand}</strong>
                        <span>{item.unit}</span>
                      </div>
                      {isLow ? (
                        <button
                          type="button"
                          className="btn-primary btn-sm stock-action-btn"
                          onClick={() => {
                            const orderQty = Math.max(1, item.maxStock - item.onHand);
                            void submitReorderRfq({
                              sku: item.sku,
                              name: item.name,
                              qty: orderQty,
                              unit: item.unit,
                            });
                          }}
                        >
                          Reorder
                        </button>
                      ) : (
                        <span className="pill-badge pill-emerald stock-ok-pill">OK</span>
                      )}
                    </div>
                  </div>
                );
              })}
              <div className="watchlist-row" style={{ background: '#f8fafc' }}>
                <div className="watchlist-info">
                  <strong>Batch CSV / Serial Print</strong>
                  <span>Print 100+ SKUs from spreadsheet</span>
                </div>
                <button
                  type="button"
                  className="btn-sm"
                  onClick={() =>
                    onOpenDocument(createNewDocFromTemplate(INDUSTRY_TEMPLATES[0].doc), 'local', {
                      fromTemplate: true,
                    })
                  }
                >
                  Open Batch
                </button>
              </div>
            </div>
          </section>
        )}

        {nav === 'templates' && (
          <section className="start-section">
            <h2>
              <span>
                <Sparkles size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Need a New Design? — Industry Templates ({filteredTemplates.length})
              </span>
            </h2>

            <div className="filter-strip" role="tablist" aria-label="Industry filter">
              {INDUSTRY_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`chip-btn ${industry === cat ? 'active' : ''}`}
                  onClick={() => setIndustry(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="template-grid">
              {filteredTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="template-card"
                  onClick={() => {
                    trackHabit({
                      kind: 'template',
                      docId: tpl.doc.id,
                      title: tpl.doc.title,
                      width: tpl.doc.width,
                      height: tpl.doc.height,
                      industry: tpl.industry,
                    });
                    onOpenDocument(createNewDocFromTemplate(tpl.doc), 'local', { fromTemplate: true });
                  }}
                >
                  <div className="template-thumb"><MiniPreview doc={tpl.doc} /></div>
                  <div className="template-meta">
                    <strong>{tpl.doc.title}</strong>
                    <span className="tabular-nums">{tpl.industry} · {tpl.sizeLabel}</span>
                    <span>{tpl.useCase}</span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {nav === 'print' && (
          <section className="start-section">
            <div className="cloud-banner">
              <div>
                <strong>Local Print Service (`127.0.0.1:47555`)</strong>
                <p>Durable SQLite queue (`pending` → `submitted` / `unknown`), bounded memory, independent of cloud &amp; browser.</p>
              </div>
              <span className="pill-badge pill-emerald">L0–L3 Flow Control</span>
            </div>
          </section>
        )}

        {nav === 'rfid' && (
          <section className="start-section">
            <div className="cloud-banner">
              <div>
                <strong>RAIN UHF RFID &amp; GS1 TDS (`SGTIN-96` / `SSCC-96`)</strong>
                <p>Local serial registry prevents duplicate EPCs. Encode verification and print verification are tracked separately.</p>
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  if (!canRfid && onRequestUpgrade) {
                    onRequestUpgrade('RAIN UHF RFID & EPC Encoding requires the Team / Enterprise package.');
                    return;
                  }
                  guardNewLabel(() =>
                    onOpenDocument(createNewDocFromTemplate(INDUSTRY_TEMPLATES[14].doc), 'local', {
                      fromTemplate: true,
                    }),
                  );
                }}
              >
                {!canRfid && <Lock size={14} />} Open RFID Template
              </button>
            </div>
          </section>
        )}

        {nav === 'usage' && (
          <section className="start-section">
            <div className="pulse-grid">
              <div className="pulse-card" style={{ cursor: 'default' }}>
                <div className="pulse-head"><span>Total Jobs</span><span className="pill-badge pill-emerald">Observed</span></div>
                <div className="pulse-value tabular-nums">{supplySummary?.totalJobs ?? 0}</div>
              </div>
              <div className="pulse-card" style={{ cursor: 'default' }}>
                <div className="pulse-head"><span>Total Labels</span><span className="pill-badge pill-emerald">Local Ledger</span></div>
                <div className="pulse-value tabular-nums">{supplySummary?.totalLabels ?? 0}</div>
              </div>
              <div className="pulse-card" style={{ cursor: 'default' }}>
                <div className="pulse-head"><span>Estimated Media</span><span className="pill-badge pill-slate">Est. Meters</span></div>
                <div className="pulse-value tabular-nums">{(supplySummary?.totalLabelMeters ?? 0).toFixed(2)} m</div>
              </div>
            </div>
          </section>
        )}

        {nav === 'supplies' && (
          <section className="start-section">
            <table className="data-table">
              <thead>
                <tr><th>SKU</th><th>Supply Item</th><th>Verified On-Hand</th><th>Reorder Point</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody className="tabular-nums">
                {STOCK_ITEMS.map((item) => (
                  <tr key={item.sku}>
                    <td><code>{item.sku}</code></td>
                    <td>{item.name}</td>
                    <td>{item.onHand}</td>
                    <td>{item.reorderPoint}</td>
                    <td><span className={`pill-badge ${item.status === 'Reorder Soon' ? 'pill-amber' : 'pill-emerald'}`}>{item.status}</span></td>
                    <td><button type="button" className="btn-sm" onClick={() => setNav('marketplace')}>Find Compatible</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {nav === 'printers' && (
          <section className="start-section" style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <h2 style={{ margin: 0 }}>Installed OS Printers ({osPrinters.length})</h2>
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  ตรวจสอบสถานะ Online / Offline จริงจากเครื่องและเครือข่าย
                </span>
              </div>
              <button type="button" onClick={() => refreshOsPrinters()} disabled={printersLoading}>
                {printersLoading ? 'กำลังตรวจสอบ...' : 'ตรวจสอบสถานะ'}
              </button>
            </div>
            {osPrinters.length > 0 && (
              <table className="data-table">
                <thead>
                  <tr><th>Printer Name</th><th>Status</th><th>Detail</th><th>Default</th></tr>
                </thead>
                <tbody className="tabular-nums">
                  {osPrinters.map((p) => (
                    <tr key={p.name}>
                      <td><strong>{p.name.replace(/_+/g, ' ')}</strong></td>
                      <td>
                        <span
                          className="pill-badge"
                          style={{
                            background: p.online ? '#dcfce7' : '#fef2f2',
                            color: p.online ? '#15803d' : '#b91c1c',
                            border: p.online ? '1px solid #bbf7d0' : '1px solid #fecaca',
                          }}
                        >
                          ● {p.online ? 'Online' : 'Offline'}
                        </span>
                      </td>
                      <td>{p.statusReason || p.status}</td>
                      <td>{p.isDefault ? 'Default' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <table className="data-table">
              <thead>
                <tr><th>Printer Model</th><th>Adapter / Transport</th><th>Feedback Level</th><th>Verification</th><th>Printhead Life</th></tr>
              </thead>
              <tbody className="tabular-nums">
                {PRINTER_ASSETS.map((p) => (
                  <tr key={p.name}>
                    <td><strong>{p.name}</strong></td>
                    <td>{p.adapter}</td>
                    <td>{p.feedback}</td>
                    <td><span className="pill-badge pill-slate">{p.status}</span></td>
                    <td>{p.headKm}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {nav === 'marketplace' && (
          <section className="start-section">
            <div className="cloud-banner" style={{ marginBottom: 14 }}>
              <div>
                <strong>Transparent Open Marketplace</strong>
                <p>Direct listings are clearly labeled. You can also purchase from external suppliers anytime.</p>
              </div>
              <button type="button" className="btn-sm" onClick={() => setNav('rfq')}>
                <Calculator size={14} /> View RFQ Drafts ({rfqDrafts.length})
              </button>
            </div>
            <div className="market-grid">
              {MARKETPLACE_ITEMS.map((m) => (
                <div key={m.sku} className="market-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="pill-badge pill-slate">{m.seller}</span>
                    <span className={`pill-badge ${m.compat.startsWith('Verified') ? 'pill-emerald' : 'pill-amber'}`}>{m.compat}</span>
                  </div>
                  <h3>{m.title}</h3>
                  <div className="market-specs tabular-nums">
                    <div>SKU: <code>{m.sku}</code></div>
                    <div>{m.moq}</div>
                  </div>
                  <div className="market-footer">
                    <strong className="tabular-nums">{m.price}</strong>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => {
                        setNav('rfq');
                        void submitReorderRfq({ sku: m.sku, name: m.title, qty: 5, unit: 'rolls' });
                      }}
                    >
                      Draft RFQ
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {nav === 'rfq' && (
          <section className="start-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: '#475569' }}>
                ซิงก์คำขอเสนอราคาและสถานะจัดส่งกับเว็บกลาง (<code>{hubEndpoint()}</code>)
              </span>
              <button type="button" className="btn-sm" onClick={() => void refreshCentralRfqs()}>
                Refresh Status
              </button>
            </div>
            {rfqNotice && (
              <div
                style={{
                  marginBottom: 12,
                  padding: '8px 12px',
                  borderRadius: 9,
                  background: '#f0f9ff',
                  border: '1px solid #bae6fd',
                  color: '#0369a1',
                  fontSize: 12,
                  fontWeight: 500,
                }}
              >
                {rfqNotice}
              </div>
            )}
            {rfqDrafts.length === 0 ? (
              <div className="empty-state">
                No RFQ or orders yet. Click <strong>Reorder</strong> on the Stock Watchlist to send an RFQ to the Central Marketplace.
              </div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>RFQ / Item</th>
                    <th>Qty</th>
                    <th>Supplier / Quote</th>
                    <th>Status &amp; Tracking</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {rfqDrafts.map((r) => {
                    const statusBadge =
                      r.status === 'received'
                        ? { cls: 'pill-emerald', text: '6. GRN (Received)' }
                        : r.status === 'shipped'
                          ? { cls: 'pill-amber', text: '5. DO (Shipped)' }
                          : r.status === 'invoiced'
                            ? { cls: 'pill-emerald', text: '4. INV (Invoiced)' }
                            : r.status === 'ordered'
                              ? { cls: 'pill-emerald', text: '3. PO (Ordered)' }
                              : r.status === 'quoted'
                                ? { cls: 'pill-emerald', text: '2. QT (Quoted)' }
                                : { cls: 'pill-amber', text: '1. RFQ Requested' };
                    return (
                      <tr key={r.id}>
                        <td>
                          <strong>{r.itemName}</strong>
                          <div style={{ fontSize: 11, color: '#64748b' }}>
                            <code>{r.id}</code> · SKU <code>{r.sku}</code>
                          </div>
                          <div style={{ fontSize: 10.5, color: '#0369a1', marginTop: 2 }}>
                            {[r.qtNo, r.poNo, r.invNo, r.doNo, r.grnNo].filter(Boolean).join(' → ')}
                          </div>
                        </td>
                        <td><strong>{r.qty}</strong> {r.unit}</td>
                        <td>
                          <div>{r.supplier}</div>
                          {r.quotedUnitPrice != null ? (
                            <div style={{ fontSize: 11, color: '#0369a1' }}>
                              {r.quotedUnitPrice.toLocaleString()} THB/{r.unit} (รวม VAT ฿{Number(r.grandTotal ?? r.quotedTotal ?? 0).toLocaleString()})
                            </div>
                          ) : (
                            <div style={{ fontSize: 11, color: '#64748b' }}>รอใบเสนอราคา (QT)</div>
                          )}
                        </td>
                        <td>
                          <span className={`pill-badge ${statusBadge.cls}`}>{statusBadge.text}</span>
                          {r.trackingNo && (
                            <div style={{ fontSize: 11, color: '#475569', marginTop: 3 }}>
                              {r.carrier} · <code>{r.trackingNo}</code>
                            </div>
                          )}
                        </td>
                        <td>
                          {r.status === 'quoted' && (
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              onClick={() => void handleRfqAction(r, 'accept')}
                            >
                              ออก PO สั่งซื้อ
                            </button>
                          )}
                          {r.status === 'shipped' && (
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              style={{ background: '#6eb43f', borderColor: '#6eb43f' }}
                              onClick={() => void handleRfqAction(r, 'receive')}
                            >
                              รับของ &amp; ออก GRN (+{r.qty})
                            </button>
                          )}
                          {r.status === 'rfq_requested' && <span style={{ fontSize: 11, color: '#64748b' }}>รอ QT…</span>}
                          {r.status === 'ordered' && <span style={{ fontSize: 11, color: '#64748b' }}>รอออก INV…</span>}
                          {r.status === 'invoiced' && <span style={{ fontSize: 11, color: '#0f766e', fontWeight: 600 }}>รอจัดส่ง (DO)…</span>}
                          {r.status === 'received' && <span style={{ fontSize: 11, color: '#166534', fontWeight: 600 }}>เข้า Stock แล้ว</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        )}

        {nav === 'cloud' && (
          <section className="start-section">
            <div className="cloud-banner">
              <div>
                <strong>Cloud Drive (Synced Cache)</strong>
                <p>Cached team templates below are ready to open anytime without waiting for cloud sync.</p>
              </div>
              <button type="button" onClick={() => fileInputRef.current?.click()}>
                <HardDrive size={14} /> Open Local File Instead
              </button>
            </div>
            <div className="recent-grid" style={{ marginTop: 14 }}>
              {CLOUD_DRIVE_FILES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="template-card"
                  onClick={() => onOpenDocument(structuredClone(item.doc), 'cloud')}
                >
                  <div className="template-thumb"><MiniPreview doc={item.doc} /></div>
                  <div className="template-meta">
                    <strong>{item.doc.title}</strong>
                    <span>{item.folder}</span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        </div>
      </main>

      {newLabelModalOpen && (
        <div
          className="nl-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="สร้างฉลากใหม่"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNewLabelModalOpen(false);
          }}
        >
          <div className="nl-modal">
            <div className="nl-header">
              <div>
                <h2>สร้างฉลากใหม่</h2>
                <p>เลือกเริ่มจากกระดาษเปล่า (Blank) หรือเลือกแม่แบบสำเร็จรูปตามอุตสาหกรรม</p>
              </div>
              <button
                type="button"
                className="sa-close"
                aria-label="ปิดหน้าต่างสร้างฉลากใหม่"
                onClick={() => setNewLabelModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="nl-body">
              {/* Featured Blank Label Option */}
              <div className="nl-blank-card">
                <div className="nl-blank-preview-wrap">
                  {(() => {
                    const scale = Math.min(100 / Math.max(10, blankWidthMm), 68 / Math.max(10, blankHeightMm));
                    const pw = Math.max(38, Math.round(blankWidthMm * scale));
                    const ph = Math.max(26, Math.round(blankHeightMm * scale));
                    return (
                      <div className="nl-blank-paper tabular-nums" style={{ width: pw, height: ph }}>
                        {blankWidthMm}×{blankHeightMm}
                      </div>
                    );
                  })()}
                </div>

                <div className="nl-blank-info">
                  <div className="nl-blank-title">
                    <strong>เริ่มจากกระดาษเปล่า (Blank Label)</strong>
                    <span className="sa-badge blue">กำหนดขนาดเอง</span>
                  </div>
                  <div className="nl-blank-controls">
                    <div className="nl-dim-field">
                      <span>กว้าง</span>
                      <NumberField
                        value={blankWidthMm}
                        onChange={setBlankWidthMm}
                        min={10}
                        max={300}
                        step={1}
                        compact
                        ariaLabel="Blank label width mm"
                        style={{ width: 96 }}
                      />
                      <span>mm</span>
                    </div>
                    <div className="nl-dim-field">
                      <span>สูง</span>
                      <NumberField
                        value={blankHeightMm}
                        onChange={setBlankHeightMm}
                        min={10}
                        max={300}
                        step={1}
                        compact
                        ariaLabel="Blank label height mm"
                        style={{ width: 96 }}
                      />
                      <span>mm</span>
                    </div>
                  </div>
                  <div className="nl-preset-row">
                    {[
                      [40, 22],
                      [50, 30],
                      [60, 40],
                      [70, 45],
                      [100, 100],
                      [100, 150],
                    ].map(([w, h]) => (
                      <button
                        key={`${w}x${h}`}
                        type="button"
                        className={`chip-btn tabular-nums ${blankWidthMm === w && blankHeightMm === h ? 'active' : ''}`}
                        onClick={() => {
                          setBlankWidthMm(w);
                          setBlankHeightMm(h);
                        }}
                      >
                        {w}×{h}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  className="nl-blank-cta"
                  onClick={() => {
                    guardNewLabel(() => {
                      const doc: LabelDocument = {
                        ...structuredClone(BLANK_DOC),
                        id: `doc-${Date.now()}`,
                        width: blankWidthMm,
                        height: blankHeightMm,
                      };
                      setNewLabelModalOpen(false);
                      onOpenDocument(
                        doc,
                        studioSession?.mode === 'account' ? 'cloud' : 'local',
                        { fromTemplate: true },
                      );
                    });
                  }}
                >
                  <FilePlus2 size={15} /> สร้างฉลากเปล่า
                </button>
              </div>

              {/* Ready-made Industry Templates */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="nl-tpl-head">
                  <div className="section-title-group">
                    <span className="section-icon-badge"><Sparkles size={14} /></span>
                    <strong style={{ fontSize: 14, color: '#0f172a' }}>แม่แบบสำเร็จรูป (Industry Templates)</strong>
                    <span className="section-count-pill">{modalFilteredTemplates.length}</span>
                  </div>
                  <div className="nl-search">
                    <Search size={14} color="#64748b" />
                    <input
                      type="text"
                      placeholder="ค้นหาแม่แบบ เช่น Waybill, Retail, RFID..."
                      value={modalQuery}
                      onChange={(e) => setModalQuery(e.target.value)}
                    />
                  </div>
                </div>

                <div className="filter-strip" role="tablist" aria-label="กรองตามอุตสาหกรรม">
                  {INDUSTRY_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={modalIndustry === cat}
                      className={`chip-btn ${modalIndustry === cat ? 'active' : ''}`}
                      onClick={() => setModalIndustry(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {modalFilteredTemplates.length === 0 ? (
                  <div className="empty-state" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
                    <span>ไม่พบแม่แบบที่ตรงกับคำค้นหา</span>
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={() => {
                        setModalQuery('');
                        setModalIndustry('All');
                      }}
                    >
                      แสดงแม่แบบทั้งหมด ({INDUSTRY_TEMPLATES.length})
                    </button>
                  </div>
                ) : (
                  <div className="nl-template-grid">
                    {modalFilteredTemplates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        className="template-card"
                        onClick={() => {
                          guardNewLabel(() => {
                            trackHabit({
                              kind: 'template',
                              docId: tpl.doc.id,
                              title: tpl.doc.title,
                              width: tpl.doc.width,
                              height: tpl.doc.height,
                              industry: tpl.industry,
                            });
                            setNewLabelModalOpen(false);
                            onOpenDocument(
                              createNewDocFromTemplate(tpl.doc),
                              studioSession?.mode === 'account' ? 'cloud' : 'local',
                              { fromTemplate: true },
                            );
                          });
                        }}
                      >
                        <div className="template-thumb"><MiniPreview doc={tpl.doc} /></div>
                        <div className="template-meta">
                          <strong>{tpl.doc.title}</strong>
                          <span className="tabular-nums">{tpl.industry} · {tpl.sizeLabel}</span>
                          <span>{tpl.useCase}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {settingsModalOpen && (
        <div
          className="sa-settings-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="การตั้งค่าและบัญชี"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsModalOpen(false);
          }}
        >
          <div className="sa-settings-modal">
            <aside className="sa-settings-rail" aria-label="หมวดหมู่การตั้งค่า">
              <div className="sa-settings-rail-title">การตั้งค่า</div>
              <button
                type="button"
                className={`sa-settings-nav ${settingsTab === 'account' ? 'active' : ''}`}
                onClick={() => setSettingsTab('account')}
              >
                <UserCircle2 size={16} /> บัญชี &amp; โปรไฟล์
              </button>
              <button
                type="button"
                className={`sa-settings-nav ${settingsTab === 'security' ? 'active' : ''}`}
                onClick={() => setSettingsTab('security')}
              >
                <ShieldCheck size={16} /> ความปลอดภัย
              </button>
              <button
                type="button"
                className={`sa-settings-nav ${settingsTab === 'ai' ? 'active' : ''}`}
                onClick={() => setSettingsTab('ai')}
              >
                <Sparkles size={16} /> AI &amp; โมเดล
              </button>
              <button
                type="button"
                className={`sa-settings-nav ${settingsTab === 'privacy' ? 'active' : ''}`}
                onClick={() => setSettingsTab('privacy')}
              >
                <Lock size={16} /> ความเป็นส่วนตัว
              </button>
              {studioSession?.mode === 'account' && studioSession.user && (
                <>
                  <div className="sa-settings-rail-spacer" />
                  <button
                    type="button"
                    className={`sa-settings-nav danger ${settingsTab === 'cancel' ? 'active' : ''}`}
                    onClick={() => setSettingsTab('cancel')}
                  >
                    <Trash2 size={16} /> ยกเลิกสมาชิก
                  </button>
                </>
              )}
            </aside>

            <div className="sa-settings-body">
              <div className="sa-settings-header">
                <h2>
                  {settingsTab === 'account' && 'บัญชี & โปรไฟล์'}
                  {settingsTab === 'security' && 'ความปลอดภัย & รหัสผ่าน'}
                  {settingsTab === 'ai' && 'AI & โมเดล'}
                  {settingsTab === 'privacy' && 'ความเป็นส่วนตัว & ข้อมูล'}
                  {settingsTab === 'cancel' && 'ยกเลิกสมาชิก'}
                </h2>
                <button
                  type="button"
                  className="sa-close"
                  aria-label="ปิดหน้าต่างตั้งค่า"
                  onClick={() => setSettingsModalOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="sa-settings-content">
                {settingsTab === 'account' && (
                  studioSession?.mode !== 'account' || !studioSession.user ? (
                    <div className="sa-profile-card">
                      <div className="sa-profile-head">
                        <div>
                          <h3>ยังไม่ได้เข้าสู่ระบบบัญชีคลาวด์</h3>
                          <p>
                            คุณกำลังใช้งานในโหมด Local Workspace บนเครื่องเท่านั้น เข้าสู่ระบบหรือสมัครสมาชิกฟรีเพื่อจัดการโปรไฟล์ ซิงค์ฉลาก และสำรองข้อมูลอัตโนมัติ
                          </p>
                        </div>
                      </div>
                      {onOpenAuth && (
                        <div>
                          <button
                            type="button"
                            className="sa-btn-primary"
                            style={{ padding: '0 22px' }}
                            onClick={() => {
                              setSettingsModalOpen(false);
                              onOpenAuth();
                            }}
                          >
                            เข้าสู่ระบบ / สมัครสมาชิกฟรี
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="sa-profile-banner" style={{ padding: '16px 18px' }}>
                        <div className="sa-profile-banner-left">
                          <div className="sa-profile-avatar-lg" style={{ width: 46, height: 46, fontSize: 16 }}>
                            {getUserInitials(studioSession.user.fullName, studioSession.user.email)}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 15.5, color: '#0f172a' }}>{studioSession.user.fullName}</strong>
                              <span className={`sa-badge ${ent.planCode === 'FREE' ? 'slate' : ent.planCode === 'PRO' ? 'blue' : 'green'}`}>
                                {ent.planName} ({ent.planCode})
                              </span>
                            </div>
                            <div style={{ fontSize: 12.5, color: '#475569', marginTop: 2 }}>
                              {studioSession.org?.name} · {studioSession.user.email}
                            </div>
                            <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                              ฉลากบนคลาวด์: <strong className="tabular-nums">{ent.usedLabels}</strong> /{' '}
                              {ent.maxLabels === -1 ? 'ไม่จำกัด' : `${ent.maxLabels} ฉลาก`}
                            </div>
                          </div>
                        </div>
                        {ent.planCode === 'FREE' && onRequestUpgrade && (
                          <button
                            type="button"
                            className="sa-btn-green"
                            style={{ height: 34, minHeight: 34, fontSize: 12.5, padding: '0 14px' }}
                            onClick={() => {
                              setSettingsModalOpen(false);
                              onRequestUpgrade('อัปเกรดเพื่อปลดล็อกฉลากไม่จำกัด, Batch Print, AI Designer และ RFID');
                            }}
                          >
                            อัปเกรดแพ็กเกจ
                          </button>
                        )}
                      </div>

                      <form
                        className="sa-profile-card"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setProfMsg(null);
                          setProfBusy(true);
                          try {
                            const updated = await updateStudioProfile(studioSession, {
                              fullName: profFullName,
                              companyName: profCompany,
                              phone: profPhone,
                            });
                            onSessionUpdated?.(updated);
                            setProfMsg({ kind: 'ok', text: 'บันทึกข้อมูลโปรไฟล์และบริษัทเรียบร้อยแล้ว' });
                          } catch (err) {
                            setProfMsg({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
                          } finally {
                            setProfBusy(false);
                          }
                        }}
                      >
                        <div className="sa-profile-head">
                          <div>
                            <h3>ข้อมูลส่วนตัวและบริษัท</h3>
                            <p>จัดการชื่อผู้ติดต่อ ชื่อองค์กร และเบอร์โทรสำหรับใบเสนอราคาและซัพพอร์ต</p>
                          </div>
                        </div>

                        <div className="sa-grid-2">
                          <div className="sa-field">
                            <label htmlFor="prof-email">อีเมล (ใช้เข้าสู่ระบบ)</label>
                            <input id="prof-email" className="sa-input" value={studioSession.user.email} readOnly disabled />
                          </div>
                          <div className="sa-field">
                            <label htmlFor="prof-phone">เบอร์โทรศัพท์</label>
                            <input
                              id="prof-phone"
                              className="sa-input"
                              value={profPhone}
                              onChange={(e) => setProfPhone(e.target.value)}
                              placeholder="08x-xxx-xxxx"
                            />
                          </div>
                          <div className="sa-field">
                            <label htmlFor="prof-name">ชื่อ-นามสกุล</label>
                            <input
                              id="prof-name"
                              className="sa-input"
                              value={profFullName}
                              onChange={(e) => setProfFullName(e.target.value)}
                              required
                            />
                          </div>
                          <div className="sa-field">
                            <label htmlFor="prof-company">ชื่อบริษัท / ร้านค้า</label>
                            <input
                              id="prof-company"
                              className="sa-input"
                              value={profCompany}
                              onChange={(e) => setProfCompany(e.target.value)}
                              required
                            />
                          </div>
                        </div>

                        {profMsg && (
                          <div className={profMsg.kind === 'ok' ? 'sa-success' : 'sa-error'}>{profMsg.text}</div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button type="submit" className="sa-btn-primary" style={{ height: 38, minHeight: 38, padding: '0 20px', fontSize: 13 }} disabled={profBusy}>
                            {profBusy ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
                          </button>
                        </div>
                      </form>
                    </>
                  )
                )}

                {settingsTab === 'security' && (
                  studioSession?.mode !== 'account' || !studioSession.user ? (
                    <div className="sa-profile-card">
                      <div className="sa-profile-head">
                        <div>
                          <h3>เข้าสู่ระบบเพื่อจัดการความปลอดภัย</h3>
                          <p>การเปลี่ยนรหัสผ่านและการจัดการเซสชันใช้งานได้สำหรับบัญชีคลาวด์เท่านั้น</p>
                        </div>
                      </div>
                      {onOpenAuth && (
                        <div>
                          <button
                            type="button"
                            className="sa-btn-primary"
                            style={{ padding: '0 22px' }}
                            onClick={() => {
                              setSettingsModalOpen(false);
                              onOpenAuth();
                            }}
                          >
                            เข้าสู่ระบบ / สมัครสมาชิกฟรี
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <form
                      className="sa-profile-card"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setPwMsg(null);
                        if (pwNew.length < 8 || !/[A-Za-z]/.test(pwNew) || !/[0-9]/.test(pwNew)) {
                          setPwMsg({ kind: 'err', text: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร และมีทั้งตัวอักษรและตัวเลข' });
                          return;
                        }
                        if (pwNew !== pwConfirm) {
                          setPwMsg({ kind: 'err', text: 'รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน' });
                          return;
                        }
                        setPwBusy(true);
                        try {
                          const res = await changeStudioPassword(studioSession, {
                            currentPassword: pwCurrent,
                            newPassword: pwNew,
                          });
                          setPwCurrent('');
                          setPwNew('');
                          setPwConfirm('');
                          setPwMsg({
                            kind: 'ok',
                            text: res.message + (res.revokedOtherSessions > 0 ? ` (${res.revokedOtherSessions} อุปกรณ์)` : ''),
                          });
                        } catch (err) {
                          setPwMsg({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
                        } finally {
                          setPwBusy(false);
                        }
                      }}
                    >
                      <div className="sa-profile-head">
                        <div>
                          <h3>เปลี่ยนรหัสผ่าน</h3>
                          <p>เมื่อเปลี่ยนรหัสผ่าน อุปกรณ์อื่นที่ล็อกอินค้างไว้ทั้งหมดจะถูกออกจากระบบทันที</p>
                        </div>
                      </div>

                      <div className="sa-security-note">
                        <ShieldCheck size={15} style={{ flexShrink: 0 }} />
                        <span>
                          เซสชันปลอดภัยระดับ Post-Quantum: <strong>Remember Me 30 วัน</strong> · ตรวจสอบสิทธิ์ทุกครั้งที่เปิดแอป · เข้ารหัส <strong>scrypt-32k + SHA3-512</strong>
                        </span>
                      </div>

                      <div className="sa-field">
                        <label htmlFor="pw-cur">รหัสผ่านปัจจุบัน</label>
                        <div className="sa-input-wrap">
                          <input
                            id="pw-cur"
                            type={pwShowCur ? 'text' : 'password'}
                            className="sa-input"
                            value={pwCurrent}
                            onChange={(e) => setPwCurrent(e.target.value)}
                            placeholder="กรอกรหัสผ่านปัจจุบัน"
                            required
                          />
                          <button
                            type="button"
                            className="sa-eye-btn"
                            onClick={() => setPwShowCur((v) => !v)}
                            aria-label="Toggle current password"
                          >
                            {pwShowCur ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        </div>
                      </div>

                      <div className="sa-grid-2">
                        <div className="sa-field">
                          <label htmlFor="pw-new">รหัสผ่านใหม่</label>
                          <div className="sa-input-wrap">
                            <input
                              id="pw-new"
                              type={pwShowNew ? 'text' : 'password'}
                              className="sa-input"
                              value={pwNew}
                              onChange={(e) => setPwNew(e.target.value)}
                              placeholder="อย่างน้อย 8 ตัวอักษร + ตัวเลข"
                              required
                            />
                            <button
                              type="button"
                              className="sa-eye-btn"
                              onClick={() => setPwShowNew((v) => !v)}
                              aria-label="Toggle new password"
                            >
                              {pwShowNew ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                          </div>
                          {pwNew.length > 0 && (
                            <div className={`sa-strength ${pwNew.length >= 8 && /[A-Za-z]/.test(pwNew) && /[0-9]/.test(pwNew) ? 'ok' : ''}`}>
                              {pwNew.length >= 8 && /[A-Za-z]/.test(pwNew) && /[0-9]/.test(pwNew)
                                ? '✓ รหัสผ่านแข็งแรงปลอดภัย'
                                : 'ต้องมีอย่างน้อย 8 ตัวอักษร และมีทั้งตัวอักษรและตัวเลข'}
                            </div>
                          )}
                        </div>
                        <div className="sa-field">
                          <label htmlFor="pw-cfm">ยืนยันรหัสผ่านใหม่</label>
                          <div className="sa-input-wrap">
                            <input
                              id="pw-cfm"
                              type={pwShowNew ? 'text' : 'password'}
                              className="sa-input"
                              value={pwConfirm}
                              onChange={(e) => setPwConfirm(e.target.value)}
                              placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
                              required
                            />
                            <button
                              type="button"
                              className="sa-eye-btn"
                              onClick={() => setPwShowNew((v) => !v)}
                              aria-label="Toggle confirm new password"
                            >
                              {pwShowNew ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                          </div>
                        </div>
                      </div>

                      {pwMsg && (
                        <div className={pwMsg.kind === 'ok' ? 'sa-success' : 'sa-error'}>{pwMsg.text}</div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button type="submit" className="sa-btn-primary" style={{ height: 38, minHeight: 38, padding: '0 20px', fontSize: 13 }} disabled={pwBusy}>
                          {pwBusy ? 'กำลังเปลี่ยนรหัสผ่าน...' : 'อัปเดตรหัสผ่าน'}
                        </button>
                      </div>
                    </form>
                  )
                )}

                {settingsTab === 'ai' && (
                  <AiProviderSettings aiStatus={aiStatus} onSaveConfig={onSaveAiConfig} />
                )}

                {settingsTab === 'privacy' && (
                  <div style={{ display: 'grid', gap: 12 }}>
                    <div className="cloud-banner">
                      <div>
                        <strong>Privacy &amp; Data Minimization</strong>
                        <p>Label templates, payloads, EPC/TID, internal printer IPs, and private costs remain strictly local. Telemetry is opt-in only.</p>
                      </div>
                      <span className="pill-badge pill-emerald">Local-First Enforced</span>
                    </div>
                    <div className="cloud-banner">
                      <div>
                        <strong>Local Workflow Learning ({habitProfile.totalPrints} prints · {habitProfile.totalEdits} edits)</strong>
                        <p>{insights.fastestSummary}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setHabitProfile(resetHabitProfile())}
                      >
                        Reset Learned Habits
                      </button>
                    </div>
                  </div>
                )}

                {settingsTab === 'cancel' && studioSession?.mode === 'account' && studioSession.user && (
                  <form
                    className="sa-profile-card danger"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setCancelMsg(null);
                      setCancelBusy(true);
                      try {
                        const res = await cancelStudioMembership(studioSession, {
                          currentPassword: cancelPassword,
                          confirmText: cancelConfirmText,
                          reason: cancelReason,
                        });
                        setCancelPassword('');
                        setCancelConfirmText('');
                        setCancelReason('');
                        setSettingsModalOpen(false);
                        onAccountCancelled?.({
                          retentionDays: res.retentionDays,
                          backedUpLabels: res.backedUpLabels,
                          purgeAfter: res.purgeAfter,
                        });
                      } catch (err) {
                        setCancelMsg(err instanceof Error ? err.message : String(err));
                      } finally {
                        setCancelBusy(false);
                      }
                    }}
                  >
                    <div className="sa-profile-head">
                      <div>
                        <h3 style={{ color: '#991b1b' }}>ยกเลิกสมาชิก</h3>
                        <p>
                          หลังยกเลิก ระบบจะออกจากระบบทุกอุปกรณ์ทันทีและ{' '}
                          <strong>สำรองข้อมูลฉลากทั้งหมดของคุณไว้เป็นเวลา 10 วัน</strong>{' '}
                          ก่อนลบถาวร หากสมัครกลับมาหรือเข้าสู่ระบบด้วยอีเมลเดิมภายใน 10 วัน สามารถกู้คืนข้อมูลเดิมได้ทั้งหมด
                        </p>
                      </div>
                      <span className="sa-badge amber" style={{ flexShrink: 0 }}>สำรอง 10 วัน</span>
                    </div>

                    <div className="sa-grid-2" style={{ alignItems: 'end' }}>
                      <div className="sa-field">
                        <label htmlFor="cnl-confirm" style={{ display: 'inline' }}>
                          พิมพ์ <strong>DELETE</strong> เพื่อยืนยัน
                        </label>
                        <input
                          id="cnl-confirm"
                          className="sa-input"
                          value={cancelConfirmText}
                          onChange={(e) => setCancelConfirmText(e.target.value)}
                          placeholder="DELETE"
                          required
                        />
                      </div>
                      <div className="sa-field">
                        <label htmlFor="cnl-pw">รหัสผ่านปัจจุบัน (ยืนยันตัวตน)</label>
                        <input
                          id="cnl-pw"
                          type="password"
                          className="sa-input"
                          value={cancelPassword}
                          onChange={(e) => setCancelPassword(e.target.value)}
                          placeholder="กรอกรหัสผ่านปัจจุบัน"
                          required
                        />
                      </div>
                    </div>

                    <div className="sa-field">
                      <label htmlFor="cnl-reason">เหตุผลในการยกเลิก (ไม่บังคับ)</label>
                      <input
                        id="cnl-reason"
                        className="sa-input"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="เช่น เปลี่ยนไปใช้ระบบอื่นชั่วคราว"
                      />
                    </div>

                    {cancelMsg && <div className="sa-error">{cancelMsg}</div>}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, color: '#64748b' }}>
                        ฉลากบนคลาวด์ที่จะสำรองไว้หากยกเลิก: <strong>{ent.usedLabels} ฉลาก</strong>
                      </span>
                      <button
                        type="submit"
                        className="sa-btn-danger"
                        disabled={
                          cancelBusy ||
                          !(
                            cancelConfirmText.trim().toUpperCase() === 'DELETE' ||
                            cancelConfirmText.trim().toLowerCase() === studioSession.user.email.toLowerCase()
                          )
                        }
                      >
                        <Trash2 size={14} />
                        {cancelBusy ? 'กำลังยกเลิกสมาชิก...' : 'ยืนยันยกเลิกสมาชิก (สำรองข้อมูล 10 วัน)'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
