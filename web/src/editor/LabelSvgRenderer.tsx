import React, { useMemo } from 'react';
import type { LabelDocument } from '../types';
import { computeAutoHriFontMm } from './anchorUtils';
import {
  isRetailBarcodeSymbology,
  renderRetailBarcodeSvgParts,
  renderStandardBarcodeSvg,
} from './barcodeSvg';
import { buildThaiGdaInnerSvg, DEFAULT_THAI_GDA } from './symbols';

const BarcodeBarsSvg: React.FC<{ symbology: string; content: string }> = ({ symbology, content }) => {
  const svg = useMemo(() => renderStandardBarcodeSvg(symbology, content), [symbology, content]);
  if (!svg) return null;
  return <div style={{ width: '100%', height: '100%' }} dangerouslySetInnerHTML={{ __html: svg }} />;
};

interface LabelSvgRendererProps {
  doc: LabelDocument;
  widthPx: number;
  heightPx: number;
  svgId?: string;
}

/**
 * Shared exact-millimeter SVG renderer matching LabelCanvas geometry 1:1
 * for Print Preview, 1-bit raster output, and Overview thumbnails.
 */
export const LabelSvgRenderer: React.FC<LabelSvgRendererProps> = ({
  doc,
  widthPx,
  heightPx,
  svgId,
}) => {
  const docW = Math.max(1, doc.width);
  const docH = Math.max(1, doc.height);

  return (
    <svg
      id={svgId}
      width={widthPx}
      height={heightPx}
      viewBox={`0 0 ${docW} ${docH}`}
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      <rect width={docW} height={docH} fill="#ffffff" />
      {doc.objects.map((o) => {
        if (o.kind === 'text') {
          return (
            <g key={o.id} transform={`translate(${o.x} ${o.y})`}>
              {o.inverted && (
                <rect width={o.width} height={o.height} rx={0.6} fill="#111827" />
              )}
              {o.autoSize === false ? (
                <foreignObject width={o.width * 10} height={o.height * 10} transform="scale(0.1)">
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      padding: o.inverted ? '7px 10px' : '4px 3px',
                      fontSize: `${o.fontSize * 10}px`,
                      lineHeight: 1.38,
                      fontWeight: o.bold ? 700 : 400,
                      fontStyle: o.italic ? 'italic' : 'normal',
                      textDecoration: o.underline ? 'underline' : 'none',
                      fontFamily: o.fontName || 'Noto Sans, sans-serif',
                      color: o.inverted ? '#ffffff' : '#202124',
                      textAlign: o.textAlign ?? 'left',
                      whiteSpace: o.wordWrap ? 'pre-wrap' : 'pre',
                      overflowWrap: o.wordWrap ? 'break-word' : 'normal',
                      wordBreak: o.wordWrap ? 'break-word' : 'normal',
                      overflow: 'hidden',
                      boxSizing: 'border-box',
                    }}
                  >
                    {o.content}
                  </div>
                </foreignObject>
              ) : (
                <text
                  x={o.inverted ? 1.2 : 0}
                  y={
                    o.inverted
                      ? o.fontSize * 1.08 + Math.max(0, (o.height - o.fontSize * 1.45) / 2)
                      : o.fontSize * 1.08
                  }
                  fontSize={o.fontSize}
                  fontWeight={o.bold ? 700 : 400}
                  fontStyle={o.italic ? 'italic' : 'normal'}
                  textDecoration={o.underline ? 'underline' : 'none'}
                  fontFamily={o.fontName || 'Noto Sans, sans-serif'}
                  fill={o.inverted ? '#ffffff' : '#202124'}
                >
                  {o.content}
                </text>
              )}
            </g>
          );
        }

        if (o.kind === 'box') {
          return (
            <rect
              key={o.id}
              x={o.x}
              y={o.y}
              width={o.width}
              height={o.height}
              fill="none"
              stroke="#202124"
              strokeWidth={0.35}
            />
          );
        }

        if (o.kind === 'line') {
          return (
            <line
              key={o.id}
              x1={o.x}
              y1={o.y + o.height / 2}
              x2={o.x + o.width}
              y2={o.y + o.height / 2}
              stroke="#202124"
              strokeWidth={0.35}
            />
          );
        }

        if (o.kind === 'image') {
          return (
            <image
              key={o.id}
              href={o.content}
              x={o.x}
              y={o.y}
              width={o.width}
              height={o.height}
              preserveAspectRatio="xMidYMid meet"
            />
          );
        }

        if (o.kind === 'gda') {
          const gda = o.gda || DEFAULT_THAI_GDA;
          return (
            <g key={o.id} transform={`translate(${o.x} ${o.y})`}>
              <svg
                x={0}
                y={0}
                width={o.width}
                height={o.height}
                viewBox="0 0 176 88"
                preserveAspectRatio="xMidYMid meet"
                dangerouslySetInnerHTML={{ __html: buildThaiGdaInnerSvg(gda, o.fontName) }}
              />
            </g>
          );
        }

        if (o.kind === 'barcode') {
          const is2d =
            o.symbology === 'qrcode' || o.symbology === 'datamatrix' || o.symbology === 'pdf417';
          const showHri = !is2d && o.showHumanReadable !== false;
          const hriText = o.content || 'SAMPLE';
          const retailParts =
            showHri && isRetailBarcodeSymbology(o.symbology)
              ? renderRetailBarcodeSvgParts(o.symbology, hriText, o.width, o.height)
              : null;
          if (retailParts) {
            return (
              <g key={o.id} transform={`translate(${o.x} ${o.y})`}>
                <rect width={o.width} height={o.height} fill="#ffffff" />
                <svg
                  x={0}
                  y={0}
                  width={o.width}
                  height={o.height}
                  viewBox={retailParts.viewBox}
                  preserveAspectRatio="none"
                  overflow="visible"
                  dangerouslySetInnerHTML={{ __html: retailParts.innerHtml }}
                />
              </g>
            );
          }
          const hriFontMm = showHri
            ? o.hriFontSize && o.hriFontSize > 0
              ? o.hriFontSize
              : computeAutoHriFontMm(o.width, o.height, hriText)
            : 0;
          const barsH = showHri ? Math.max(1.5, o.height - hriFontMm * 1.18 - 0.15) : o.height;
          const align = o.textAlign ?? 'center';
          return (
            <g key={o.id} transform={`translate(${o.x} ${o.y})`}>
              <rect width={o.width} height={o.height} fill="#ffffff" />
              <foreignObject width={o.width} height={barsH}>
                <BarcodeBarsSvg symbology={o.symbology} content={hriText} />
              </foreignObject>
              {showHri && (
                <text
                  x={align === 'left' ? 0.3 : align === 'right' ? o.width - 0.3 : o.width / 2}
                  y={o.height - hriFontMm * 0.15}
                  fontSize={hriFontMm}
                  fontWeight={600}
                  letterSpacing="0.03em"
                  textAnchor={align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'}
                  fontFamily="'Roboto Mono', 'Noto Sans', monospace"
                  fill="#111827"
                >
                  {hriText}
                </text>
              )}
            </g>
          );
        }

        return null;
      })}
    </svg>
  );
};
