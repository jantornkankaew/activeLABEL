import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import bwipjs from 'bwip-js/browser';
import { getAnchorMeta, computeAutoHriFontMm, unitFactorMm } from './anchorUtils';
import {
  isRetailBarcodeSymbology,
  renderRetailBarcodeSvgParts,
  renderStandardBarcodeSvg,
} from './barcodeSvg';
import { buildThaiGdaInnerSvg, DEFAULT_THAI_GDA } from './symbols';
import { analyzePrintQuality, getLineBarcodeModules, type QualityIssue } from './printQualityAnalyzer';
import type { Command, LabelDocument, LabelObject, PendingPlacement } from '../types';

interface LabelCanvasProps {
  doc: LabelDocument;
  selectedId: string | null;
  scalePxPerMm: number;
  isPreview?: boolean;
  aiHighlights?: { addedIds: string[]; updatedIds: string[] };
  pendingPlacement?: PendingPlacement | null;
  onSelect: (id: string | null) => void;
  onOpenProperties: (id: string) => void;
  onOpenSize: () => void;
  onObjectContextMenu?: (id: string, clientX: number, clientY: number) => void;
  onCanvasContextMenu?: (clientX: number, clientY: number, mmX: number, mmY: number) => void;
  onCursorMove?: (pos: { x: number; y: number } | null) => void;
  onPlacePending?: (x: number, y: number) => void;
  onCommitCommands: (commands: Command[]) => void;
}

type HandlePos = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLES: { pos: HandlePos; hx: number; hy: number; cursor: string }[] = [
  { pos: 'nw', hx: 0, hy: 0, cursor: 'nwse-resize' },
  { pos: 'n', hx: 0.5, hy: 0, cursor: 'ns-resize' },
  { pos: 'ne', hx: 1, hy: 0, cursor: 'nesw-resize' },
  { pos: 'e', hx: 1, hy: 0.5, cursor: 'ew-resize' },
  { pos: 'se', hx: 1, hy: 1, cursor: 'nwse-resize' },
  { pos: 's', hx: 0.5, hy: 1, cursor: 'ns-resize' },
  { pos: 'sw', hx: 0, hy: 1, cursor: 'nesw-resize' },
  { pos: 'w', hx: 0, hy: 0.5, cursor: 'ew-resize' },
];

function getBarcodeModuleCount(obj: LabelObject): number {
  const sym = (obj.symbology || 'code128').toLowerCase();
  if (sym !== 'qrcode' && sym !== 'datamatrix') {
    const actual = getLineBarcodeModules(sym, obj.content || 'SAMPLE');
    if (actual) return actual;
  }
  try {
    const svg = bwipjs.toSVG({
      bcid: obj.symbology,
      text: obj.content || 'SAMPLE',
      scale: 1,
      includetext: false,
      ...(obj.symbology === 'code93' ? { includecheck: true } : {}),
    });
    const m = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) /);
    if (m) return Math.max(10, Number(m[1]));
  } catch {
    // fallback
  }
  return 90;
}

function snapBarcodeStep(obj: LabelObject, targetWidthMm: number, dpi: number) {
  const isRetail =
    obj.symbology === 'ean13' ||
    obj.symbology === 'ean8' ||
    obj.symbology === 'upca' ||
    obj.symbology === 'upce';
  const minScale = isRetail ? 80 : 10;
  const maxScale = isRetail ? 200 : 1000;
  const safeDpi = dpi || 203;
  const dotMm = 25.4 / safeDpi;
  const minDots = Math.max(1, Math.ceil(((minScale / 100) * 0.33) / dotMm - 1e-9));
  const maxDots = Math.max(minDots, Math.floor(((maxScale / 100) * 0.33) / dotMm + 1e-9));
  const modules = getBarcodeModuleCount(obj);
  const stepW = modules * dotMm;
  const dots = Math.max(minDots, Math.min(maxDots, Math.round(targetWidthMm / stepW)));
  const width = Number((dots * stepW).toFixed(2));
  const xDimMm = dots * dotMm;
  const scalePct = Math.max(minScale, Math.min(maxScale, Math.round((xDimMm / 0.33) * 100)));
  return { width, dots, xDimMm, scalePct };
}

function renderBarcodeSvg(obj: LabelObject): string | null {
  return renderStandardBarcodeSvg(obj.symbology, obj.content || 'SAMPLE');
}

