import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Printer,
  RefreshCw,
} from 'lucide-react';
import type {
  BookProject,
  LibraryPhoto,
  PdfExportOptions,
  PrintValidationReport,
} from '../types/studio';
import { api } from '../lib/api';
import { getThumbUrl } from '../lib/mediaUrl';

interface PrintExportViewProps {
  project: BookProject;
  photosMap?: Record<string, LibraryPhoto>;
  onJumpToSpread: (spreadIndex: number) => void;
}

export const PrintExportView: React.FC<PrintExportViewProps> = ({
  project,
  photosMap,
  onJumpToSpread,
}) => {
  const [options, setOptions] = useState<PdfExportOptions>({
    mode: 'single-pages',
    includeCropMarks: true,
    includeBleed: true,
    targetDpi: 300,
    jpegQuality: 92,
  });
  const [report, setReport] = useState<PrintValidationReport | null>(null);
  const [validating, setValidating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const previewSpread = project.spreads[1] || project.spreads[0];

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
                <div className="flex items-center justify-between">
                  <h3 className="font-serif text-lg font-semibold text-[#111113]">
                    Trim &amp; Bleed Proof Preview
                  </h3>
                  <span className="font-mono text-[11px] text-[#52525B] tabular-nums">
                    {project.format.widthMm}×{project.format.heightMm}mm +{project.format.bleedMm}mm bleed
                  </span>
                </div>
                <div className="mt-4 flex items-center justify-center rounded border border-[#E4E4E7] bg-[#F6F6F5] p-8">
                  <div className="relative p-4">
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
                    <div
                      className="relative overflow-hidden border border-dashed border-red-400 shadow-sm"
                      style={{
                        backgroundColor:
                          previewSpread.spreadOverrides?.backgroundColor ||
                          project.globalDesign.backgroundColor,
                        width: previewSpread.kind === 'spread' ? '260px' : '140px',
                        aspectRatio:
                          previewSpread.kind === 'spread'
                            ? `${(project.format.widthMm * 2) / project.format.heightMm}`
                            : `${project.format.widthMm / project.format.heightMm}`,
                      }}
                    >
                      {previewSpread.items.map((it) => (
                        <div
                          key={it.id}
                          className="absolute overflow-hidden"
                          style={{
                            left: `${it.xPct}%`,
                            top: `${it.yPct}%`,
                            width: `${it.wPct}%`,
                            height: `${it.hPct}%`,
                          }}
                        >
                          <img
                            src={getThumbUrl(photosMap?.[it.photoId], it.photoId)}
                            alt=""
                            className={`h-full w-full ${it.fullBleed ? 'object-cover' : 'object-contain'}`}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="mt-2 text-center text-[11px] text-[#71717A]">
                  Dashed line indicates guillotine trim boundary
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
              <GroupedDiagnostics report={report} onJumpToSpread={onJumpToSpread} />
            )}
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

const GroupedDiagnostics: React.FC<{
  report: PrintValidationReport;
  onJumpToSpread: (spreadIndex: number) => void;
}> = ({ report, onJumpToSpread }) => {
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
                        <div
                          key={issue.id}
                          className="flex items-center justify-between gap-3 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[#111113]">
                              {issue.message}
                            </div>
                            <div className="truncate text-[11px] text-[#52525B]">
                              {issue.detail}
                            </div>
                          </div>
                          {typeof issue.spreadIndex === 'number' && (
                            <button
                              type="button"
                              onClick={() => onJumpToSpread(issue.spreadIndex!)}
                              className="rounded border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap shrink-0"
                            >
                              Spread {issue.spreadIndex + 1}
                            </button>
                          )}
                        </div>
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
                <div
                  key={issue.id}
                  className="flex items-center justify-between gap-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#111113]">{issue.message}</div>
                    <div className="truncate text-[11px] text-[#52525B]">{issue.detail}</div>
                  </div>
                  {typeof issue.spreadIndex === 'number' && (
                    <button
                      type="button"
                      onClick={() => onJumpToSpread(issue.spreadIndex!)}
                      className="rounded border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap shrink-0"
                    >
                      Spread {issue.spreadIndex + 1}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
