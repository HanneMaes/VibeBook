import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Loader2,
  Printer,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  BookProject,
  BookSpread,
  CropState,
  LibraryPhoto,
  PdfExportOptions,
  PrintValidationIssue,
  PrintValidationReport,
  SpreadPhotoItem,
} from '../types/studio';
import { api } from '../lib/api';
import { getOriginalUrl, getThumbUrl } from '../lib/mediaUrl';
import { getBlurredBgImgStyle, getNoiseOverlayStyle } from '../lib/blurBackground';
import {
  resolvePageDateRenderSpec,
  resolvePageDateSettings,
} from '../lib/pageDates';
import { PageCornerDateOverlay } from './PageCornerDateOverlay';

interface PrintExportViewProps {
  project: BookProject;
  photosMap?: Record<string, LibraryPhoto>;
  onJumpToSpread: (spreadIndex: number, itemId?: string) => void;
}

interface PreviewModalState {
  spreadIndex: number;
  issue?: PrintValidationIssue;
}

function computeSpreadPageLabels(spreads: BookSpread[]): Array<{ startPage: number; endPage: number }> {
  let pageCursor = 1;
  return spreads.map((sp) => {
    const count = sp.kind === 'spread' ? 2 : 1;
    const startPage = pageCursor;
    const endPage = pageCursor + count - 1;
    pageCursor += count;
    return { startPage, endPage };
  });
}

function formatLocationLabel(
  spreadIndex: number,
  pageNumber: number | undefined,
  spreadRanges: Array<{ startPage: number; endPage: number }>
): string {
  const range = spreadRanges[spreadIndex];
  const resolvedPage = pageNumber ?? range?.startPage;
  if (typeof resolvedPage === 'number') {
    return `Page ${resolvedPage} · Spread ${spreadIndex + 1}`;
  }
  return `Spread ${spreadIndex + 1}`;
}

function getItemPageOverride(sp: BookSpread, item: SpreadPhotoItem) {
  if (sp.kind !== 'spread') {
    return sp.rightPageOverrides || sp.leftPageOverrides || sp.spreadOverrides;
  }
  const centerX = item.xPct + item.wPct / 2;
  return (centerX < 50 ? sp.leftPageOverrides : sp.rightPageOverrides) || sp.spreadOverrides;
}

function computePreviewCroppedImgStyle(
  photo: LibraryPhoto | undefined,
  crop: CropState | undefined,
  frameWPct: number,
  frameHPct: number,
  spreadWMm: number,
  spreadHMm: number
): React.CSSProperties {
  if (!photo || !crop) {
    return {
      width: '100%',
      height: '100%',
      objectFit: 'cover',
    };
  }
  const framePhysW = Math.max(0.1, (frameWPct / 100) * spreadWMm);
  const framePhysH = Math.max(0.1, (frameHPct / 100) * spreadHMm);
  const frameRatio = framePhysW / framePhysH;

  const cx = Math.max(0, Math.min(0.99, crop.x ?? 0));
  const cy = Math.max(0, Math.min(0.99, crop.y ?? 0));
  const cw = Math.max(0.01, Math.min(1 - cx, crop.width ?? 1));
  const ch = Math.max(0.01, Math.min(1 - cy, crop.height ?? 1));
  const scale = Math.max(1, crop.scale || 1);

  const isCropRot90 = Math.abs(crop.rotation || 0) % 180 === 90;
  const rawCropRatio = (photo.width * cw) / Math.max(1, photo.height * ch);
  const cropRatio = isCropRot90 ? 1 / Math.max(0.01, rawCropRatio) : rawCropRatio;

  let cropBoxW = 100 * scale;
  let cropBoxH = 100 * scale;
  if (cropRatio > frameRatio) {
    cropBoxH = 100 * scale;
    cropBoxW = (cropRatio / frameRatio) * 100 * scale;
  } else {
    cropBoxW = 100 * scale;
    cropBoxH = (frameRatio / cropRatio) * 100 * scale;
  }

  const imgW = cropBoxW / cw;
  const imgH = cropBoxH / ch;
  const cropCenterX = cx + cw / 2;
  const cropCenterY = cy + ch / 2;
  const left = 50 - cropCenterX * imgW;
  const top = 50 - cropCenterY * imgH;

  return {
    position: 'absolute',
    left: `${left}%`,
    top: `${top}%`,
    width: `${imgW}%`,
    height: `${imgH}%`,
    maxWidth: 'none',
    maxHeight: 'none',
    objectFit: 'cover',
    transform: crop.rotation ? `rotate(${crop.rotation}deg)` : undefined,
    transformOrigin: 'center center',
  };
}

