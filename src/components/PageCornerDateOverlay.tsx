import React, { useEffect } from 'react';
import type { PageDateStyle } from '../types/studio';
import { ensureCustomFontLoaded } from '../lib/fontLoader';

function hexToRgba(hex: string, opacity: number): string {
  const cleaned = hex.replace('#', '').trim();
  let r = 17;
  let g = 17;
  let b = 19;
  if (cleaned.length === 3) {
    r = parseInt(cleaned[0] + cleaned[0], 16) || 0;
    g = parseInt(cleaned[1] + cleaned[1], 16) || 0;
    b = parseInt(cleaned[2] + cleaned[2], 16) || 0;
  } else if (cleaned.length >= 6) {
    r = parseInt(cleaned.slice(0, 2), 16) || 0;
    g = parseInt(cleaned.slice(2, 4), 16) || 0;
    b = parseInt(cleaned.slice(4, 6), 16) || 0;
  }
  const a = Math.max(0, Math.min(1, opacity));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

interface PageCornerDateOverlayProps {
  side: 'left' | 'right';
  text: string;
  styleConfig: PageDateStyle;
  pageWidthMm: number;
  pageHeightMm: number;
  previewScale?: number;
  minFontPx?: number;
}

export const PageCornerDateOverlay: React.FC<PageCornerDateOverlayProps> = ({
  side,
  text,
  styleConfig,
  pageWidthMm,
  pageHeightMm,
  previewScale = 0.55,
  minFontPx = 2.5,
}) => {
  useEffect(() => {
    if (styleConfig.customFontFileId && styleConfig.customFontFamily) {
      void ensureCustomFontLoaded(
        styleConfig.customFontFileId,
        styleConfig.customFontFamily
      );
    }
  }, [styleConfig.customFontFileId, styleConfig.customFontFamily]);

  const vPct = Math.max(
    0,
    Math.min(40, (styleConfig.offsetVerticalMm / Math.max(1, pageHeightMm)) * 100)
  );
  const sidePct = Math.max(
    0,
    Math.min(40, (styleConfig.offsetSideMm / Math.max(1, pageWidthMm)) * 100)
  );

  const fontSizePx = Math.max(
    minFontPx,
    Number((styleConfig.fontSizePt * (96 / 72) * previewScale).toFixed(2))
  );

  const hasCustomFont = Boolean(styleConfig.customFontFamily?.trim());
  const fontClass = hasCustomFont
    ? ''
    : styleConfig.fontFamily === 'serif'
    ? 'font-serif'
    : styleConfig.fontFamily === 'serif-italic'
    ? 'font-serif italic'
    : styleConfig.fontFamily === 'mono'
    ? 'font-mono'
    : 'font-sans';

  const customFontCss = hasCustomFont
    ? `"${styleConfig.customFontFamily!.replace(/"/g, '')}", ${
        styleConfig.fontFamily === 'mono'
          ? 'monospace'
          : styleConfig.fontFamily === 'sans'
          ? 'sans-serif'
          : 'serif'
      }`
    : undefined;

  const hasBackdrop = styleConfig.backdropMode !== 'none';
  const padY = Math.max(1, Number((fontSizePx * 0.28).toFixed(1)));
  const padX = Math.max(2.5, Number((fontSizePx * 0.65).toFixed(1)));

  const scaledBlur = Math.max(
    1,
    Number((styleConfig.shadowBlurPx * Math.max(0.35, previewScale)).toFixed(2))
  );
  const scaledOffsetY = Math.max(
    0.5,
    Number((1.5 * Math.max(0.4, previewScale)).toFixed(2))
  );
  const shadowRgba = hexToRgba(styleConfig.shadowColor, styleConfig.shadowOpacity);

  return (
    <div
      className={`pointer-events-none absolute z-25 leading-none whitespace-nowrap select-none ${fontClass}`}
      style={{
        ...(styleConfig.verticalPosition === 'bottom'
          ? { bottom: `${vPct}%` }
          : { top: `${vPct}%` }),
        ...(side === 'left' ? { left: `${sidePct}%` } : { right: `${sidePct}%` }),
        color: styleConfig.textColor,
        fontFamily: customFontCss,
        fontSize: `${fontSizePx}px`,
        letterSpacing: styleConfig.uppercase ? '0.06em' : '0.01em',
        backgroundColor: hasBackdrop
          ? hexToRgba(styleConfig.backgroundColor, styleConfig.backgroundOpacity)
          : undefined,
        padding: hasBackdrop ? `${padY}px ${padX}px` : undefined,
        borderRadius:
          styleConfig.backdropMode === 'soft-tag'
            ? `${Math.max(2, Math.round(fontSizePx * 0.45))}px`
            : styleConfig.backdropMode === 'box'
            ? '1px'
            : undefined,
        textShadow:
          styleConfig.shadowEnabled && !hasBackdrop
            ? `0 ${scaledOffsetY}px ${scaledBlur}px ${shadowRgba}`
            : undefined,
        boxShadow:
          styleConfig.shadowEnabled && hasBackdrop
            ? `0 ${scaledOffsetY}px ${scaledBlur * 1.3}px ${shadowRgba}`
            : undefined,
      }}
    >
      {text}
    </div>
  );
};