export const LabelCanvas: React.FC<LabelCanvasProps> = ({
  doc,
  selectedId,
  scalePxPerMm,
  isPreview = false,
  aiHighlights,
  pendingPlacement = null,
  onSelect,
  onOpenProperties,
  onOpenSize,
  onObjectContextMenu,
  onCanvasContextMenu,
  onCursorMove,
  onPlacePending,
  onCommitCommands,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [measuredSizes, setMeasuredSizes] = useState<Record<string, { w: number; h: number }>>({});
  const [ghostPos, setGhostPos] = useState<{ x: number; y: number } | null>(null);
  const [guides, setGuides] = useState<{
    x: { pos: number; isCenter: boolean }[];
    y: { pos: number; isCenter: boolean }[];
  }>({ x: [], y: [] });
  const [interaction, setInteraction] = useState<{
    mode: 'move' | HandlePos;
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    curX: number;
    curY: number;
    curW: number;
    curH: number;
  } | null>(null);

  const widthPx = doc.width * scalePxPerMm;
  const heightPx = doc.height * scalePxPerMm;

  const barcodeSvgs = useMemo(() => {
    const map = new Map<string, string>();
    for (const obj of doc.objects) {
      if (obj.kind === 'barcode') {
        const svg = renderBarcodeSvg(obj);
        if (svg) map.set(obj.id, svg);
      }
    }
    return map;
  }, [doc.objects]);

  const qualityIssuesById = useMemo(() => {
    const map = new Map<string, QualityIssue[]>();
    if (isPreview) return map;
    const report = analyzePrintQuality(doc);
    for (const iss of report.issues) {
      const list = map.get(iss.elementId);
      if (list) list.push(iss);
      else map.set(iss.elementId, [iss]);
    }
    return map;
  }, [doc, isPreview]);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const els = svg.querySelectorAll<SVGTextElement>('text[data-autosize-id]');
    const next: Record<string, { w: number; h: number }> = {};
    els.forEach((el) => {
      const id = el.getAttribute('data-autosize-id');
      if (!id) return;
      try {
        const bbox = el.getBBox();
        const topPad = bbox.y < 0 ? Math.abs(bbox.y) : 0;
        next[id] = {
          w: Number(Math.max(1.5, bbox.width + 0.4).toFixed(2)),
          h: Number(Math.max(1.5, bbox.y + bbox.height + topPad).toFixed(2)),
        };
      } catch {
        // Ignore unrendered text measurement errors
      }
    });
    setMeasuredSizes((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every(
          (k) => prev[k] && prev[k].w === next[k].w && prev[k].h === next[k].h,
        )
      ) {
        return prev;
      }
      return next;
    });
  }, [doc.objects]);

  const getEffectiveSize = (obj: LabelObject) => {
    if (obj.kind === 'text' && obj.autoSize !== false) {
      const m = measuredSizes[obj.id];
      if (m) return { w: m.w, h: m.h };
    }
    return { w: obj.width, h: obj.height };
  };

  const snap = (v: number) => {
    const step = doc.settings.snapToGrid ? doc.settings.gridStep : 0;
    return step > 0 ? Math.round(v / step) * step : v;
  };

  const startMove = (e: React.PointerEvent, obj: LabelObject) => {
    e.stopPropagation();
    onSelect(obj.id);
    if (isPreview || obj.locked || obj.positionLocked) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const eff = getEffectiveSize(obj);
    setInteraction({
      mode: 'move',
      id: obj.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: obj.x,
      origY: obj.y,
      origW: eff.w,
      origH: eff.h,
      curX: obj.x,
      curY: obj.y,
      curW: eff.w,
      curH: eff.h,
    });
  };

  const startResize = (e: React.PointerEvent, obj: LabelObject, pos: HandlePos) => {
    e.stopPropagation();
    if (isPreview || obj.locked) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const eff = getEffectiveSize(obj);
    setInteraction({
      mode: pos,
      id: obj.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: obj.x,
      origY: obj.y,
      origW: eff.w,
      origH: eff.h,
      curX: obj.x,
      curY: obj.y,
      curW: eff.w,
      curH: eff.h,
    });
  };

  const computeSmartGuides = (
    rawX: number,
    rawY: number,
    w: number,
    h: number,
    activeId: string,
    disableSnap: boolean,
  ) => {
    const threshold = Math.max(0.35, 5 / scalePxPerMm);
    const xTargets: { pos: number; isCenter: boolean }[] = [
      { pos: 0, isCenter: false },
      { pos: doc.width / 2, isCenter: true },
      { pos: doc.width, isCenter: false },
    ];
    const yTargets: { pos: number; isCenter: boolean }[] = [
      { pos: 0, isCenter: false },
      { pos: doc.height / 2, isCenter: true },
      { pos: doc.height, isCenter: false },
    ];

    for (const other of doc.objects) {
      if (other.id === activeId) continue;
      const eff = getEffectiveSize(other);
      xTargets.push(
        { pos: other.x, isCenter: false },
        { pos: other.x + eff.w / 2, isCenter: true },
        { pos: other.x + eff.w, isCenter: false },
      );
      yTargets.push(
        { pos: other.y, isCenter: false },
        { pos: other.y + eff.h / 2, isCenter: true },
        { pos: other.y + eff.h, isCenter: false },
      );
    }

    let finalX = rawX;
    let finalY = rawY;

    if (!disableSnap) {
      let bestDx = threshold + 1;
      for (const t of xTargets) {
        for (const anchor of [rawX, rawX + w / 2, rawX + w]) {
          const diff = t.pos - anchor;
          if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDx)) {
            bestDx = diff;
          }
        }
      }
      if (Math.abs(bestDx) <= threshold) {
        finalX = rawX + bestDx;
      }

      let bestDy = threshold + 1;
      for (const t of yTargets) {
        for (const anchor of [rawY, rawY + h / 2, rawY + h]) {
          const diff = t.pos - anchor;
          if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDy)) {
            bestDy = diff;
          }
        }
      }
      if (Math.abs(bestDy) <= threshold) {
        finalY = rawY + bestDy;
      }
    }

    const eps = 0.03;
    const xAnchors = [finalX, finalX + w / 2, finalX + w];
    const yAnchors = [finalY, finalY + h / 2, finalY + h];

    const matchedX: { pos: number; isCenter: boolean }[] = [];
    const seenX = new Set<string>();
    for (const t of xTargets) {
      if (xAnchors.some((a) => Math.abs(a - t.pos) <= eps)) {
        const key = `${t.pos.toFixed(2)}:${t.isCenter}`;
        if (!seenX.has(key)) {
          seenX.add(key);
          matchedX.push(t);
        }
      }
    }

    const matchedY: { pos: number; isCenter: boolean }[] = [];
    const seenY = new Set<string>();
    for (const t of yTargets) {
      if (yAnchors.some((a) => Math.abs(a - t.pos) <= eps)) {
        const key = `${t.pos.toFixed(2)}:${t.isCenter}`;
        if (!seenY.has(key)) {
          seenY.add(key);
          matchedY.push(t);
        }
      }
    }

    return { finalX, finalY, matchedX, matchedY };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!interaction) return;
    const dx = (e.clientX - interaction.startClientX) / scalePxPerMm;
    const dy = (e.clientY - interaction.startClientY) / scalePxPerMm;

    if (interaction.mode === 'move') {
      const rawX = snap(interaction.origX + dx);
      const rawY = snap(interaction.origY + dy);
      const { finalX, finalY, matchedX, matchedY } = computeSmartGuides(
        rawX,
        rawY,
        interaction.origW,
        interaction.origH,
        interaction.id,
        e.altKey,
      );
      setGuides({ x: matchedX, y: matchedY });
      setInteraction({
        ...interaction,
        curX: Number(finalX.toFixed(2)),
        curY: Number(finalY.toFixed(2)),
      });
      return;
    }

    let nx = interaction.origX;
    let ny = interaction.origY;
    let nw = interaction.origW;
    let nh = interaction.origH;
    const pos = interaction.mode;

    if (pos.includes('e')) nw = Math.max(2, snap(interaction.origW + dx));
    if (pos.includes('s')) nh = Math.max(1, snap(interaction.origH + dy));
    if (pos.includes('w')) {
      const nextX = Math.max(0, snap(interaction.origX + dx));
      nw = Math.max(2, interaction.origW + (interaction.origX - nextX));
      nx = interaction.origX + interaction.origW - nw;
    }
    if (pos.includes('n')) {
      const nextY = Math.max(0, snap(interaction.origY + dy));
      nh = Math.max(1, interaction.origH + (interaction.origY - nextY));
      ny = interaction.origY + interaction.origH - nh;
    }

    const activeObj = doc.objects.find((o) => o.id === interaction.id);
    if (activeObj?.kind === 'barcode') {
      const is2d = activeObj.symbology === 'qrcode' || activeObj.symbology === 'datamatrix';
      if (is2d) {
        const rawSide = pos === 'n' || pos === 's' ? nh : nw;
        const stepped = snapBarcodeStep(activeObj, rawSide, doc.settings.dpi);
        nw = stepped.width;
        nh = stepped.width;
        if (pos.includes('w')) nx = interaction.origX + interaction.origW - nw;
        if (pos.includes('n')) ny = interaction.origY + interaction.origH - nh;
      } else if (pos.includes('e') || pos.includes('w')) {
        const stepped = snapBarcodeStep(activeObj, nw, doc.settings.dpi);
        nw = stepped.width;
        if (pos.includes('w')) nx = interaction.origX + interaction.origW - nw;
      }
    } else if (activeObj && e.shiftKey) {
      const ratio = interaction.origW / Math.max(0.1, interaction.origH);
      if (pos === 'n' || pos === 's') {
        nw = nh * ratio;
      } else {
        nh = nw / ratio;
      }
      if (pos.includes('w')) nx = interaction.origX + interaction.origW - nw;
      if (pos.includes('n')) ny = interaction.origY + interaction.origH - nh;
    }

    if (activeObj?.positionLocked) {
      const anchor = getAnchorMeta(activeObj.positionAnchor);
      const anchorX = interaction.origX + interaction.origW * anchor.ax;
      const anchorY = interaction.origY + interaction.origH * anchor.ay;
      nx = anchorX - nw * anchor.ax;
      ny = anchorY - nh * anchor.ay;
    }

    setInteraction({
      ...interaction,
      curX: Number(nx.toFixed(2)),
      curY: Number(ny.toFixed(2)),
      curW: Number(nw.toFixed(2)),
      curH: Number(nh.toFixed(2)),
    });
  };

  const handlePointerUp = () => {
    if (!interaction) return;
    const changed =
      Math.abs(interaction.curX - interaction.origX) > 0.01 ||
      Math.abs(interaction.curY - interaction.origY) > 0.01 ||
      Math.abs(interaction.curW - interaction.origW) > 0.01 ||
      Math.abs(interaction.curH - interaction.origH) > 0.01;

    if (changed) {
      const activeObj = doc.objects.find((o) => o.id === interaction.id);
      const barcodeScaleUpdate =
        activeObj?.kind === 'barcode' && interaction.mode !== 'move'
          ? {
              barcodeScale: snapBarcodeStep(activeObj, interaction.curW, doc.settings.dpi)
                .scalePct,
            }
          : {};
      const textResizeUpdate =
        activeObj?.kind === 'text' && interaction.mode !== 'move' && activeObj.autoSize !== false
          ? { autoSize: false }
          : {};
      onCommitCommands([
        {
          op: 'update',
          id: interaction.id,
          changes: {
            x: interaction.curX,
            y: interaction.curY,
            width: interaction.curW,
            height: interaction.curH,
            ...barcodeScaleUpdate,
            ...textResizeUpdate,
          },
        },
      ]);
    }
    setGuides({ x: [], y: [] });
    setInteraction(null);
  };

  const buildRulerTicks = (lengthMm: number) => {
    const unit = doc.settings.unit;
    const factor = unitFactorMm(unit, doc.settings.dpi);
    const totalUnits = lengthMm / factor;
    let stepUnit = 5;
    let majorEvery = 2;
    if (unit === 'cm') {
      stepUnit = 0.5;
      majorEvery = 2;
    } else if (unit === 'inch') {
      stepUnit = 0.25;
      majorEvery = 2;
    } else if (unit === 'dot') {
      stepUnit = totalUnits > 800 ? 100 : 50;
      majorEvery = 2;
    } else {
      stepUnit = lengthMm > 120 ? 10 : 5;
      majorEvery = lengthMm > 120 ? 1 : 2;
    }
    const arr: { mm: number; label: string; major: boolean }[] = [];
    const count = Math.floor(totalUnits / stepUnit + 1e-6);
    for (let i = 0; i <= count; i++) {
      const uVal = Number((i * stepUnit).toFixed(3));
      const mm = uVal * factor;
      const major = i % majorEvery === 0;
      arr.push({
        mm,
        label: unit === 'dot' ? String(Math.round(uVal)) : String(uVal),
        major,
      });
    }
    return arr;
  };

  const hTicks = useMemo(
    () => buildRulerTicks(doc.width),
    [doc.width, doc.settings.unit, doc.settings.dpi],
  );

  const vTicks = useMemo(
    () => buildRulerTicks(doc.height),
    [doc.height, doc.settings.unit, doc.settings.dpi],
  );

  const handleHalfMm = 3.5 / scalePxPerMm;

  return (
    <div
      className="workspace"
      onPointerDown={() => onSelect(null)}
      onContextMenu={(e) => {
        if (isPreview) return;
        e.preventDefault();
        const svgEl = svgRef.current;
        if (svgEl) {
          const rect = svgEl.getBoundingClientRect();
          const mx = Number(((e.clientX - rect.left) / scalePxPerMm).toFixed(2));
          const my = Number(((e.clientY - rect.top) / scalePxPerMm).toFixed(2));
          onSelect(null);
          onCanvasContextMenu?.(e.clientX, e.clientY, mx, my);
        } else {
          onSelect(null);
          onCanvasContextMenu?.(e.clientX, e.clientY, 4, 4);
        }
      }}
    >
      {isPreview && (
        <div className="preview-pill">
          กำลังแสดง AI Proposal Preview — กด Apply เพื่อบันทึกหรือ Reject เพื่อยกเลิก
        </div>
      )}

      <div className="ruler-frame">
        <div className="ruler-corner">{doc.settings.unit}</div>

        <div className="ruler-horizontal" style={{ width: widthPx }}>
          {hTicks.map((t) => (
            <div
              key={t.mm}
              className={`ruler-tick-h ${t.major ? 'major' : ''}`}
              style={{ left: t.mm * scalePxPerMm }}
            >
              {t.major && <span>{t.label}</span>}
            </div>
          ))}
        </div>

        <div className="ruler-vertical" style={{ height: heightPx }}>
          {vTicks.map((t) => (
            <div
              key={t.mm}
              className={`ruler-tick-v ${t.major ? 'major' : ''}`}
              style={{ top: t.mm * scalePxPerMm }}
            >
              {t.major && <span>{t.label}</span>}
            </div>
          ))}
        </div>

        <div
          className="editor-paper"
          style={{ width: widthPx, height: heightPx }}
          onDoubleClick={(e) => {
            if (e.target === e.currentTarget || (e.target as Element).tagName === 'svg' || (e.target as Element).getAttribute('data-paper') === '1') {
              onOpenSize();
            }
          }}
        >
          <svg
            ref={svgRef}
            id="activelabel-canvas-svg"
            width={widthPx}
            height={heightPx}
            viewBox={`0 0 ${doc.width} ${doc.height}`}
            style={{ cursor: pendingPlacement ? 'crosshair' : 'default', overflow: 'visible' }}
            onPointerDown={(e) => {
              if (pendingPlacement && onPlacePending) {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                const rawX = (e.clientX - rect.left) / scalePxPerMm - pendingPlacement.width / 2;
                const rawY = (e.clientY - rect.top) / scalePxPerMm - pendingPlacement.height / 2;
                const gx = Math.max(0, Math.min(doc.width - pendingPlacement.width, snap(rawX)));
                const gy = Math.max(0, Math.min(doc.height - pendingPlacement.height, snap(rawY)));
                onPlacePending(Number(gx.toFixed(2)), Number(gy.toFixed(2)));
                setGhostPos(null);
              }
            }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const cx = (e.clientX - rect.left) / scalePxPerMm;
              const cy = (e.clientY - rect.top) / scalePxPerMm;
              if (cx >= 0 && cy >= 0 && cx <= doc.width && cy <= doc.height) {
                onCursorMove?.({ x: cx, y: cy });
                if (pendingPlacement) {
                  const gx = Math.max(0, Math.min(doc.width - pendingPlacement.width, snap(cx - pendingPlacement.width / 2)));
                  const gy = Math.max(0, Math.min(doc.height - pendingPlacement.height, snap(cy - pendingPlacement.height / 2)));
                  setGhostPos({ x: gx, y: gy });
                }
              } else {
                onCursorMove?.(null);
                setGhostPos(null);
              }
              handlePointerMove(e);
            }}
            onPointerLeave={() => {
              onCursorMove?.(null);
              setGhostPos(null);
            }}
            onPointerUp={handlePointerUp}
          >
            <defs>
              <pattern
                id="atelier-grid"
                width={doc.settings.gridStep}
                height={doc.settings.gridStep}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M ${doc.settings.gridStep} 0 L 0 0 0 ${doc.settings.gridStep}`}
                  fill="none"
                  stroke="#e9e8e4"
                  strokeWidth={0.08}
                />
              </pattern>
              <clipPath id="inside-label-clip">
                <rect x={0} y={0} width={doc.width} height={doc.height} />
              </clipPath>
              <mask id="outside-label-mask" data-editor-only="1">
                <rect x={-5000} y={-5000} width={10000} height={10000} fill="#ffffff" />
                <rect x={0} y={0} width={doc.width} height={doc.height} fill="#000000" />
              </mask>
            </defs>

            <rect data-paper="1" width={doc.width} height={doc.height} fill="#ffffff" />
            {doc.settings.gridVisible && (
              <rect data-paper="1" width={doc.width} height={doc.height} fill="url(#atelier-grid)" />
            )}
            {((doc.settings.marginLeftMm ?? 0) > 0 ||
              (doc.settings.marginRightMm ?? 0) > 0 ||
              (doc.settings.marginTopMm ?? 0) > 0 ||
              (doc.settings.marginBottomMm ?? 0) > 0) && (
              <rect
                data-editor-only="1"
                x={doc.settings.marginLeftMm ?? 0}
                y={doc.settings.marginTopMm ?? 0}
                width={Math.max(1, doc.width - (doc.settings.marginLeftMm ?? 0) - (doc.settings.marginRightMm ?? 0))}
                height={Math.max(1, doc.height - (doc.settings.marginTopMm ?? 0) - (doc.settings.marginBottomMm ?? 0))}
                fill="none"
                stroke="rgba(0, 140, 210, 0.45)"
                strokeWidth={0.25}
                strokeDasharray="1.2 0.8"
                pointerEvents="none"
              />
            )}

            <g clipPath="url(#inside-label-clip)">
            {doc.objects.map((obj) => {
              const active = interaction?.id === obj.id;
              const eff = getEffectiveSize(obj);
              const x = active ? interaction.curX : obj.x;
              const y = active ? interaction.curY : obj.y;
              const w = active ? interaction.curW : eff.w;
              const h = active ? interaction.curH : eff.h;
              const isSelected = selectedId === obj.id;

              return (
                <g
                  key={obj.id}
                  transform={`translate(${x} ${y})`}
                  onPointerDown={(e) => startMove(e, obj)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onOpenProperties(obj.id);
                  }}
                  onContextMenu={(e) => {
                    if (isPreview) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onSelect(obj.id);
                    onObjectContextMenu?.(obj.id, e.clientX, e.clientY);
                  }}
                  style={{
                    cursor: pendingPlacement
                      ? 'crosshair'
                      : obj.locked
                        ? 'not-allowed'
                        : obj.positionLocked
                          ? 'default'
                          : 'move',
                    pointerEvents: pendingPlacement ? 'none' : 'auto',
                  }}
                >
                  {obj.kind === 'text' && (
                    <>
                      <rect
                        width={w}
                        height={h}
                        rx={obj.inverted ? 0.6 : 0}
                        fill={obj.inverted ? '#111827' : 'transparent'}
                      />
                      {obj.autoSize === false ? (
                        <foreignObject width={w * 10} height={h * 10} transform="scale(0.1)">
                          <div
                            style={{
                              width: '100%',
                              height: '100%',
                              padding: obj.inverted ? '7px 10px' : '4px 3px',
                              fontSize: `${obj.fontSize * 10}px`,
                              lineHeight: 1.38,
                              fontWeight: obj.bold ? 700 : 400,
                              fontStyle: obj.italic ? 'italic' : 'normal',
                              textDecoration: obj.underline ? 'underline' : 'none',
                              fontFamily: obj.fontName || 'Noto Sans, sans-serif',
                              color: obj.inverted ? '#ffffff' : '#202124',
                              textAlign: obj.textAlign ?? 'left',
                              whiteSpace: obj.wordWrap ? 'pre-wrap' : 'pre',
                              overflowWrap: obj.wordWrap ? 'break-word' : 'normal',
                              wordBreak: obj.wordWrap ? 'break-word' : 'normal',
                              overflow: 'hidden',
                              boxSizing: 'border-box',
                            }}
                          >
                            {obj.content}
                          </div>
                        </foreignObject>
                      ) : (
                        <text
                          data-autosize-id={obj.id}
                          x={obj.inverted ? 1.2 : 0}
                          y={
                            obj.inverted
                              ? obj.fontSize * 1.08 + Math.max(0, (h - obj.fontSize * 1.45) / 2)
                              : obj.fontSize * 1.08
                          }
                          fontSize={obj.fontSize}
                          fontWeight={obj.bold ? 700 : 400}
                          fontStyle={obj.italic ? 'italic' : 'normal'}
                          textDecoration={obj.underline ? 'underline' : 'none'}
                          fontFamily={obj.fontName || 'Noto Sans, sans-serif'}
                          fill={obj.inverted ? '#ffffff' : '#202124'}
                        >
                          {obj.content}
                        </text>
                      )}
                    </>
                  )}

                  {obj.kind === 'box' && (
                    <rect
                      width={w}
                      height={h}
                      fill="none"
                      stroke="#202124"
                      strokeWidth={0.35}
                    />
                  )}

                  {obj.kind === 'line' && (
                    <line
                      x1={0}
                      y1={h / 2}
                      x2={w}
                      y2={h / 2}
                      stroke="#202124"
                      strokeWidth={0.35}
                    />
                  )}

                  {obj.kind === 'image' && (
                    <image
                      href={obj.content}
                      x={0}
                      y={0}
                      width={w}
                      height={h}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  )}

                  {obj.kind === 'gda' && (
                    <svg
                      x={0}
                      y={0}
                      width={w}
                      height={h}
                      viewBox="0 0 176 88"
                      preserveAspectRatio="xMidYMid meet"
                      dangerouslySetInnerHTML={{
                        __html: buildThaiGdaInnerSvg(obj.gda || DEFAULT_THAI_GDA, obj.fontName),
                      }}
                    />
                  )}

                  {obj.locked && !isPreview && (() => {
                    const s = 14 / scalePxPerMm;
                    const bx = Math.max(0, w - s * 0.75);
                    const by = -s * 0.45;
                    return (
                      <g
                        data-editor-only="1"
                        transform={`translate(${bx} ${by}) scale(${s / 16})`}
                        style={{ pointerEvents: 'none' }}
                      >
                        <rect
                          x={0}
                          y={0}
                          width={16}
                          height={16}
                          rx={4}
                          fill="#202124"
                          stroke="#ffffff"
                          strokeWidth={1.2}
                        />
                        <path
                          d="M5 7V5.5a3 3 0 0 1 6 0V7M4.5 7h7a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth={1.4}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </g>
                    );
                  })()}

                  {obj.kind === 'barcode' && (() => {
                    const is2d =
                      obj.symbology === 'qrcode' ||
                      obj.symbology === 'datamatrix' ||
                      obj.symbology === 'pdf417';
                    const showHri = !is2d && obj.showHumanReadable !== false;
                    const hriText = obj.content || 'SAMPLE';
                    const retailParts =
                      showHri && isRetailBarcodeSymbology(obj.symbology)
                        ? renderRetailBarcodeSvgParts(obj.symbology, hriText, w, h)
                        : null;
                    if (retailParts) {
                      return (
                        <>
                          <rect width={w} height={h} fill="#ffffff" />
                          <svg
                            x={0}
                            y={0}
                            width={w}
                            height={h}
                            viewBox={retailParts.viewBox}
                            preserveAspectRatio="none"
                            overflow="visible"
                            dangerouslySetInnerHTML={{ __html: retailParts.innerHtml }}
                          />
                        </>
                      );
                    }
                    const hriFontMm = showHri
                      ? obj.hriFontSize && obj.hriFontSize > 0
                        ? obj.hriFontSize
                        : computeAutoHriFontMm(w, h, hriText)
                      : 0;
                    const barsH = showHri ? Math.max(1.5, h - hriFontMm * 1.18 - 0.15) : h;
                    const align = obj.textAlign ?? 'center';
                    return (
                      <>
                        <rect width={w} height={h} fill="#ffffff" />
                        <foreignObject width={w} height={barsH}>
                          <div
                            style={{
                              width: '100%',
                              height: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              background: '#fff',
                            }}
                            dangerouslySetInnerHTML={{
                              __html:
                                barcodeSvgs.get(obj.id) ||
                                `<span style="font-size:8px">${obj.content}</span>`,
                            }}
                          />
                        </foreignObject>
                        {showHri && (
                          <text
                            data-barcode-hri="1"
                            x={align === 'left' ? 0.3 : align === 'right' ? w - 0.3 : w / 2}
                            y={h - hriFontMm * 0.15}
                            fontSize={hriFontMm}
                            fontWeight={600}
                            letterSpacing="0.03em"
                            textAnchor={
                              align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'
                            }
                            fontFamily="'Roboto Mono', 'Noto Sans', monospace"
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                            fill="#111827"
                          >
                            {hriText}
                          </text>
                        )}
                      </>
                    );
                  })()}

                  {(() => {
                    const aiKind = aiHighlights?.addedIds.includes(obj.id)
                      ? 'added'
                      : aiHighlights?.updatedIds.includes(obj.id)
                        ? 'updated'
                        : null;
                    if (!aiKind) return null;
                    const pad = 1.8 / scalePxPerMm;
                    const strokeColor = aiKind === 'added' ? '#6EB43F' : '#008CD2';
                    const fillColor =
                      aiKind === 'added' ? 'rgba(110, 180, 63, 0.14)' : 'rgba(0, 140, 210, 0.12)';
                    const badgeText = aiKind === 'added' ? '+ ใหม่ (AI)' : '~ แก้ไข (AI)';
                    const badgeFs = 9.5 / scalePxPerMm;
                    const badgeW = 62 / scalePxPerMm;
                    const badgeH = 14 / scalePxPerMm;
                    return (
                      <g data-editor-only="1" style={{ pointerEvents: 'none' }}>
                        <rect
                          x={-pad}
                          y={-pad}
                          width={w + pad * 2}
                          height={h + pad * 2}
                          rx={3 / scalePxPerMm}
                          fill={fillColor}
                          stroke={strokeColor}
                          strokeWidth={1.8 / scalePxPerMm}
                          strokeDasharray={`${4 / scalePxPerMm} ${2 / scalePxPerMm}`}
                        />
                        <rect
                          x={-pad}
                          y={-pad - badgeH - 1.5 / scalePxPerMm}
                          width={badgeW}
                          height={badgeH}
                          rx={3 / scalePxPerMm}
                          fill={strokeColor}
                        />
                        <text
                          x={-pad + 4 / scalePxPerMm}
                          y={-pad - 4 / scalePxPerMm}
                          fontSize={badgeFs}
                          fontWeight={700}
                          fontFamily="Inter, sans-serif"
                          fill="#ffffff"
                        >
                          {badgeText}
                        </text>
                      </g>
                    );
                  })()}

                  {isSelected && (
                    <>
                      <rect
                        x={0}
                        y={0}
                        width={w}
                        height={h}
                        fill="none"
                        stroke={isPreview ? '#6d28d9' : '#2563eb'}
                        strokeWidth={1.2 / scalePxPerMm}
                        strokeDasharray={obj.locked ? `${2 / scalePxPerMm}` : undefined}
                      />
                      {!obj.locked &&
                        !isPreview &&
                        HANDLES.map((hd) => (
                          <rect
                            key={hd.pos}
                            x={w * hd.hx - handleHalfMm}
                            y={h * hd.hy - handleHalfMm}
                            width={handleHalfMm * 2}
                            height={handleHalfMm * 2}
                            fill="#ffffff"
                            stroke="#2563eb"
                            strokeWidth={1 / scalePxPerMm}
                            style={{ cursor: hd.cursor }}
                            onPointerDown={(e) => startResize(e, obj, hd.pos)}
                          />
                        ))}
                      {active &&
                        interaction?.mode !== 'move' &&
                        obj.kind === 'barcode' &&
                        (() => {
                          const step = snapBarcodeStep(obj, w, doc.settings.dpi);
                          const fs = 10 / scalePxPerMm;
                          return (
                            <g data-editor-only="1" style={{ pointerEvents: 'none' }}>
                              <rect
                                x={0}
                                y={-18 / scalePxPerMm}
                                width={Math.max(w, 120 / scalePxPerMm)}
                                height={15 / scalePxPerMm}
                                rx={3 / scalePxPerMm}
                                fill="#0f172a"
                                opacity={0.9}
                              />
                              <text
                                x={4 / scalePxPerMm}
                                y={-7 / scalePxPerMm}
                                fontSize={fs}
                                fill="#ffffff"
                                fontFamily="Inter, sans-serif"
                                fontWeight={600}
                              >
                                {`${step.dots} dots · X ${step.xDimMm.toFixed(2)}mm (${step.scalePct}%) · ${w.toFixed(1)}×${h.toFixed(1)}`}
                              </text>
                            </g>
                          );
                        })()}
                    </>
                  )}

                  {obj.positionLocked && !obj.locked && !isPreview && (() => {
                    const anchor = getAnchorMeta(obj.positionAnchor);
                    const px = w * anchor.ax;
                    const py = h * anchor.ay;
                    const r = 3.2 / scalePxPerMm;
                    return (
                      <g data-editor-only="1" style={{ pointerEvents: 'none' }}>
                        <circle
                          cx={px}
                          cy={py}
                          r={r * 1.45}
                          fill="#ffffff"
                          stroke="#d97706"
                          strokeWidth={1.2 / scalePxPerMm}
                        />
                        <circle cx={px} cy={py} r={r * 0.7} fill="#d97706" />
                      </g>
                    );
                  })()}
                </g>
              );
            })}
            </g>

            {/* Red highlight strictly for the portion of any object overflowing outside the label frame */}
            <g data-editor-only="1" mask="url(#outside-label-mask)" style={{ pointerEvents: 'none' }}>
              {doc.objects.map((obj) => {
                const active = interaction?.id === obj.id;
                const eff = getEffectiveSize(obj);
                const x = active ? interaction.curX : obj.x;
                const y = active ? interaction.curY : obj.y;
                const w = active ? interaction.curW : eff.w;
                const h = active ? interaction.curH : eff.h;
                const overflows = x < 0 || y < 0 || x + w > doc.width || y + h > doc.height;
                if (!overflows) return null;
                return (
                  <g key={`overflow-${obj.id}`} transform={`translate(${x} ${y})`}>
                    <rect
                      x={0}
                      y={0}
                      width={w}
                      height={h}
                      fill="rgba(220, 38, 38, 0.15)"
                      stroke="#dc2626"
                      strokeWidth={1.4 / scalePxPerMm}
                      strokeDasharray={`${3 / scalePxPerMm} ${2 / scalePxPerMm}`}
                    />
                    {obj.kind === 'text' && (
                      <text
                        x={0}
                        y={obj.fontSize * 0.85}
                        fontSize={obj.fontSize}
                        fontWeight={obj.bold ? 700 : 400}
                        fontStyle={obj.italic ? 'italic' : 'normal'}
                        fontFamily={obj.fontName ? `'${obj.fontName}', 'Noto Sans', sans-serif` : 'Noto Sans, sans-serif'}
                        fill="#dc2626"
                      >
                        {obj.content}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>

            {!isPreview && qualityIssuesById.size > 0 && (
              <g data-editor-only="1" style={{ pointerEvents: 'none' }}>
                {doc.objects.map((obj) => {
                  const list = qualityIssuesById.get(obj.id);
                  if (!list || list.length === 0) return null;
                  const active = interaction?.id === obj.id;
                  const eff = getEffectiveSize(obj);
                  const x = active ? interaction.curX : obj.x;
                  const y = active ? interaction.curY : obj.y;
                  const w = active ? interaction.curW : eff.w;
                  const h = active ? interaction.curH : eff.h;
                  const hasError = list.some((i) => i.severity === 'error');
                  const color = hasError ? '#dc2626' : '#d97706';
                  const tooltip = list.map((i) => `${i.code}: ${i.message}`).join('\n');
                  return (
                    <g key={`qa-${obj.id}`}>
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        fill={hasError ? 'rgba(220, 38, 38, 0.08)' : 'rgba(217, 119, 6, 0.08)'}
                        stroke={color}
                        strokeOpacity={0.9}
                        strokeWidth={1.6 / scalePxPerMm}
                        strokeDasharray={`${4 / scalePxPerMm} ${2.5 / scalePxPerMm}`}
                      />
                      <g
                        transform={`translate(${x + w - (selectedId === obj.id ? 10 / scalePxPerMm : 0)} ${y - (selectedId === obj.id ? 10 / scalePxPerMm : 0)})`}
                        style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(obj.id);
                          onOpenProperties(obj.id);
                        }}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={7.5 / scalePxPerMm}
                          fill={color}
                          stroke="#ffffff"
                          strokeWidth={1.5 / scalePxPerMm}
                        />
                        <text
                          x={0}
                          y={3.3 / scalePxPerMm}
                          textAnchor="middle"
                          fontSize={10 / scalePxPerMm}
                          fontWeight={800}
                          fontFamily="system-ui, -apple-system, sans-serif"
                          fill="#ffffff"
                        >
                          !
                        </text>
                        <title>{tooltip}</title>
                      </g>
                    </g>
                  );
                })}
              </g>
            )}

            {interaction?.mode === 'move' && (guides.x.length > 0 || guides.y.length > 0) && (
              <g className="smart-guides" style={{ pointerEvents: 'none' }}>
                {guides.x.map((g, idx) => (
                  <line
                    key={`gx-${idx}-${g.pos}`}
                    x1={g.pos}
                    y1={0}
                    x2={g.pos}
                    y2={doc.height}
                    stroke={g.isCenter ? '#ec4899' : '#0ea5e9'}
                    strokeWidth={1 / scalePxPerMm}
                    strokeDasharray={g.isCenter ? undefined : `${3 / scalePxPerMm} ${2 / scalePxPerMm}`}
                  />
                ))}
                {guides.y.map((g, idx) => (
                  <line
                    key={`gy-${idx}-${g.pos}`}
                    x1={0}
                    y1={g.pos}
                    x2={doc.width}
                    y2={g.pos}
                    stroke={g.isCenter ? '#ec4899' : '#0ea5e9'}
                    strokeWidth={1 / scalePxPerMm}
                    strokeDasharray={g.isCenter ? undefined : `${3 / scalePxPerMm} ${2 / scalePxPerMm}`}
                  />
                ))}
              </g>
            )}

            {pendingPlacement && ghostPos && (
              <g
                transform={`translate(${ghostPos.x} ${ghostPos.y})`}
                style={{ pointerEvents: 'none', opacity: 0.7 }}
              >
                {pendingPlacement.kind === 'gda' && (
                  <svg
                    x={0}
                    y={0}
                    width={pendingPlacement.width}
                    height={pendingPlacement.height}
                    viewBox="0 0 176 88"
                    preserveAspectRatio="xMidYMid meet"
                    dangerouslySetInnerHTML={{
                      __html: buildThaiGdaInnerSvg(pendingPlacement.overrides.gda || DEFAULT_THAI_GDA),
                    }}
                  />
                )}
                {pendingPlacement.kind === 'image' && typeof pendingPlacement.overrides.content === 'string' && (
                  <image
                    href={pendingPlacement.overrides.content}
                    x={0}
                    y={0}
                    width={pendingPlacement.width}
                    height={pendingPlacement.height}
                    preserveAspectRatio="xMidYMid meet"
                  />
                )}
                {pendingPlacement.kind === 'text' && (
                  <text
                    x={0}
                    y={(pendingPlacement.overrides.fontSize ?? 3) * 0.85}
                    fontSize={pendingPlacement.overrides.fontSize ?? 3}
                    fill="#008cd2"
                  >
                    {pendingPlacement.overrides.content ?? 'New text'}
                  </text>
                )}
                {pendingPlacement.kind === 'box' && (
                  <rect
                    width={pendingPlacement.width}
                    height={pendingPlacement.height}
                    fill="rgba(0, 134, 108, 0.08)"
                    stroke="#008cd2"
                    strokeWidth={0.35}
                  />
                )}
                {pendingPlacement.kind === 'line' && (
                  <line
                    x1={0}
                    y1={pendingPlacement.height / 2}
                    x2={pendingPlacement.width}
                    y2={pendingPlacement.height / 2}
                    stroke="#008cd2"
                    strokeWidth={0.4}
                  />
                )}
                {pendingPlacement.kind === 'barcode' && (
                  <rect
                    width={pendingPlacement.width}
                    height={pendingPlacement.height}
                    fill="rgba(0, 134, 108, 0.1)"
                    stroke="#008cd2"
                    strokeWidth={0.3}
                  />
                )}
                <rect
                  width={pendingPlacement.width}
                  height={pendingPlacement.height}
                  fill="none"
                  stroke="#008cd2"
                  strokeWidth={1.2 / scalePxPerMm}
                  strokeDasharray={`${3 / scalePxPerMm}`}
                />
              </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
};
