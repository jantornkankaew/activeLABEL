import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  Lock,
  Monitor,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react';
import { discoverOsPrinters, recordPrintJob, sendNativePrint, type OsPrinterInfo } from '../bridge';
import { SelectField } from '../components/SelectField';
import { NumberField } from '../components/NumberField';
import { resolveObjectContent } from '../editor/dataBinding';
import { BrandLogo } from '../editor/BrandLogo';
import { LabelSvgRenderer } from '../editor/LabelSvgRenderer';
import { buildMultiAcrossDocument, validatePaperAndLabelLayout } from '../editor/paperLayout';
import { analyzePrintQuality, buildBarcodeDpiFitPlan } from '../editor/printQualityAnalyzer';
import type { Command, LabelDocument } from '../types';
import './print-dialog.css';

interface PrintDialogProps {
  doc: LabelDocument;
  initialCopies?: number;
  canBatchPrint?: boolean;
  onRequestUpgrade?: (reason: string) => void;
  onClose: () => void;
  onApplyBarcodeFit?: (commands: Command[]) => void | Promise<void>;
  onAdvanceSerialStarts?: (updates: Record<string, number>) => void;
}

async function renderExactDpiCanvas(doc: LabelDocument): Promise<{
  canvas: HTMLCanvasElement;
  packed1Bit: Uint8Array;
  widthDots: number;
  heightDots: number;
}> {
  const dpi = doc.settings.dpi || 203;
  const widthDots = Math.max(8, Math.round((doc.width * dpi) / 25.4));
  const heightDots = Math.max(8, Math.round((doc.height * dpi) / 25.4));

  const svgEl =
    document.getElementById('ps-preview-svg') ??
    document.getElementById('activelabel-canvas-svg');
  if (!svgEl) {
    const canvas = document.createElement('canvas');
    canvas.width = widthDots;
    canvas.height = heightDots;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthDots, heightDots);
    const strideBytes = Math.ceil(widthDots / 8);
    const packed1Bit = new Uint8Array(strideBytes * heightDots);
    return { canvas, packed1Bit, widthDots, heightDots };
  }

  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll('[data-editor-only="1"]').forEach((n) => n.remove());
  clone.querySelectorAll('foreignObject').forEach((fo) => {
    const innerSvg = fo.querySelector('svg');
    const fw = fo.getAttribute('width') || '10';
    const fh = fo.getAttribute('height') || '10';
    if (innerSvg) {
      const nested = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      nested.setAttribute('x', fo.getAttribute('x') || '0');
      nested.setAttribute('y', fo.getAttribute('y') || '0');
      nested.setAttribute('width', fw);
      nested.setAttribute('height', fh);
      const vb = innerSvg.getAttribute('viewBox');
      if (vb) nested.setAttribute('viewBox', vb);
      const par = innerSvg.getAttribute('preserveAspectRatio');
      if (par) nested.setAttribute('preserveAspectRatio', par);
      nested.innerHTML = innerSvg.innerHTML;
      fo.replaceWith(nested);
    } else {
      const div = fo.querySelector('div');
      if (div) {
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        const x = Number(fo.getAttribute('x') || '0');
        const y = Number(fo.getAttribute('y') || '0');
        const fs = Number.parseFloat(div.style.fontSize || '3') || 3;
        text.setAttribute('x', String(x));
        text.setAttribute('y', String(y + fs));
        text.setAttribute('font-size', String(fs));
        text.setAttribute('font-family', div.style.fontFamily || 'Noto Sans, sans-serif');
        text.setAttribute('font-weight', div.style.fontWeight || '400');
        text.setAttribute('fill', '#000000');
        text.textContent = div.textContent || '';
        fo.replaceWith(text);
      }
    }
  });

  clone.setAttribute('width', String(widthDots));
  clone.setAttribute('height', String(heightDots));
  clone.setAttribute('viewBox', `0 0 ${doc.width} ${doc.height}`);

  const xml = new XMLSerializer().serializeToString(clone);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('ไม่สามารถเรนเดอร์แบบฉลากได้'));
      img.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = widthDots;
    canvas.height = heightDots;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthDots, heightDots);
    ctx.drawImage(img, 0, 0, widthDots, heightDots);

    const imgData = ctx.getImageData(0, 0, widthDots, heightDots);
    const strideBytes = Math.ceil(widthDots / 8);
    const packed1Bit = new Uint8Array(strideBytes * heightDots);
    for (let y = 0; y < heightDots; y += 1) {
      const rowOff = y * strideBytes;
      const srcRow = y * widthDots;
      for (let x = 0; x < widthDots; x += 1) {
        const i = srcRow + x;
        const r = imgData.data[i * 4];
        const g = imgData.data[i * 4 + 1];
        const b = imgData.data[i * 4 + 2];
        const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        const isBlack = lum < 160;
        if (isBlack) {
          packed1Bit[rowOff + (x >> 3)] |= 0x80 >> (x & 7);
        }
        const bw = isBlack ? 0 : 255;
        imgData.data[i * 4] = bw;
        imgData.data[i * 4 + 1] = bw;
        imgData.data[i * 4 + 2] = bw;
        imgData.data[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return { canvas, packed1Bit, widthDots, heightDots };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function inferPrinterLanguage(printerName: string): 'zpl' | 'tspl' {
  const lower = printerName.toLowerCase();
  if (lower.includes('zebra') || lower.includes('zpl') || lower.includes('zd') || lower.includes('zt') || lower.includes('gk')) {
    return 'zpl';
  }
  return 'tspl';
}

function formatPrinterDisplayName(rawName: string): string {
  const withoutPrefix = rawName.includes('__')
    ? rawName.slice(rawName.indexOf('__') + 2)
    : rawName;
  return withoutPrefix.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || rawName;
}

function statusDotColor(status: string, online?: boolean): string {
  if (online === false) return '#dc2626';
  const s = status.toLowerCase();
  if (s === 'printing') return '#2563eb';
  if (s === 'disabled' || s === 'offline') return '#dc2626';
  return '#6eb43f';
}

export const PrintDialog: React.FC<PrintDialogProps> = ({
  doc,
  initialCopies = 1,
  canBatchPrint = true,
  onRequestUpgrade,
  onClose,
  onApplyBarcodeFit,
  onAdvanceSerialStarts,
}) => {
  const [rightTab, setRightTab] = useState<'prompts' | 'batch' | 'calibration'>('prompts');
  const [printers, setPrinters] = useState<OsPrinterInfo[]>([]);
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [printerMenuOpen, setPrinterMenuOpen] = useState(false);
  const printerMenuRef = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<string>('system');
  const [networkIp, setNetworkIp] = useState('192.168.1.100');
  const [copies, setCopies] = useState(initialCopies);
  const [darkness, setDarkness] = useState<number>(12);
  const [speedIps, setSpeedIps] = useState<number>(4);
  const [mediaMethod, setMediaMethod] = useState<'direct_thermal' | 'thermal_transfer'>('direct_thermal');
  const [cutMode, setCutMode] = useState<'tear_off' | 'cutter' | 'peel_off'>('tear_off');
  const [gapMm, setGapMm] = useState<number>(3);
  const acrossGapMm = Math.max(0, Number(doc.settings.acrossGapMm ?? 2) || 0);

  // Preview Stage controls
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [simulate1Bit, setSimulate1Bit] = useState<boolean>(true);
  const [pageIndex, setPageIndex] = useState<number>(0);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');

  // Prompt-at-Print overrides & search filter (for templates with many prompts)
  const [promptQuery, setPromptQuery] = useState('');
  const [serialStartOverrides, setSerialStartOverrides] = useState<Record<string, number>>({});
  const [promptOverrides, setPromptOverrides] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const o of doc.objects) {
      if (o.kind === 'text' || o.kind === 'barcode') {
        init[o.id] = o.content;
      }
    }
    return init;
  });

  // Counter / Serial + Batch CSV
  const [counterEnabled, setCounterEnabled] = useState(false);
  const [counterPrefix, setCounterPrefix] = useState('SN-');
  const [counterStart, setCounterStart] = useState(1);
  const [counterCount, setCounterCount] = useState(5);
  const [csvText, setCsvText] = useState('');

  const [busy, setBusy] = useState(false);
  const [printOverrideDoc, setPrintOverrideDoc] = useState<LabelDocument | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshPrinters = async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoadingPrinters(true);
    try {
      const { printers: list, bridgeConnected: connected } = await discoverOsPrinters();
      setPrinters(list);
      setBridgeConnected(connected);
      setTarget((prevTarget) => {
        if (list.length > 0 && prevTarget === 'system') {
          const preferred = list.find((p) => p.isDefault) ?? list[0];
          return `os:${preferred.name}`;
        }
        return prevTarget;
      });
    } finally {
      if (!opts?.silent) setLoadingPrinters(false);
    }
  };

  useEffect(() => {
    refreshPrinters();
    const timer = window.setInterval(() => {
      refreshPrinters({ silent: true });
    }, 5000);
    const onFocus = () => refreshPrinters({ silent: true });
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (!printerMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (printerMenuRef.current && !printerMenuRef.current.contains(e.target as Node)) {
        setPrinterMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPrinterMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [printerMenuOpen]);

  const selectedPrinterObj = useMemo(
    () => (target.startsWith('os:') ? printers.find((p) => p.name === target.slice(3)) ?? null : null),
    [printers, target],
  );

  const selectedPrinterLabel = useMemo(() => {
    if (target === 'lan') return 'Network Thermal Printer (TCP 9100)';
    if (target.startsWith('os:')) {
      return formatPrinterDisplayName(target.slice(3));
    }
    return 'System Print Dialog (OS)';
  }, [target]);

  const csvRows = useMemo(() => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map((h) => h.trim());
    return lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.trim());
      const row: Record<string, string> = {};
      headers.forEach((h, i) => {
        row[h] = cols[i] ?? '';
      });
      return row;
    });
  }, [csvText]);

  const activeDataSourceRows = doc.dataSources?.[0]?.rows ?? [];
  const effectiveRows = csvRows.length > 0 ? csvRows : activeDataSourceRows;
  const hasSerializedObject = useMemo(
    () => doc.objects.some((o) => o.dataBinding?.sourceType === 'serialize'),
    [doc.objects],
  );
  const isSequentialPrint = hasSerializedObject || counterEnabled || effectiveRows.length > 1;
  const totalRecords =
    effectiveRows.length > 0
      ? effectiveRows.length
      : counterEnabled
        ? Math.max(1, counterCount)
        : hasSerializedObject
          ? Math.max(1, copies)
          : 1;
  const previewLayoutMeta = useMemo(() => buildMultiAcrossDocument(doc), [doc]);
  const labelsPerPageMeta = Math.max(1, previewLayoutMeta.perPage);
  const totalLabels =
    hasSerializedObject && effectiveRows.length === 0 && !counterEnabled
      ? Math.max(1, copies)
      : copies * totalRecords;
  const totalPages = Math.max(1, Math.ceil(totalLabels / labelsPerPageMeta));
  const safePageIdx = Math.min(pageIndex, totalPages - 1);
  const pageStartIdx = safePageIdx * labelsPerPageMeta;
  const safeRecordIdx = Math.min(pageStartIdx, totalRecords - 1);

  const resolveSingleLabelForRecord = useCallback(
    (recIdx: number): LabelDocument => {
      const next = structuredClone(doc);
      const activeCsv = effectiveRows[recIdx];
      const serialVal = `${counterPrefix}${String(counterStart + recIdx).padStart(4, '0')}`;

      next.objects = next.objects.map((o) => {
        if (o.kind !== 'text' && o.kind !== 'barcode') return o;
        if (o.dataBinding?.sourceType === 'serialize') {
          const overrideStart = serialStartOverrides[o.id];
          const effectiveBinding =
            overrideStart !== undefined ? { ...o.dataBinding, serialStart: overrideStart } : o.dataBinding;
          return {
            ...o,
            content: resolveObjectContent({ ...o, dataBinding: effectiveBinding }, { doc, recordIndex: recIdx, row: activeCsv }),
          };
        }
        const hasDynamicBinding = o.dataBinding && o.dataBinding.sourceType !== 'fixed';
        const hasPromptOverride =
          promptOverrides[o.id] !== undefined && promptOverrides[o.id] !== o.content;
        let val =
          hasDynamicBinding && !hasPromptOverride
            ? resolveObjectContent(o, { doc, recordIndex: recIdx, row: activeCsv })
            : (promptOverrides[o.id] ?? o.content);
        if (activeCsv && !hasDynamicBinding) {
          if (activeCsv[o.name]) val = activeCsv[o.name];
          else if (activeCsv[o.id]) val = activeCsv[o.id];
        }
        if (counterEnabled && !hasDynamicBinding && o.kind === 'barcode' && o.symbology !== 'ean13' && effectiveRows.length === 0) {
          val = serialVal;
        }
        return { ...o, content: val };
      });
      return next;
    },
    [doc, promptOverrides, serialStartOverrides, effectiveRows, counterEnabled, counterPrefix, counterStart],
  );

  const resolvedDoc = useMemo<LabelDocument>(
    () => resolveSingleLabelForRecord(safeRecordIdx),
    [resolveSingleLabelForRecord, safeRecordIdx],
  );

  const buildRowForStartIndex = useCallback(
    (startIdx: number, maxTotalLabels?: number) => {
      const baseLayout = buildMultiAcrossDocument(resolveSingleLabelForRecord(startIdx));
      if (baseLayout.perPage <= 1) {
        return baseLayout;
      }
      const stepX = doc.width + acrossGapMm;
      const stepY = doc.height + acrossGapMm;
      const rowObjects: LabelDocument['objects'] = [];
      for (let row = 0; row < baseLayout.rows; row += 1) {
        const offsetY = Number((baseLayout.topOffsetMm + row * stepY).toFixed(2));
        for (let col = 0; col < baseLayout.cols; col += 1) {
          const slotIdx = startIdx + row * baseLayout.cols + col;
          if (maxTotalLabels !== undefined && slotIdx >= maxTotalLabels) continue;
          const clampedIdx = !isSequentialPrint
            ? startIdx
            : effectiveRows.length > 0
              ? Math.min(slotIdx, effectiveRows.length - 1)
              : slotIdx;
          const slotDoc = resolveSingleLabelForRecord(clampedIdx);
          const offsetX = Number((baseLayout.leftOffsetMm + col * stepX).toFixed(2));
          for (const o of slotDoc.objects) {
            rowObjects.push({
              ...structuredClone(o),
              id: `${o.id}__r${row}_c${col}`,
              x: Number((o.x + offsetX).toFixed(2)),
              y: Number((o.y + offsetY).toFixed(2)),
            });
          }
        }
      }
      return {
        ...baseLayout,
        doc: {
          ...baseLayout.doc,
          objects: rowObjects,
        },
      };
    },
    [
      resolveSingleLabelForRecord,
      acrossGapMm,
      isSequentialPrint,
      doc.width,
      doc.height,
      effectiveRows.length,
    ],
  );

  const {
    doc: previewRowDoc,
    cols: labelsAcross,
    rows: labelRowsPerPage,
    perPage: labelsPerPage,
    usedWidthMm: usedRowWidthMm,
    usedHeightMm: usedRowHeightMm,
    paperWidthMm: effectivePaperWidthMm,
    leftOffsetMm,
    rightOffsetMm,
    topOffsetMm,
    bottomOffsetMm,
  } = useMemo(
    () => buildRowForStartIndex(pageStartIdx, totalLabels),
    [buildRowForStartIndex, pageStartIdx, totalLabels],
  );

  const printRowDoc = printOverrideDoc ?? previewRowDoc;

  const paperValidation = useMemo(
    () => validatePaperAndLabelLayout(resolvedDoc),
    [resolvedDoc],
  );
  const qualityReport = useMemo(
    () => analyzePrintQuality(resolvedDoc, resolvedDoc.settings.dpi || 203),
    [resolvedDoc],
  );
  const dpiFitPlan = useMemo(
    () => buildBarcodeDpiFitPlan(resolvedDoc, qualityReport.dpi),
    [resolvedDoc, qualityReport.dpi],
  );

  // Large preview paper geometry scaled generously to fit stage
  const baseScale = useMemo(() => {
    const maxW = 540;
    const maxH = 440;
    return Math.min(maxW / Math.max(1, printRowDoc.width), maxH / Math.max(1, printRowDoc.height));
  }, [printRowDoc.width, printRowDoc.height]);

  const paperPxW = Math.round(printRowDoc.width * baseScale * (zoomPct / 100));
  const paperPxH = Math.round(printRowDoc.height * baseScale * (zoomPct / 100));

  const dpi = printRowDoc.settings.dpi || 203;
  const widthDots = Math.max(8, Math.round((printRowDoc.width * dpi) / 25.4));
  const heightDots = Math.max(8, Math.round((printRowDoc.height * dpi) / 25.4));
  const totalRows = totalPages;
  const estMeters = ((totalRows * (printRowDoc.height + gapMm)) / 1000).toFixed(2);
  const estSeconds = Math.max(1, Math.round(((printRowDoc.height + gapMm) / (speedIps * 25.4)) * totalRows));

  const editableObjects = useMemo(
    () =>
      doc.objects.filter((o) => {
        if (o.kind !== 'text' && o.kind !== 'barcode') return false;
        const q = promptQuery.trim().toLowerCase();
        if (!q) return true;
        return o.name.toLowerCase().includes(q) || o.content.toLowerCase().includes(q);
      }),
    [doc.objects, promptQuery],
  );

  const totalPromptCount = doc.objects.filter((o) => o.kind === 'text' || o.kind === 'barcode').length;

  const resetPrompts = () => {
    const init: Record<string, string> = {};
    for (const o of doc.objects) {
      if (o.kind === 'text' || o.kind === 'barcode') init[o.id] = o.content;
    }
    setPromptOverrides(init);
    setSerialStartOverrides({});
  };

  const handlePrint = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);

    try {
      const renderedRows: {
        rowDoc: LabelDocument;
        canvas: HTMLCanvasElement;
        packed1Bit: Uint8Array;
      }[] = [];

      if (isSequentialPrint && totalRows > 1) {
        for (let rowIdx = 0; rowIdx < totalRows; rowIdx += 1) {
          const rowStartIdx =
            effectiveRows.length === 0 && hasSerializedObject && !counterEnabled
              ? rowIdx * labelsPerPage
              : rowIdx * labelsPerPage;
          const rowLayout = buildRowForStartIndex(rowStartIdx, totalLabels);
          flushSync(() => {
            setPrintOverrideDoc(rowLayout.doc);
          });
          const { canvas, packed1Bit } = await renderExactDpiCanvas(rowLayout.doc);
          renderedRows.push({ rowDoc: rowLayout.doc, canvas, packed1Bit });
        }
      } else {
        const { canvas, packed1Bit } = await renderExactDpiCanvas(printRowDoc);
        renderedRows.push({ rowDoc: printRowDoc, canvas, packed1Bit });
      }

      if (target === 'system') {
        const pageImgs = renderedRows
          .map(
            ({ rowDoc, canvas }) =>
              `<div class="page"><img src="${canvas.toDataURL('image/png')}" style="width:${rowDoc.width}mm;height:${rowDoc.height}mm"/></div>`,
          )
          .join('');
        const win = window.open('', '_blank', 'width=520,height=420');
        if (!win) {
          window.print();
        } else {
          win.document.write(
            `<!doctype html><html><head><title>${printRowDoc.title || 'Label'}</title><style>@page{size:${printRowDoc.width}mm ${printRowDoc.height}mm;margin:0}html,body{margin:0;padding:0;background:#fff}.page{page-break-after:always;break-after:page}.page:last-child{page-break-after:auto;break-after:auto}img{display:block;image-rendering:pixelated}</style></head><body>${pageImgs}<script>window.onload=function(){window.print();setTimeout(()=>window.close(),400);};</script></body></html>`,
          );
          win.document.close();
        }
        await recordPrintJob({
          printerName: 'System Printer',
          widthMm: printRowDoc.width,
          heightMm: printRowDoc.height,
          gapMm,
          copies: totalRows,
          dpi,
          mediaType: mediaMethod,
          status: 'printed',
        }).catch(() => {});
        const serialUpdates: Record<string, number> = {};
        for (const o of doc.objects) {
          if (o.dataBinding?.sourceType === 'serialize') {
            const startVal = serialStartOverrides[o.id] ?? o.dataBinding.serialStart ?? 1;
            const stepVal = Math.max(1, Number(o.dataBinding.serialStep ?? 1) || 1);
            serialUpdates[o.id] = startVal + totalLabels * stepVal;
          }
        }
        if (Object.keys(serialUpdates).length > 0) {
          setSerialStartOverrides((prev) => ({ ...prev, ...serialUpdates }));
          onAdvanceSerialStarts?.(serialUpdates);
        }
        if (counterEnabled) {
          setCounterStart((prev) => prev + totalLabels);
        }
        setStatusMsg(`ส่งพิมพ์เรียบร้อยแล้ว (${totalLabels} ดวง · ${totalRows} แถว · ${speedIps} IPS)`);
        return;
      }

      const isLan = target === 'lan';
      const printerName = target.startsWith('os:') ? target.slice(3) : '';
      const language = isLan ? 'zpl' : inferPrinterLanguage(printerName);

      let totalBytesSent = 0;
      if (renderedRows.length > 1) {
        for (const item of renderedRows) {
          const res = await sendNativePrint({
            document: item.rowDoc,
            language,
            mode: 'bitmap',
            transport: isLan ? 'lan' : 'os_raw',
            host: isLan ? networkIp.trim() : undefined,
            port: isLan ? 9100 : undefined,
            printerName: isLan ? undefined : printerName,
            copies: 1,
            darkness,
            speed: speedIps,
            gapMm,
            packed1BitBase64: uint8ToBase64(item.packed1Bit),
            bitmapWidth: widthDots,
            bitmapHeight: heightDots,
          });
          totalBytesSent += res.bytesSent || 0;
        }
      } else {
        const res = await sendNativePrint({
          document: printRowDoc,
          language,
          mode: 'bitmap',
          transport: isLan ? 'lan' : 'os_raw',
          host: isLan ? networkIp.trim() : undefined,
          port: isLan ? 9100 : undefined,
          printerName: isLan ? undefined : printerName,
          copies: totalRows,
          darkness,
          speed: speedIps,
          gapMm,
          packed1BitBase64: uint8ToBase64(renderedRows[0].packed1Bit),
          bitmapWidth: widthDots,
          bitmapHeight: heightDots,
        });
        totalBytesSent += res.bytesSent || 0;
      }

      const serialUpdates: Record<string, number> = {};
      for (const o of doc.objects) {
        if (o.dataBinding?.sourceType === 'serialize') {
          const startVal = serialStartOverrides[o.id] ?? o.dataBinding.serialStart ?? 1;
          const stepVal = Math.max(1, Number(o.dataBinding.serialStep ?? 1) || 1);
          serialUpdates[o.id] = startVal + totalLabels * stepVal;
        }
      }
      if (Object.keys(serialUpdates).length > 0) {
        setSerialStartOverrides((prev) => ({ ...prev, ...serialUpdates }));
        onAdvanceSerialStarts?.(serialUpdates);
      }
      if (counterEnabled) {
        setCounterStart((prev) => prev + totalLabels);
      }
      const sizeKb = (totalBytesSent / 1024).toFixed(1);
      setStatusMsg(`ส่งพิมพ์เรียบร้อยแล้ว (${totalLabels} ดวง · ${totalRows} แถว · ${sizeKb} KB · ${speedIps} IPS)`);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setPrintOverrideDoc(null);
      setBusy(false);
    }
  };

  return (
    <div className="print-studio-backdrop" role="dialog" aria-modal="true" aria-label="Print Preview Studio">
      <div className="print-studio-shell">
        {/* Header */}
        <div className="ps-header">
          <div className="ps-header-left">
            <BrandLogo compact />
            <span className="ps-doc-pill">
              Label: {resolvedDoc.width} × {resolvedDoc.height} mm
              {(labelsAcross > 1 || effectivePaperWidthMm > resolvedDoc.width || printRowDoc.height > resolvedDoc.height)
                ? ` · Paper: ${effectivePaperWidthMm} × ${printRowDoc.height} mm (${labelsAcross} across)`
                : ''} · {dpi} DPI
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* 2-Column Studio Body */}
        <div className="ps-body">
          {/* Left: Large Preview Stage */}
          <div className="ps-preview-col">
            <div className="ps-preview-toolbar">
              <div className="ps-zoom-group">
                {[75, 100, 125, 150].map((z) => (
                  <button
                    key={z}
                    type="button"
                    className={zoomPct === z ? 'active' : ''}
                    onClick={() => setZoomPct(z)}
                  >
                    {z}%
                  </button>
                ))}
              </div>

              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 8,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  color: '#334155',
                }}
                className="tabular-nums"
              >
                Page {safePageIdx + 1} / {totalPages}
              </div>

              <label className="ps-inline-check">
                <input
                  type="checkbox"
                  checked={simulate1Bit}
                  onChange={(e) => setSimulate1Bit(e.target.checked)}
                />
                <span>1-Bit Thermal Preview</span>
              </label>
            </div>

            <div className="ps-preview-stage-wrap">
              {totalPages > 1 && (
                <button
                  type="button"
                  className="ps-slide-arrow prev"
                  aria-label="Previous Page"
                  disabled={safePageIdx <= 0}
                  onClick={() => {
                    setSlideDir('prev');
                    setPageIndex((i) => Math.max(0, i - 1));
                  }}
                >
                  <ChevronLeft size={18} />
                </button>
              )}

              <div className="ps-preview-stage">
                <div
                  key={`page-${safePageIdx}`}
                  className={`ps-paper ${simulate1Bit ? 'thermal-1bit' : ''} ${totalPages > 1 ? `ps-slide-${slideDir}` : ''}`}
                  style={{ width: paperPxW, height: paperPxH, position: 'relative' }}
                >
                <LabelSvgRenderer
                  doc={printRowDoc}
                  widthPx={paperPxW}
                  heightPx={paperPxH}
                  svgId="ps-preview-svg"
                />
                {(labelsPerPage > 1 ||
                  effectivePaperWidthMm > resolvedDoc.width ||
                  printRowDoc.height > resolvedDoc.height ||
                  leftOffsetMm > 0 ||
                  rightOffsetMm > 0 ||
                  topOffsetMm > 0 ||
                  bottomOffsetMm > 0) && (
                  <svg
                    viewBox={`0 0 ${printRowDoc.width} ${printRowDoc.height}`}
                    width={paperPxW}
                    height={paperPxH}
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      pointerEvents: 'none',
                    }}
                  >
                    {leftOffsetMm > 0 && (
                      <rect
                        x={0}
                        y={0}
                        width={leftOffsetMm}
                        height={printRowDoc.height}
                        fill="rgba(148, 163, 184, 0.22)"
                      />
                    )}
                    {rightOffsetMm > 0 && (
                      <rect
                        x={printRowDoc.width - rightOffsetMm}
                        y={0}
                        width={rightOffsetMm}
                        height={printRowDoc.height}
                        fill="rgba(148, 163, 184, 0.22)"
                      />
                    )}
                    {topOffsetMm > 0 && (
                      <rect
                        x={leftOffsetMm}
                        y={0}
                        width={usedRowWidthMm}
                        height={topOffsetMm}
                        fill="rgba(148, 163, 184, 0.22)"
                      />
                    )}
                    {bottomOffsetMm > 0 && (
                      <rect
                        x={leftOffsetMm}
                        y={topOffsetMm + usedRowHeightMm}
                        width={usedRowWidthMm}
                        height={bottomOffsetMm}
                        fill="rgba(148, 163, 184, 0.22)"
                      />
                    )}
                    {acrossGapMm > 0 &&
                      Array.from({ length: Math.max(0, labelsAcross - 1) }).map((_, col) => {
                        const gapX = leftOffsetMm + (col + 1) * resolvedDoc.width + col * acrossGapMm;
                        return (
                          <rect
                            key={`gap-x-${col}`}
                            x={gapX}
                            y={topOffsetMm}
                            width={acrossGapMm}
                            height={usedRowHeightMm}
                            fill="rgba(148, 163, 184, 0.28)"
                          />
                        );
                      })}
                    {acrossGapMm > 0 &&
                      Array.from({ length: Math.max(0, labelRowsPerPage - 1) }).map((_, row) => {
                        const gapY = topOffsetMm + (row + 1) * resolvedDoc.height + row * acrossGapMm;
                        return (
                          <rect
                            key={`gap-y-${row}`}
                            x={leftOffsetMm}
                            y={gapY}
                            width={usedRowWidthMm}
                            height={acrossGapMm}
                            fill="rgba(148, 163, 184, 0.28)"
                          />
                        );
                      })}
                    {Array.from({ length: labelRowsPerPage }).map((_, row) =>
                      Array.from({ length: labelsAcross }).map((__, col) => {
                        const slotX = leftOffsetMm + col * (resolvedDoc.width + acrossGapMm);
                        const slotY = topOffsetMm + row * (resolvedDoc.height + acrossGapMm);
                        return (
                          <rect
                            key={`slot-${row}-${col}`}
                            x={slotX + 0.12}
                            y={slotY + 0.12}
                            width={Math.max(0.5, resolvedDoc.width - 0.24)}
                            height={Math.max(0.5, resolvedDoc.height - 0.24)}
                            rx={0.8}
                            fill="none"
                            stroke="rgba(0, 140, 210, 0.55)"
                            strokeWidth={0.28}
                            strokeDasharray="1.2 0.8"
                          />
                        );
                      }),
                    )}
                  </svg>
                )}
                </div>
              </div>

              {totalPages > 1 && (
                <button
                  type="button"
                  className="ps-slide-arrow next"
                  aria-label="Next Page"
                  disabled={safePageIdx >= totalPages - 1}
                  onClick={() => {
                    setSlideDir('next');
                    setPageIndex((i) => Math.min(totalPages - 1, i + 1));
                  }}
                >
                  <ChevronRight size={18} />
                </button>
              )}

              {totalPages > 1 && (
                <div className="ps-slide-dots" aria-label="Page Slideshow">
                  {Array.from({ length: Math.min(totalPages, 10) }).map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`ps-slide-dot ${safePageIdx === idx ? 'active' : ''}`}
                      aria-label={`Page ${idx + 1}`}
                      onClick={() => {
                        setSlideDir(idx >= safePageIdx ? 'next' : 'prev');
                        setPageIndex(idx);
                      }}
                    />
                  ))}
                  {totalPages > 10 && (
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#475569', marginLeft: 4 }} className="tabular-nums">
                      {safePageIdx + 1}/{totalPages}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="ps-preview-footer">
              <span>Raster: <strong>{widthDots} × {heightDots} dots</strong></span>
              <span
                style={{
                  fontWeight: 600,
                  color: qualityReport.ok
                    ? '#15803d'
                    : qualityReport.errorCount > 0
                      ? '#b91c1c'
                      : '#b45309',
                }}
                title={
                  qualityReport.ok
                    ? `เหมาะสำหรับพิมพ์ที่ ${qualityReport.dpi} DPI`
                    : qualityReport.issues.map((i) => `${i.elementName}: ${i.message}`).join('\n')
                }
              >
                {qualityReport.ok
                  ? `✓ ${qualityReport.dpi} DPI OK`
                  : `⚠ ${qualityReport.issues.length} ความคมชัด`}
              </span>
              <span>Est. Media: <strong>{estMeters} m</strong></span>
              <span>Est. Time: <strong>~{estSeconds}s</strong> ({speedIps} IPS)</span>
            </div>
          </div>

          {/* Right: Pinned Printer & Copies + Scrollable Prompt/Calibration */}
          <div className="ps-controls-col">
            {/* Always-visible Quick Dispatch Bar */}
            <div className="ps-pinned-dispatch">
              <div className="ps-pinned-row">
                <div className="ps-field">
                  <div className="ps-field-label-row">
                    <span>Printer Target</span>
                    <span className="ps-printer-status">
                      <span
                        className="ps-status-dot"
                        style={{
                          background: !bridgeConnected
                            ? '#f59e0b'
                            : printers.some((p) => p.online)
                              ? '#6eb43f'
                              : '#dc2626',
                        }}
                      />
                      {bridgeConnected
                        ? `${printers.filter((p) => p.online).length} online / ${printers.length} installed`
                        : 'Bridge offline'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <div className="ps-printer-dropdown" ref={printerMenuRef}>
                      <button
                        type="button"
                        className={`ps-select-trigger ${printerMenuOpen ? 'open' : ''}`}
                        aria-haspopup="listbox"
                        aria-expanded={printerMenuOpen}
                        onClick={() => setPrinterMenuOpen((v) => !v)}
                      >
                        <span className="ps-select-trigger-main">
                          {target === 'lan' ? (
                            <Wifi size={14} color="#008cd2" style={{ flexShrink: 0 }} />
                          ) : target === 'system' ? (
                            <Monitor size={14} color="#475569" style={{ flexShrink: 0 }} />
                          ) : (
                            <Printer size={14} color="#008cd2" style={{ flexShrink: 0 }} />
                          )}
                          <span className="ps-select-trigger-text">{selectedPrinterLabel}</span>
                          {selectedPrinterObj && (
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 600,
                                padding: '1px 7px',
                                borderRadius: 999,
                                background: selectedPrinterObj.online ? '#dcfce7' : '#fef2f2',
                                color: selectedPrinterObj.online ? '#15803d' : '#b91c1c',
                                border: selectedPrinterObj.online ? '1px solid #bbf7d0' : '1px solid #fecaca',
                                flexShrink: 0,
                              }}
                            >
                              {selectedPrinterObj.online ? 'Online' : 'Offline'}
                            </span>
                          )}
                          {selectedPrinterObj?.isDefault && (
                            <span className="ps-badge-default">Default</span>
                          )}
                        </span>
                        <ChevronDown size={14} color="#64748b" style={{ flexShrink: 0 }} />
                      </button>

                      {printerMenuOpen && (
                        <div className="ps-select-menu" role="listbox" aria-label="Printer Target">
                          {printers.length > 0 && (
                            <>
                              <div className="ps-select-group-label">
                                Installed Printers ({printers.length})
                              </div>
                              {printers.map((p) => {
                                const val = `os:${p.name}`;
                                const isSelected = target === val;
                                return (
                                  <button
                                    key={p.name}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    className={`ps-select-option ${isSelected ? 'selected' : ''}`}
                                    onClick={() => {
                                      setTarget(val);
                                      setPrinterMenuOpen(false);
                                    }}
                                  >
                                    <span className="ps-select-option-icon">
                                      <Printer size={14} />
                                    </span>
                                    <span className="ps-select-option-body">
                                      <span className="ps-select-option-title">
                                        <span>{formatPrinterDisplayName(p.name)}</span>
                                        <span
                                          style={{
                                            fontSize: 10,
                                            fontWeight: 600,
                                            padding: '1px 6px',
                                            borderRadius: 999,
                                            background: p.online ? '#dcfce7' : '#fef2f2',
                                            color: p.online ? '#15803d' : '#b91c1c',
                                            border: p.online ? '1px solid #bbf7d0' : '1px solid #fecaca',
                                          }}
                                        >
                                          {p.online ? 'Online' : 'Offline'}
                                        </span>
                                        {p.isDefault && <span className="ps-badge-default">Default</span>}
                                      </span>
                                      <span className="ps-select-option-sub">
                                        {p.statusReason || p.status} · {p.name}
                                      </span>
                                    </span>
                                    <span
                                      className="ps-status-dot"
                                      style={{ background: statusDotColor(p.status, p.online) }}
                                    />
                                    {isSelected && <Check size={14} color="#008cd2" style={{ flexShrink: 0 }} />}
                                  </button>
                                );
                              })}
                            </>
                          )}

                          <div className="ps-select-group-label">Direct &amp; System</div>
                          <button
                            type="button"
                            role="option"
                            aria-selected={target === 'lan'}
                            className={`ps-select-option ${target === 'lan' ? 'selected' : ''}`}
                            onClick={() => {
                              setTarget('lan');
                              setPrinterMenuOpen(false);
                            }}
                          >
                            <span className="ps-select-option-icon">
                              <Wifi size={14} />
                            </span>
                            <span className="ps-select-option-body">
                              <span className="ps-select-option-title">
                                <span>Network Thermal Printer (TCP 9100)</span>
                              </span>
                              <span className="ps-select-option-sub">
                                Direct ZPL / TSPL over LAN IP
                              </span>
                            </span>
                            {target === 'lan' && <Check size={14} color="#008cd2" style={{ flexShrink: 0 }} />}
                          </button>

                          <button
                            type="button"
                            role="option"
                            aria-selected={target === 'system'}
                            className={`ps-select-option ${target === 'system' ? 'selected' : ''}`}
                            onClick={() => {
                              setTarget('system');
                              setPrinterMenuOpen(false);
                            }}
                          >
                            <span className="ps-select-option-icon">
                              <Monitor size={14} />
                            </span>
                            <span className="ps-select-option-body">
                              <span className="ps-select-option-title">
                                <span>System Print Dialog (OS)</span>
                              </span>
                              <span className="ps-select-option-sub">
                                Standard OS print sheet &amp; PDF export
                              </span>
                            </span>
                            {target === 'system' && <Check size={14} color="#008cd2" style={{ flexShrink: 0 }} />}
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => refreshPrinters()}
                      disabled={loadingPrinters}
                      title="Refresh OS Printers"
                      style={{ height: 34, minHeight: 34, width: 34, padding: 0, display: 'grid', placeItems: 'center', flexShrink: 0 }}
                    >
                      <RefreshCw size={13} />
                    </button>
                  </div>
                </div>

                <div className="ps-field">
                  <span>Copies</span>
                  <NumberField
                    ariaLabel="Copies"
                    min={1}
                    max={10000}
                    value={copies}
                    onChange={setCopies}
                  />
                </div>
              </div>

              {target === 'lan' && (
                <label className="ps-field">
                  <span>Printer IP Address (TCP 9100)</span>
                  <input value={networkIp} onChange={(e) => setNetworkIp(e.target.value)} placeholder="192.168.1.100" />
                </label>
              )}

              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {[1, 5, 10, 25, 50, 100].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`chip-btn tabular-nums ${copies === n ? 'active' : ''}`}
                    style={{ height: 24, minHeight: 24, padding: '0 9px', fontSize: 11 }}
                    onClick={() => setCopies(n)}
                  >
                    {n}×
                  </button>
                ))}
              </div>
            </div>

            <div className="ps-tabs" role="tablist">
              <button
                type="button"
                className={rightTab === 'prompts' ? 'active' : ''}
                onClick={() => setRightTab('prompts')}
              >
                <Sparkles size={13} />
                <span>Prompt</span>
                <span className="ps-tab-count">{totalPromptCount}</span>
              </button>
              <button
                type="button"
                className={rightTab === 'batch' ? 'active' : ''}
                onClick={() => setRightTab('batch')}
              >
                <Layers size={13} />
                <span>Batch</span>
                {totalRecords > 1 && <span className="ps-tab-count">{totalRecords}</span>}
              </button>
              <button
                type="button"
                className={rightTab === 'calibration' ? 'active' : ''}
                onClick={() => setRightTab('calibration')}
              >
                <Sliders size={13} />
                <span>Settings</span>
              </button>
            </div>

            <div className="ps-panel">
              {rightTab === 'prompts' && (
                <div className="ps-section">
                  <div className="ps-section-head">
                    <h4>Prompt at Print ({totalPromptCount} fields)</h4>
                    {totalPromptCount > 0 && (
                      <button type="button" className="btn-sm" onClick={resetPrompts} style={{ height: 24, minHeight: 24, fontSize: 11, padding: '0 8px' }}>
                        <RotateCcw size={11} /> Reset
                      </button>
                    )}
                  </div>

                  {totalPromptCount > 8 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, border: '1px solid #cbd5e1', borderRadius: 7, padding: '0 8px', height: 30 }}>
                      <Search size={13} color="#64748b" />
                      <input
                        type="text"
                        placeholder="Filter prompt fields..."
                        value={promptQuery}
                        onChange={(e) => setPromptQuery(e.target.value)}
                        style={{ border: 0, outline: 0, width: '100%', fontSize: 12 }}
                      />
                    </div>
                  )}

                  {editableObjects.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
                      No matching prompt fields.
                    </p>
                  ) : (
                    <div className="ps-prompt-grid">
                      {editableObjects.map((o) => {
                        if (o.dataBinding?.sourceType === 'serialize') {
                          const startVal = serialStartOverrides[o.id] ?? o.dataBinding.serialStart ?? 1;
                          const effectiveBinding = { ...o.dataBinding, serialStart: startVal };
                          const s0 = resolveObjectContent({ ...o, dataBinding: effectiveBinding }, { doc, recordIndex: 0 });
                          const s1 = resolveObjectContent({ ...o, dataBinding: effectiveBinding }, { doc, recordIndex: 1 });
                          return (
                            <div key={o.id} className="ps-field">
                              <div className="ps-field-label-row">
                                <span>{o.name} (Start #)</span>
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    color: '#0369a1',
                                    background: '#e0f2fe',
                                    border: '1px solid #bae6fd',
                                    borderRadius: 999,
                                    padding: '1px 7px',
                                  }}
                                >
                                  Serialize
                                </span>
                              </div>
                              <NumberField
                                ariaLabel={`${o.name} Start #`}
                                min={0}
                                value={startVal}
                                onChange={(val) =>
                                  setSerialStartOverrides((prev) => ({
                                    ...prev,
                                    [o.id]: Math.max(0, Math.round(val || 0)),
                                  }))
                                }
                              />
                              <span style={{ fontSize: 11, color: '#64748b' }} className="tabular-nums">
                                ลำดับที่จะพิมพ์: {s0} → {s1} …
                              </span>
                            </div>
                          );
                        }
                        const isWide = (o.content?.length ?? 0) > 42;
                        return (
                          <label key={o.id} className={`ps-field ${isWide ? 'ps-prompt-full' : ''}`}>
                            <span>{o.name}</span>
                            <input
                              type="text"
                              value={promptOverrides[o.id] ?? o.content}
                              onChange={(e) =>
                                setPromptOverrides((prev) => ({ ...prev, [o.id]: e.target.value }))
                              }
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {rightTab === 'batch' && (
                <>
                  <div className="ps-section">
                    <div className="ps-section-head">
                      <h4>Serialization / Counter</h4>
                    </div>
                    <label className="ps-inline-check">
                      <input
                        type="checkbox"
                        checked={counterEnabled}
                        onChange={(e) => {
                          setCounterEnabled(e.target.checked);
                          setPageIndex(0);
                        }}
                      />
                      <span>Auto-increment barcode serial</span>
                    </label>
                    {counterEnabled && (
                      <div className="ps-grid-3">
                        <label className="ps-field">
                          <span>Prefix</span>
                          <input value={counterPrefix} onChange={(e) => setCounterPrefix(e.target.value)} />
                        </label>
                        <div className="ps-field">
                          <span>Start #</span>
                          <NumberField ariaLabel="Counter Start" min={0} value={counterStart} onChange={setCounterStart} />
                        </div>
                        <div className="ps-field">
                          <span>Labels</span>
                          <NumberField ariaLabel="Counter Labels" min={1} max={1000} value={counterCount} onChange={setCounterCount} />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="ps-section">
                    <div className="ps-section-head">
                      <h4>Batch CSV Data (Optional)</h4>
                      {!canBatchPrint && <span className="sa-badge amber">PRO</span>}
                    </div>
                    {canBatchPrint ? (
                      <label className="ps-field">
                        <textarea
                          rows={4}
                          placeholder="Barcode,Product&#10;SKU-2001,Green Tea 250g"
                          value={csvText}
                          onChange={(e) => {
                            setCsvText(e.target.value);
                            setPageIndex(0);
                          }}
                        />
                      </label>
                    ) : (
                      <div
                        style={{
                          border: '1px solid #e2e8f0',
                          background: '#f8fafc',
                          borderRadius: 12,
                          padding: 12,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 12.5, color: '#0f172a' }}>
                          <Lock size={14} color="#008CD2" />
                          <span>Batch CSV / Excel printing requires Pro or Team</span>
                        </div>
                        <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.4 }}>
                          Serialization &amp; Prompt printing are included on your current plan. Upgrade to unlock bulk spreadsheet printing.
                        </div>
                        {onRequestUpgrade && (
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            style={{ alignSelf: 'flex-start' }}
                            onClick={() => onRequestUpgrade('Batch CSV / Excel printing requires the Pro or Team package.')}
                          >
                            Upgrade Plan
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}

              {rightTab === 'calibration' && (
                <div className="ps-section">
                  {target === 'lan' && (
                    <label className="ps-field">
                      <span>Printer IP Address (TCP 9100)</span>
                      <input value={networkIp} onChange={(e) => setNetworkIp(e.target.value)} />
                    </label>
                  )}
                  <div className="ps-section-head">
                    <h4>Hardware Calibration &amp; Media</h4>
                  </div>
                  <div className="ps-grid-2">
                    <div className="ps-field">
                      <span>Print Speed (IPS)</span>
                      <SelectField
                        ariaLabel="Print Speed (IPS)"
                        value={String(speedIps)}
                        onChange={(val) => setSpeedIps(Number(val))}
                        options={[
                          { value: '2', label: '2 IPS (Precision)' },
                          { value: '4', label: '4 IPS (Standard)' },
                          { value: '6', label: '6 IPS (Fast)' },
                          { value: '8', label: '8 IPS (Industrial)' },
                        ]}
                      />
                    </div>
                    <div className="ps-field">
                      <span>Darkness / Heat</span>
                      <NumberField
                        ariaLabel="Darkness / Heat"
                        step={1}
                        min={1}
                        max={30}
                        value={darkness}
                        onChange={(val) => setDarkness(Math.max(1, Math.min(30, Math.round(val || 12))))}
                      />
                    </div>
                    <div className="ps-field">
                      <span>Thermal Method</span>
                      <SelectField
                        ariaLabel="Thermal Method"
                        value={mediaMethod}
                        onChange={(val) => setMediaMethod(val as 'direct_thermal' | 'thermal_transfer')}
                        options={[
                          { value: 'direct_thermal', label: 'Direct Thermal' },
                          { value: 'thermal_transfer', label: 'Thermal Transfer' },
                        ]}
                      />
                    </div>
                    <div className="ps-field">
                      <span>Media Handling</span>
                      <SelectField
                        ariaLabel="Media Handling"
                        value={cutMode}
                        onChange={(val) => setCutMode(val as 'tear_off' | 'cutter' | 'peel_off')}
                        options={[
                          { value: 'tear_off', label: 'Tear-Off' },
                          { value: 'cutter', label: 'Auto Cutter' },
                          { value: 'peel_off', label: 'Peel-Off' },
                        ]}
                      />
                    </div>
                    <div className="ps-field">
                      <span>Label Gap / Pitch Offset (mm)</span>
                      <NumberField
                        ariaLabel="Label Gap (mm)"
                        step={0.5}
                        min={0}
                        max={20}
                        value={gapMm}
                        onChange={setGapMm}
                      />
                    </div>
                    <div
                      style={{
                        gridColumn: '1 / -1',
                        padding: '8px 12px',
                        borderRadius: 10,
                        background: !paperValidation.valid ? '#fef2f2' : labelsAcross > 1 ? '#f0f9ff' : '#f8fafc',
                        border: !paperValidation.valid
                          ? '1px solid #fecaca'
                          : labelsAcross > 1
                            ? '1px solid #bae6fd'
                            : '1px solid #e2e8f0',
                        fontSize: 12,
                        color: !paperValidation.valid ? '#b91c1c' : labelsAcross > 1 ? '#0369a1' : '#475569',
                        lineHeight: 1.45,
                      }}
                      className="tabular-nums"
                    >
                      {!paperValidation.valid ? (
                        <div><strong>⚠ ขนาดไม่ถูกต้อง:</strong> {paperValidation.errors.join(' · ')}</div>
                      ) : (
                        <>
                          <div><strong>Paper Size:</strong> {effectivePaperWidthMm} × {printRowDoc.height} mm · <strong>Label Size:</strong> {resolvedDoc.width} × {resolvedDoc.height} mm</div>
                          <div>
                            <strong>จัดวาง:</strong> {labelRowsPerPage > 1 ? `${labelsAcross} × ${labelRowsPerPage} = ${labelsPerPage} ดวง/แผ่น` : `${labelsAcross} ดวง/แถว`} (ห่าง {acrossGapMm} mm) · <em>ตั้งค่า Paper/Label ได้ที่ Document property</em>
                          </div>
                        </>
                      )}
                    </div>
                    {!qualityReport.ok && (
                      <div
                        role="alert"
                        style={{
                          gridColumn: '1 / -1',
                          padding: '8px 12px',
                          borderRadius: 10,
                          background: qualityReport.errorCount > 0 ? '#fef2f2' : '#fffbeb',
                          border: qualityReport.errorCount > 0 ? '1px solid #fecaca' : '1px solid #fde68a',
                          fontSize: 11.5,
                          color: qualityReport.errorCount > 0 ? '#b91c1c' : '#92400e',
                          lineHeight: 1.45,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <strong>
                          {qualityReport.errorCount > 0 ? '✕' : '⚠'} ตรวจพบปัญหาความคมชัดที่ {qualityReport.dpi} DPI ({qualityReport.issues.length} จุด):
                        </strong>
                        {qualityReport.issues.slice(0, 4).map((iss, i) => (
                          <div key={`${iss.elementId}-${i}`}>
                            • <strong>{iss.elementName}</strong>: {iss.message} — {iss.suggestion}
                          </div>
                        ))}
                        {dpiFitPlan.commands.length > 0 && onApplyBarcodeFit && (
                          <button
                            type="button"
                            onClick={() => {
                              void onApplyBarcodeFit(dpiFitPlan.commands);
                            }}
                            style={{
                              alignSelf: 'flex-start',
                              height: 'auto',
                              minHeight: 28,
                              marginTop: 4,
                              padding: '6px 10px',
                              borderRadius: 8,
                              border: '1px solid #008cd2',
                              background: '#008cd2',
                              color: '#ffffff',
                              fontSize: 11.5,
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <RefreshCw size={12} />
                            คำนวณใหม่ให้เหมาะกับ {qualityReport.dpi} DPI ({dpiFitPlan.fixes.length} บาร์โค้ด)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="ps-footer">
          <div className="ps-status tabular-nums">
            {!paperValidation.valid && (
              <span style={{ color: '#dc2626', fontWeight: 600 }}>
                ⚠ {paperValidation.errors[0]}
              </span>
            )}
            {paperValidation.valid && statusMsg && <span style={{ color: '#008cd2' }}>{statusMsg}</span>}
            {paperValidation.valid && errorMsg && <span style={{ color: '#dc2626' }}>{errorMsg}</span>}
            {paperValidation.valid && !statusMsg && !errorMsg && (
              <span style={{ color: '#64748b' }}>
                <strong>{totalLabels} labels</strong> ({totalPages} {totalPages === 1 ? 'page' : 'pages'}
                {labelsPerPage > 1 ? ` · ${labelsAcross}×${labelRowsPerPage} per page` : ''}) · {speedIps} IPS · Heat {darkness} · {cutMode}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" onClick={onClose}>Cancel</button>
            <button type="button" className="primary" onClick={handlePrint} disabled={busy || !paperValidation.valid}>
              <Printer size={15} /> {busy ? 'Sending...' : `Print Now (${totalLabels} labels)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