const SpreadProofCanvas: React.FC<{
  project: BookProject;
  spread: BookSpread;
  photosMap?: Record<string, LibraryPhoto>;
  widthPx: number;
  highRes?: boolean;
  highlightItemId?: string;
  highlightPhotoId?: string;
  showSafeGuides?: boolean;
  showDates?: boolean;
  borderClassName?: string;
}> = ({
  project,
  spread,
  photosMap,
  widthPx,
  highRes = false,
  highlightItemId,
  highlightPhotoId,
  showSafeGuides = false,
  showDates = true,
  borderClassName = 'border border-[#D4D4D8] shadow-sm',
}) => {
  const spWMm =
    spread.kind === 'spread' ? project.format.widthMm * 2 : project.format.widthMm;
  const spHMm = project.format.heightMm;
  const spBg =
    spread.spreadOverrides?.backgroundColor || project.globalDesign.backgroundColor;
  const spLeftBg = spread.leftPageOverrides?.backgroundColor || spBg;
  const spRightBg = spread.rightPageOverrides?.backgroundColor || spBg;
  const previewScale = Math.min(1, widthPx / Math.max(1, spWMm * (96 / 25.4)));

  const mPctX = (project.globalDesign.marginMm / spWMm) * 100;
  const mPctY = (project.globalDesign.marginMm / spHMm) * 100;

  const dateCfg = useMemo(
    () => resolvePageDateSettings(project.globalDesign),
    [project.globalDesign]
  );

  const sidesToShow: Array<'left' | 'right'> =
    spread.kind === 'spread'
      ? ['left', 'right']
      : spread.kind === 'single-left'
      ? ['left']
      : ['right'];

  return (
    <div
      className={`relative overflow-hidden select-none ${borderClassName}`}
      style={{
        backgroundColor: spBg,
        width: `${widthPx}px`,
        aspectRatio: `${spWMm} / ${spHMm}`,
      }}
    >
      {spread.kind === 'spread' ? (
        <>
          <div
            className="absolute inset-y-0 left-0 w-1/2"
            style={{ backgroundColor: spLeftBg }}
          />
          <div
            className="absolute inset-y-0 right-0 w-1/2"
            style={{ backgroundColor: spRightBg }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-3 -translate-x-1/2"
            style={{
              background:
                'linear-gradient(to right, rgba(0,0,0,0), rgba(0,0,0,0.08) 48%, rgba(0,0,0,0.14) 50%, rgba(0,0,0,0.05) 53%, rgba(0,0,0,0))',
            }}
          />
        </>
      ) : (
        <div
          className="absolute inset-0"
          style={{ backgroundColor: spRightBg }}
        />
      )}

      {spread.blurredBackground?.enabled && photosMap?.[spread.blurredBackground.photoId] && (
        <div className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
          <img
            src={
              highRes
                ? getOriginalUrl(
                    photosMap[spread.blurredBackground.photoId],
                    spread.blurredBackground.photoId
                  )
                : getThumbUrl(
                    photosMap[spread.blurredBackground.photoId],
                    spread.blurredBackground.photoId
                  )
            }
            alt=""
            draggable={false}
            style={getBlurredBgImgStyle(spread.blurredBackground, Math.max(0.25, previewScale))}
          />
          {spread.blurredBackground.noiseAmount > 0 && (
            <div
              className="absolute inset-0"
              style={getNoiseOverlayStyle(spread.blurredBackground, Math.max(0.25, previewScale))}
            />
          )}
        </div>
      )}

      {[...spread.items]
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((it) => {
          const photo = photosMap?.[it.photoId];
          const isHighlighted =
            (highlightItemId && it.id === highlightItemId) ||
            (!highlightItemId && highlightPhotoId && it.photoId === highlightPhotoId);
          const pageOv = getItemPageOverride(spread, it);
          const frameEnabled =
            !it.fullBleed &&
            (it.frameOverride?.enabled ??
              pageOv?.frameEnabled ??
              project.globalDesign.frameEnabled);
          const rawFrameWidth =
            it.frameOverride?.widthPx ??
            pageOv?.frameWidthPx ??
            project.globalDesign.frameWidthPx;
          const scaledFrameWidth =
            frameEnabled && rawFrameWidth > 0
              ? Math.max(0.75, Number((rawFrameWidth * previewScale).toFixed(2)))
              : 0;
          const frameColor =
            it.frameOverride?.color ??
            pageOv?.frameColor ??
            project.globalDesign.frameColor;
          const rawRadius = it.fullBleed
            ? 0
            : it.frameOverride?.radiusPx ??
              pageOv?.cornerRadiusPx ??
              project.globalDesign.cornerRadiusPx;
          const scaledRadius = Math.max(0, Number((rawRadius * previewScale).toFixed(2)));
          const innerRadius = Math.max(0, scaledRadius - scaledFrameWidth);

          return (
            <div
              key={it.id}
              className={`absolute ${
                isHighlighted
                  ? 'ring-2 ring-[#2563EB] shadow-[0_0_0_2px_rgba(255,255,255,0.92)]'
                  : ''
              }`}
              style={{
                left: `${it.xPct}%`,
                top: `${it.yPct}%`,
                width: `${it.wPct}%`,
                height: `${it.hPct}%`,
                zIndex: isHighlighted ? 25 : Math.max(2, it.zIndex),
                transform: it.rotationDeg ? `rotate(${it.rotationDeg}deg)` : undefined,
                borderStyle: scaledFrameWidth > 0 ? 'solid' : 'none',
                borderWidth: scaledFrameWidth > 0 ? `${scaledFrameWidth}px` : undefined,
                borderColor: scaledFrameWidth > 0 ? frameColor : undefined,
                borderRadius: scaledRadius > 0 ? `${scaledRadius}px` : undefined,
                boxSizing: 'border-box',
              }}
            >
              <div
                className="relative h-full w-full overflow-hidden"
                style={{
                  borderRadius: innerRadius > 0 ? `${innerRadius}px` : undefined,
                }}
              >
                <img
                  src={
                    highRes
                      ? getOriginalUrl(photo, it.photoId)
                      : getThumbUrl(photo, it.photoId)
                  }
                  alt=""
                  draggable={false}
                  style={computePreviewCroppedImgStyle(
                    photo,
                    it.crop,
                    it.wPct,
                    it.hPct,
                    spWMm,
                    spHMm
                  )}
                />
              </div>
              {isHighlighted && widthPx >= 260 && (
                <div className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-[#2563EB] px-1.5 py-0.5 text-[10px] font-medium text-white shadow">
                  Selected note
                </div>
              )}
            </div>
          );
        })}

      {showSafeGuides && (
        <div className="pointer-events-none absolute inset-0 z-30">
          <div
            className="absolute border border-dashed border-[#2563EB]/45"
            style={{
              left: `${mPctX}%`,
              right: `${mPctX}%`,
              top: `${mPctY}%`,
              bottom: `${mPctY}%`,
            }}
          />
          {spread.kind === 'spread' && (
            <div className="absolute inset-y-0 left-1/2 w-px bg-[#2563EB]/40" />
          )}
        </div>
      )}

      {showDates &&
        photosMap &&
        dateCfg.enabled &&
        sidesToShow.map((side) => {
          const spec = resolvePageDateRenderSpec(spread, side, photosMap, dateCfg);
          if (!spec) return null;
          return (
            <PageCornerDateOverlay
              key={`proof-date-${side}`}
              side={side}
              text={spec.text}
              styleConfig={spec.style}
              pageWidthMm={spWMm}
              pageHeightMm={spHMm}
              previewScale={previewScale}
              minFontPx={widthPx >= 420 ? 2.5 : 4.5}
            />
          );
        })}
    </div>
  );
};

export const PrintExportView: React.FC<PrintExportViewProps> = ({
  project,
  photosMap,
  onJumpToSpread,
}) => {
  const [options, setOptions] = useState<PdfExportOptions>({
    mode: 'single-pages',
    includeCropMarks: false,
    includeBleed: false,
    targetDpi: 300,
    jpegQuality: 92,
  });
  const [report, setReport] = useState<PrintValidationReport | null>(null);
  const [validating, setValidating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const defaultProofIdx = project.spreads.length > 1 ? 1 : 0;
  const [proofSpreadIndex, setProofSpreadIndex] = useState<number>(defaultProofIdx);
  const [previewModal, setPreviewModal] = useState<PreviewModalState | null>(null);

  const spreadRanges = useMemo(
    () => computeSpreadPageLabels(project.spreads),
    [project.spreads]
  );

  useEffect(() => {
    setProofSpreadIndex((prev) =>
      Math.max(0, Math.min(Math.max(0, project.spreads.length - 1), prev))
    );
  }, [project.spreads.length]);

  const runValidation = async (dpi = options.targetDpi) => {
    setValidating(true);
    setError(null);
    try {
      const res = await api.validatePrint(project.id, dpi);
      setReport(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setValidating(false);
    }
  };

  useEffect(() => {
    runValidation();
  }, [project.id, project.updatedAt]);

  const handleExportPdf = async () => {
    setExporting(true);
    setError(null);
    try {
      const blob = await api.exportPdfBlob(project.id, options);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeTitle =
        project.title.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'vibebook';
      a.href = url;
      a.download = `${safeTitle}_${options.mode}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const handleOpenPreview = (spreadIndex: number, issue?: PrintValidationIssue) => {
    setProofSpreadIndex(spreadIndex);
    setPreviewModal({ spreadIndex, issue });
  };

  const previewSpread =
    project.spreads[proofSpreadIndex] || project.spreads[1] || project.spreads[0];
  const proofRange = spreadRanges[proofSpreadIndex];

  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F5] p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E4E7] pb-5">
          <div>
            <h1 className="font-serif text-3xl font-semibold text-[#111113]">
              Preflight Validation &amp; Print-Ready PDF Export
            </h1>
            <p className="mt-1 text-sm text-[#52525B]">
              Verify image DPI, bleed margins, safe zones, and gutter crossings before generating high-resolution PDF output.
            </p>
          </div>
          <button
            type="button"
            disabled={exporting || (report ? !report.validForPrint : false)}
            onClick={handleExportPdf}
            className="flex items-center gap-2 rounded-md bg-[#111113] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#27272A] disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {exporting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Rendering High-Res PDF...
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                Download Print-Ready PDF
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Print Options & Sheet Proof */}
          <div className="space-y-6 lg:col-span-5">
            <div className="rounded-lg border border-[#E4E4E7] bg-white p-6">
              <div className="flex items-center gap-2">
                <Printer className="h-4 w-4 text-[#111113]" />
                <h2 className="font-serif text-xl font-semibold text-[#111113]">
                  PDF Imposition &amp; Resolution
                </h2>
              </div>

              <div className="mt-4 space-y-4 text-xs">
                <div>
                  <label className="block font-medium text-[#52525B]">Page Ordering Mode</label>
                  <select
                    value={options.mode}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        mode: e.target.value as PdfExportOptions['mode'],
                      }))
                    }
                    className="mt-1.5 w-full rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-sm text-[#111113]"
                  >
                    <option value="single-pages">
                      Single Pages Sequential (Standard Print Lab)
                    </option>
                    <option value="facing-spreads">
                      Facing Spreads 2-Up (Layflat &amp; Digital Proof)
                    </option>
                    <option value="booklet-imposition">
                      Saddle-Stitch Booklet Imposition (4-Page Signatures)
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[#52525B]">Target DPI</label>
                    <select
                      value={options.targetDpi}
                      onChange={(e) => {
                        const dpi = Number(e.target.value);
                        setOptions((prev) => ({ ...prev, targetDpi: dpi }));
                        runValidation(dpi);
                      }}
                      className="mt-1.5 w-full rounded-md border border-[#E4E4E7] bg-white px-3 py-2 font-mono text-sm tabular-nums"
                    >
                      <option value={150}>150 DPI (Proof)</option>
                      <option value={300}>300 DPI (Standard)</option>
                      <option value={350}>350 DPI (Fine Art)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#52525B]">
                      JPEG Quality ({options.jpegQuality}%)
                    </label>
                    <input
                      type="range"
                      min={80}
                      max={98}
                      value={options.jpegQuality}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          jpegQuality: Number(e.target.value),
                        }))
                      }
                      className="mt-3 w-full accent-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-[#E4E4E7] pt-3">
                  <label className="flex cursor-pointer items-center gap-2 text-[#111113]">
                    <input
                      type="checkbox"
                      checked={options.includeBleed}
                      onChange={(e) =>
                        setOptions((prev) => ({ ...prev, includeBleed: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    <span>
                      Include {project.format.bleedMm}mm trim bleed zone
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[#111113]">
                    <input
                      type="checkbox"
                      checked={options.includeCropMarks}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          includeCropMarks: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    <span>Render hairline corner crop &amp; trim marks</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Print Proof Sheet Preview */}
            {previewSpread && (
              <div className="rounded-lg border border-[#E4E4E7] bg-white p-6">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-serif text-lg font-semibold text-[#111113]">
                      Trim &amp; Bleed Proof Preview
                    </h3>
                    <div className="mt-0.5 text-[11px] text-[#52525B] tabular-nums">
                      {proofRange
                        ? proofRange.startPage === proofRange.endPage
                          ? `Page ${proofRange.startPage}`
                          : `Pages ${proofRange.startPage}–${proofRange.endPage}`
                        : ''}{' '}
                      · Spread {proofSpreadIndex + 1} of {project.spreads.length}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={proofSpreadIndex <= 0}
                      onClick={() => setProofSpreadIndex((i) => Math.max(0, i - 1))}
                      className="rounded border border-[#E4E4E7] p-1 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113] disabled:opacity-35"
                      title="Previous spread"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={proofSpreadIndex >= project.spreads.length - 1}
                      onClick={() =>
                        setProofSpreadIndex((i) =>
                          Math.min(project.spreads.length - 1, i + 1)
                        )
                      }
                      className="rounded border border-[#E4E4E7] p-1 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113] disabled:opacity-35"
                      title="Next spread"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenPreview(proofSpreadIndex)}
                      className="ml-1 flex items-center gap-1 rounded border border-[#E4E4E7] bg-white px-2 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
                      title="Open large preview"
                    >
                      <Eye className="h-3 w-3" />
                      Enlarge
                    </button>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-center rounded border border-[#E4E4E7] bg-[#F6F6F5] p-6">
                  <div
                    className="relative cursor-pointer p-4"
                    onClick={() => handleOpenPreview(proofSpreadIndex)}
                    title="Click to enlarge page preview"
                  >
                    {/* Crop Marks Simulation */}
                    {options.includeCropMarks && (
                      <>
                        <div className="absolute left-4 top-0 h-3 w-px bg-[#111113]" />
                        <div className="absolute left-0 top-4 h-px w-3 bg-[#111113]" />
                        <div className="absolute right-4 top-0 h-3 w-px bg-[#111113]" />
                        <div className="absolute right-0 top-4 h-px w-3 bg-[#111113]" />
                        <div className="absolute bottom-0 left-4 h-3 w-px bg-[#111113]" />
                        <div className="absolute bottom-4 left-0 h-px w-3 bg-[#111113]" />
                        <div className="absolute bottom-0 right-4 h-3 w-px bg-[#111113]" />
                        <div className="absolute bottom-4 right-0 h-px w-3 bg-[#111113]" />
                      </>
                    )}
                    <SpreadProofCanvas
                      project={project}
                      spread={previewSpread}
                      photosMap={photosMap}
                      widthPx={previewSpread.kind === 'spread' ? 260 : 140}
                      borderClassName="border border-dashed border-red-400 shadow-sm"
                    />
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-[#71717A] tabular-nums">
                  <span>Dashed line indicates guillotine trim boundary</span>
                  <span>
                    {project.format.widthMm}×{project.format.heightMm}mm{' '}
                    {options.includeBleed
                      ? `+${project.format.bleedMm}mm bleed`
                      : '(no bleed)'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Preflight Validation Report */}
          <div className="rounded-lg border border-[#E4E4E7] bg-white p-6 lg:col-span-7">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-4">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#111113]">
                  Preflight Diagnostics
                </h2>
                {report && (
                  <p className="mt-0.5 text-xs text-[#52525B] tabular-nums">
                    {report.totalPages} printable pages across {report.totalSpreads} spreads ·
                    Lowest effective DPI: {report.effectiveDpiMin} DPI
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={validating}
                onClick={() => runValidation()}
                className="flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${validating ? 'animate-spin' : ''}`} />
                Re-check
              </button>
            </div>

            {!report ? (
              <div className="py-12 text-center text-xs text-[#52525B]">
                Running print preflight checks...
              </div>
            ) : (
              <GroupedDiagnostics
                project={project}
                photosMap={photosMap}
                spreadRanges={spreadRanges}
                report={report}
                onPreviewIssue={handleOpenPreview}
                onJumpToSpread={onJumpToSpread}
              />
            )}
          </div>
        </div>
      </div>

      {/* Interactive Page / Spread Preview Modal */}
      {previewModal && project.spreads[previewModal.spreadIndex] && (
        <PagePreviewModal
          project={project}
          photosMap={photosMap}
          spreadRanges={spreadRanges}
          preview={previewModal}
          onChangeSpread={(nextIndex) =>
            setPreviewModal((prev) =>
              prev ? { spreadIndex: nextIndex, issue: undefined } : null
            )
          }
          onClose={() => setPreviewModal(null)}
          onJumpToSpread={(spreadIndex, itemId) => {
            setPreviewModal(null);
            onJumpToSpread(spreadIndex, itemId);
          }}
        />
      )}
    </div>
  );
};

const PagePreviewModal: React.FC<{
  project: BookProject;
  photosMap?: Record<string, LibraryPhoto>;
  spreadRanges: Array<{ startPage: number; endPage: number }>;
  preview: PreviewModalState;
  onChangeSpread: (spreadIndex: number) => void;
  onClose: () => void;
  onJumpToSpread: (spreadIndex: number, itemId?: string) => void;
}> = ({
  project,
  photosMap,
  spreadRanges,
  preview,
  onChangeSpread,
  onClose,
  onJumpToSpread,
}) => {
  const [showSafeGuides, setShowSafeGuides] = useState(true);
  const spread = project.spreads[preview.spreadIndex];
  const range = spreadRanges[preview.spreadIndex];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!spread) return null;

  const pageHeading =
    preview.issue?.pageNumber !== undefined
      ? `Page ${preview.issue.pageNumber} · Spread ${preview.spreadIndex + 1}`
      : range
      ? range.startPage === range.endPage
        ? `Page ${range.startPage} · Spread ${preview.spreadIndex + 1}`
        : `Pages ${range.startPage}–${range.endPage} · Spread ${preview.spreadIndex + 1}`
      : `Spread ${preview.spreadIndex + 1}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E4E4E7] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-serif text-xl font-semibold text-[#111113] tabular-nums">
                {pageHeading}
              </h3>
              {spread.title && (
                <span className="truncate text-sm text-[#52525B]">
                  — {spread.title}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#71717A]">
              {spread.kind === 'spread' ? '2-page spread preview' : 'Single page preview'} ·{' '}
              {spread.items.length} placed photo{spread.items.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#E4E4E7] px-2.5 py-1 text-xs text-[#52525B] hover:text-[#111113]">
              <input
                type="checkbox"
                checked={showSafeGuides}
                onChange={(e) => setShowSafeGuides(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#2563EB]"
              />
              Safe margins
            </label>
            <div className="flex items-center rounded-md border border-[#E4E4E7]">
              <button
                type="button"
                disabled={preview.spreadIndex <= 0}
                onClick={() => onChangeSpread(Math.max(0, preview.spreadIndex - 1))}
                className="p-1.5 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113] disabled:opacity-35"
                title="Previous spread"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={preview.spreadIndex >= project.spreads.length - 1}
                onClick={() =>
                  onChangeSpread(
                    Math.min(project.spreads.length - 1, preview.spreadIndex + 1)
                  )
                }
                className="border-l border-[#E4E4E7] p-1.5 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113] disabled:opacity-35"
                title="Next spread"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113]"
              title="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Issue Callout Banner */}
        {preview.issue && (
          <div className="border-b border-[#E4E4E7] bg-[#FAFAFA] px-6 py-3 text-xs">
            <div className="font-semibold text-[#111113]">{preview.issue.message}</div>
            <div className="mt-0.5 text-[#52525B]">{preview.issue.detail}</div>
          </div>
        )}

        {/* Large Spread / Page Preview */}
        <div className="flex flex-1 items-center justify-center overflow-auto bg-[#EFEFEE] p-8">
          <div className="flex flex-col items-center">
            <SpreadProofCanvas
              project={project}
              spread={spread}
              photosMap={photosMap}
              widthPx={spread.kind === 'spread' ? 680 : 360}
              highRes
              highlightItemId={preview.issue?.itemId}
              highlightPhotoId={preview.issue?.photoId}
              showSafeGuides={showSafeGuides}
              borderClassName="shadow-[0_18px_48px_rgba(0,0,0,0.18)] ring-1 ring-black/10"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#E4E4E7] bg-white px-6 py-3.5 text-xs">
          <span className="text-[#71717A]">
            {preview.issue?.itemId
              ? 'Highlighted frame will be selected automatically when opened in Edit Pages.'
              : 'Click below to edit this page layout directly.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#E4E4E7] bg-white px-3.5 py-1.5 font-medium text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() =>
                onJumpToSpread(preview.spreadIndex, preview.issue?.itemId)
              }
              className="flex items-center gap-1.5 rounded-md bg-[#111113] px-4 py-1.5 font-medium text-white hover:bg-[#27272A]"
            >
              <span>Open in 4. Edit Pages</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const ISSUE_GROUP_LABELS: Record<string, { title: string; hint: string }> = {
  UNAVAILABLE_SOURCE: {
    title: 'Missing or Offline Files',
    hint: 'Reconnect moved/missing photos in Archive before exporting.',
  },
  MISSING_RECORD: {
    title: 'Missing Library Records',
    hint: 'Remove or replace missing photograph frames in Studio.',
  },
  PAGE_DIMENSIONS: {
    title: 'Page Dimensions Out of Range',
    hint: 'Book width/height should be between 80mm and 600mm.',
  },
  LOW_RESOLUTION: {
    title: 'Optional Resolution Notes (< 120 DPI)',
    hint: 'PDF export works normally; scaling these frames slightly smaller increases sharpness.',
  },
  MODERATE_RESOLUTION: {
    title: 'Moderate Resolution',
    hint: 'Acceptable for photobook printing.',
  },
  EDGE_WITHOUT_BLEED: {
    title: 'Touches Edge Without Full Bleed',
    hint: 'Enable Full Bleed on edge-touching photos to prevent white trim slivers.',
  },
  SAFE_MARGIN: {
    title: 'Inside Safe Trim Margin',
    hint: 'Move inward slightly or switch to Full Bleed.',
  },
  GUTTER_SLIVER: {
    title: 'Barely Crosses Center Gutter',
    hint: 'Either stop cleanly before the gutter or span significantly across both pages.',
  },
  LOW_BLEED: {
    title: 'Low Bleed Setting',
    hint: '3mm bleed is recommended for commercial printing.',
  },
  OUT_OF_BOUNDS: {
    title: 'Extends Outside Canvas',
    hint: 'Check placement in Studio before printing.',
  },
};

const DiagnosticIssueRow: React.FC<{
  project: BookProject;
  photosMap?: Record<string, LibraryPhoto>;
  spreadRanges: Array<{ startPage: number; endPage: number }>;
  issue: PrintValidationIssue;
  onPreviewIssue: (spreadIndex: number, issue: PrintValidationIssue) => void;
  onJumpToSpread: (spreadIndex: number, itemId?: string) => void;
}> = ({
  project,
  photosMap,
  spreadRanges,
  issue,
  onPreviewIssue,
  onJumpToSpread,
}) => {
  const spreadIdx = typeof issue.spreadIndex === 'number' ? issue.spreadIndex : null;
  const spread = spreadIdx !== null ? project.spreads[spreadIdx] : undefined;

  return (
    <div className="flex items-center justify-between gap-3 py-2.5 text-xs">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {spread && spreadIdx !== null && (
          <button
            type="button"
            onClick={() => onPreviewIssue(spreadIdx, issue)}
            className="group relative shrink-0 rounded border border-[#E4E4E7] bg-[#F4F4F5] p-1 transition-colors hover:border-[#2563EB]"
            title="Click to preview this page"
          >
            <SpreadProofCanvas
              project={project}
              spread={spread}
              photosMap={photosMap}
              widthPx={spread.kind === 'spread' ? 84 : 46}
              highlightItemId={issue.itemId}
              highlightPhotoId={issue.photoId}
              showDates={false}
              borderClassName="border border-black/10"
            />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded bg-black/0 opacity-0 transition-all group-hover:bg-black/20 group-hover:opacity-100">
              <Eye className="h-3.5 w-3.5 text-white drop-shadow" />
            </span>
          </button>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-[#111113]">{issue.message}</div>
          <div className="truncate text-[11px] text-[#52525B]">{issue.detail}</div>
        </div>
      </div>

      {spreadIdx !== null && (
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPreviewIssue(spreadIdx, issue)}
            className="flex items-center gap-1 rounded border border-[#E4E4E7] bg-white px-2 py-1 text-[11px] font-medium text-[#52525B] hover:border-[#D4D4D8] hover:bg-[#F4F4F5] hover:text-[#111113] whitespace-nowrap"
            title="Preview this page"
          >
            <Eye className="h-3 w-3" />
            Preview
          </button>
          <button
            type="button"
            onClick={() => onJumpToSpread(spreadIdx, issue.itemId)}
            className="flex items-center gap-1 rounded border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:border-[#2563EB] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] whitespace-nowrap tabular-nums"
            title="Open this page in 4. Edit Pages"
          >
            <span>{formatLocationLabel(spreadIdx, issue.pageNumber, spreadRanges)}</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  );
};

const GroupedDiagnostics: React.FC<{
  project: BookProject;
  photosMap?: Record<string, LibraryPhoto>;
  spreadRanges: Array<{ startPage: number; endPage: number }>;
  report: PrintValidationReport;
  onPreviewIssue: (spreadIndex: number, issue: PrintValidationIssue) => void;
  onJumpToSpread: (spreadIndex: number, itemId?: string) => void;
}> = ({
  project,
  photosMap,
  spreadRanges,
  report,
  onPreviewIssue,
  onJumpToSpread,
}) => {
  const [expandedCodes, setExpandedCodes] = useState<Record<string, boolean>>({
    UNAVAILABLE_SOURCE: true,
    MISSING_RECORD: true,
    PAGE_DIMENSIONS: true,
  });
  const [showInfoTips, setShowInfoTips] = useState(false);

  const primaryIssues = report.issues.filter((i) => i.severity === 'error' || i.severity === 'warning');
  const infoNotes = report.issues.filter((i) => i.severity === 'info');
  const errorsCount = primaryIssues.filter((i) => i.severity === 'error').length;
  const warningsCount = primaryIssues.filter((i) => i.severity === 'warning').length;

  const groupedPrimary = new Map<string, typeof report.issues>();
  for (const issue of primaryIssues) {
    const arr = groupedPrimary.get(issue.code) || [];
    arr.push(issue);
    groupedPrimary.set(issue.code, arr);
  }

  return (
    <div className="mt-4 space-y-4">
      {primaryIssues.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" />
          <h3 className="mt-3 font-serif text-xl font-semibold text-[#111113]">
            Ready for Print
          </h3>
          <p className="mt-1 max-w-md text-xs text-[#52525B]">
            All source files are online and your page margins, bleed edges, and spread geometry are ready for PDF export.
          </p>
        </div>
      ) : (
        <>
          <div
            className={`flex items-center justify-between rounded-md border px-3.5 py-2.5 text-xs ${
              errorsCount > 0
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {errorsCount > 0 ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              )}
              <span>
                {errorsCount > 0
                  ? `${errorsCount} blocking issue(s) must be resolved before exporting.`
                  : `Ready to export PDF (${warningsCount} layout note${warningsCount === 1 ? '' : 's'}).`}
              </span>
            </div>
          </div>

          <div className="divide-y divide-[#E4E4E7] rounded-md border border-[#E4E4E7]">
            {Array.from(groupedPrimary.entries()).map(([code, items]) => {
              const meta = ISSUE_GROUP_LABELS[code] || { title: code, hint: '' };
              const hasError = items.some((i) => i.severity === 'error');
              const isOpen = expandedCodes[code] ?? items.length <= 4;
              const visibleItems = isOpen ? items.slice(0, 50) : [];

              return (
                <div key={code} className="bg-white">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCodes((prev) => ({ ...prev, [code]: !isOpen }))
                    }
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#FAFAFA]"
                  >
                    <div className="flex items-start gap-2.5">
                      {hasError ? (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      )}
                      <div>
                        <div className="text-xs font-semibold text-[#111113]">
                          {meta.title}{' '}
                          <span className="ml-1 font-mono text-[11px] font-normal text-[#52525B] tabular-nums">
                            ({items.length})
                          </span>
                        </div>
                        {meta.hint && (
                          <div className="mt-0.5 text-[11px] text-[#52525B]">{meta.hint}</div>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-[#2563EB]">
                      {isOpen ? 'Hide' : 'Show'}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-[#F4F4F5] border-t border-[#E4E4E7] bg-[#FAFAFA] px-4">
                      {visibleItems.map((issue) => (
                        <DiagnosticIssueRow
                          key={issue.id}
                          project={project}
                          photosMap={photosMap}
                          spreadRanges={spreadRanges}
                          issue={issue}
                          onPreviewIssue={onPreviewIssue}
                          onJumpToSpread={onJumpToSpread}
                        />
                      ))}
                      {items.length > 50 && (
                        <div className="py-2 text-[11px] text-[#71717A]">
                          Showing first 50 of {items.length} items.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {infoNotes.length > 0 && (
        <div className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA]">
          <button
            type="button"
            onClick={() => setShowInfoTips((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs text-[#52525B] hover:text-[#111113]"
          >
            <span>
              Optional print sharpness tips ({infoNotes.length} image{infoNotes.length === 1 ? '' : 's'} below 120 DPI)
            </span>
            <span className="font-medium text-[#2563EB]">
              {showInfoTips ? 'Hide' : 'View'}
            </span>
          </button>
          {showInfoTips && (
            <div className="divide-y divide-[#E4E4E7] border-t border-[#E4E4E7] bg-white px-4">
              {infoNotes.slice(0, 30).map((issue) => (
                <DiagnosticIssueRow
                  key={issue.id}
                  project={project}
                  photosMap={photosMap}
                  spreadRanges={spreadRanges}
                  issue={issue}
                  onPreviewIssue={onPreviewIssue}
                  onJumpToSpread={onJumpToSpread}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
