import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  LayoutGrid,
  Loader2,
  Palette,
  RotateCcw,
  Search,
  Type,
  Upload,
} from 'lucide-react';
import type {
  BookProject,
  LibraryPhoto,
  PageDateBackdropMode,
  PageDateFontFamily,
  PageDateFormat,
  PageDateFullBleedMode,
  PageDateSettings,
  PageDateStyle,
  PageDateVerticalPosition,
} from '../types/studio';
import { api, type SystemFontSummary } from '../lib/api';
import { VISUAL_PRESETS } from '../lib/bookPresets';
import {
  DEFAULT_FULL_BLEED_DATE_STYLE,
  DEFAULT_STANDARD_DATE_STYLE,
  getDefaultPageDateSettings,
  getPageSideItems,
  isPageFullBleed,
  resolvePageDateSettings,
} from '../lib/pageDates';
import { getThumbUrl } from '../lib/mediaUrl';
import { PageCornerDateOverlay } from './PageCornerDateOverlay';

interface LocalFontHandle {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
  blob: () => Promise<Blob>;
}

interface CombinedFontChoice {
  key: string;
  family: string;
  fullName: string;
  style: string;
  source: 'local-browser' | 'uploaded' | 'system';
  serverId?: string;
  localHandle?: LocalFontHandle;
}

async function arrayBufferToBase64(buf: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

interface BookSettingsViewProps {
  project: BookProject;
  photosMap: Record<string, LibraryPhoto>;
  onUpdateProject: (updated: BookProject) => void;
  onGoToStudio: () => void;
}

const FONT_OPTIONS: Array<{ id: PageDateFontFamily; label: string }> = [
  { id: 'serif', label: 'Editorial Serif' },
  { id: 'serif-italic', label: 'Serif Italic' },
  { id: 'sans', label: 'Clean Sans' },
  { id: 'mono', label: 'Monospace' },
];

const BACKDROP_OPTIONS: Array<{ id: PageDateBackdropMode; label: string }> = [
  { id: 'none', label: 'Plain Text' },
  { id: 'soft-tag', label: 'Soft Tag' },
  { id: 'box', label: 'Solid Box' },
];

const FORMAT_OPTIONS: Array<{ id: PageDateFormat; example: string }> = [
  { id: 'long', example: 'July 2024' },
  { id: 'short', example: 'Jul 2024' },
  { id: 'numeric', example: '07/2024' },
];

function formatSampleDate(format: PageDateFormat, single: boolean): string {
  if (format === 'short') {
    return single ? 'Jul 2024' : 'May 2024 - Aug 2024';
  }
  if (format === 'numeric') {
    return single ? '07/2024' : '05/2024 - 08/2024';
  }
  return single ? 'July 2024' : 'May 2024 - August 2024';
}

export const BookSettingsView: React.FC<BookSettingsViewProps> = ({
  project,
  photosMap,
  onUpdateProject,
  onGoToStudio,
}) => {
  const pageDate = useMemo(
    () => resolvePageDateSettings(project.globalDesign),
    [project.globalDesign]
  );

  const [serverFonts, setServerFonts] = useState<SystemFontSummary[]>([]);
  const [browserFonts, setBrowserFonts] = useState<LocalFontHandle[]>([]);
  const [loadingLocalFonts, setLoadingLocalFonts] = useState(false);
  const [localFontsLoaded, setLocalFontsLoaded] = useState(false);
  const [fontNotice, setFontNotice] = useState<string | null>(null);

  useEffect(() => {
    api
      .listFonts()
      .then((res) => setServerFonts(res.fonts || []))
      .catch(() => {
        // non-blocking
      });
  }, []);

  const supportsLocalFontApi =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts ===
      'function';

  const handleLoadComputerFonts = async () => {
    if (!supportsLocalFontApi) {
      setFontNotice(
        'Browser local font enumeration requires Chrome or Edge. You can still browse server system fonts, type any installed font name, or upload a .ttf / .otf file.'
      );
      return;
    }
    setLoadingLocalFonts(true);
    setFontNotice(null);
    try {
      const fn = (
        window as unknown as { queryLocalFonts: () => Promise<LocalFontHandle[]> }
      ).queryLocalFonts;
      const list = await fn();
      if (!list || list.length === 0) {
        setFontNotice(
          'No local fonts returned (browser permission may have been blocked).'
        );
      } else {
        setBrowserFonts(list);
        setLocalFontsLoaded(true);
      }
    } catch (err) {
      setFontNotice(
        `Could not read computer fonts: ${(err as Error).message || 'permission denied'}`
      );
    } finally {
      setLoadingLocalFonts(false);
    }
  };

  const combinedFonts = useMemo<CombinedFontChoice[]>(() => {
    const map = new Map<string, CombinedFontChoice>();
    for (const sf of serverFonts) {
      const key = sf.fullName.toLowerCase();
      map.set(key, {
        key: `srv_${sf.id}`,
        family: sf.family,
        fullName: sf.fullName,
        style: sf.style,
        source: sf.source,
        serverId: sf.id,
      });
    }
    for (const bf of browserFonts) {
      const name = (bf.fullName || bf.family).trim();
      const key = name.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.localHandle = bf;
      } else {
        map.set(key, {
          key: `loc_${bf.postscriptName || name}`,
          family: bf.family,
          fullName: name,
          style: bf.style || 'Regular',
          source: 'local-browser',
          localHandle: bf,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.fullName.localeCompare(b.fullName)
    );
  }, [serverFonts, browserFonts]);

  const handleServerFontAdded = (font: SystemFontSummary) => {
    setServerFonts((prev) => {
      if (prev.some((f) => f.id === font.id)) return prev;
      return [...prev, font];
    });
  };

  const updatePageDate = (patch: Partial<PageDateSettings>) => {
    onUpdateProject({
      ...project,
      globalDesign: {
        ...project.globalDesign,
        pageDate: {
          ...pageDate,
          ...patch,
        },
      },
    });
  };

  const updateStandardStyle = (patch: Partial<PageDateStyle>) => {
    updatePageDate({
      standardStyle: {
        ...pageDate.standardStyle,
        ...patch,
      },
    });
  };

  const updateFullBleedStyle = (patch: Partial<PageDateStyle>) => {
    updatePageDate({
      fullBleedStyle: {
        ...pageDate.fullBleedStyle,
        ...patch,
      },
    });
  };

  const samplePhotos = useMemo(() => {
    const selected = project.selectedPhotoIds
      .map((id) => photosMap[id])
      .filter((p): p is LibraryPhoto => Boolean(p && p.status === 'online'));
    if (selected.length > 0) return selected.slice(0, 4);
    return Object.values(photosMap)
      .filter((p) => p.status === 'online')
      .slice(0, 4);
  }, [project.selectedPhotoIds, photosMap]);

  const pageStats = useMemo(() => {
    let standardPages = 0;
    let fullBleedPages = 0;
    for (const sp of project.spreads) {
      const sides: Array<'left' | 'right'> =
        sp.kind === 'spread'
          ? ['left', 'right']
          : sp.kind === 'single-left'
          ? ['left']
          : ['right'];
      for (const side of sides) {
        const items = getPageSideItems(sp, side);
        if (items.length === 0) continue;
        if (isPageFullBleed(sp, side, items)) fullBleedPages++;
        else standardPages++;
      }
    }
    return { standardPages, fullBleedPages };
  }, [project.spreads]);

  const previewScale = Math.min(1, 230 / Math.max(1, project.format.widthMm * (96 / 25.4)));
  const previewBorderW =
    project.globalDesign.frameEnabled && project.globalDesign.frameWidthPx > 0
      ? Math.max(1, Number((project.globalDesign.frameWidthPx * previewScale).toFixed(2)))
      : 0;
  const previewRadius = project.globalDesign.cornerRadiusPx * previewScale;
  const previewInnerRadius = Math.max(0, previewRadius - previewBorderW);
  const previewMarginPctX = (project.globalDesign.marginMm / project.format.widthMm) * 100;
  const previewMarginPctY = (project.globalDesign.marginMm / project.format.heightMm) * 100;

  const fullBleedActiveStyle =
    pageDate.fullBleedMode === 'custom'
      ? pageDate.fullBleedStyle
      : pageDate.standardStyle;

  const sampleSingleLabel = pageDate.standardStyle.uppercase
    ? formatSampleDate(pageDate.standardStyle.format, true).toUpperCase()
    : formatSampleDate(pageDate.standardStyle.format, true);
  const sampleRangeLabel = pageDate.standardStyle.uppercase
    ? formatSampleDate(pageDate.standardStyle.format, false).toUpperCase()
    : formatSampleDate(pageDate.standardStyle.format, false);
  const sampleFullBleedLabel = fullBleedActiveStyle.uppercase
    ? formatSampleDate(fullBleedActiveStyle.format, true).toUpperCase()
    : formatSampleDate(fullBleedActiveStyle.format, true);

  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F5] p-6 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Banner */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E4E7] pb-5">
          <div>
            <h1 className="font-serif text-3xl font-semibold text-[#111113]">
              All-Pages Design &amp; Corner Dates
            </h1>
            <p className="mt-1 text-sm text-[#52525B]">
              Settings configured here apply uniformly across every page and spread in your book.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToStudio}
            className="flex items-center gap-2 rounded-md bg-[#111113] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#27272A] whitespace-nowrap shrink-0"
          >
            <span>Continue to 4. Edit Pages</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left Column: All-Pages Controls */}
          <div className="space-y-6 lg:col-span-6">
            {/* Section 1: Page Corner Date Header */}
            <section className="rounded-lg border border-[#E4E4E7] bg-white p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-2.5">
                  <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-[#111113]" />
                  <div>
                    <h2 className="font-serif text-xl font-semibold text-[#111113]">
                      Outer-Corner Photo Dates
                    </h2>
                    <p className="mt-0.5 text-xs text-[#52525B]">
                      Left pages show the month &amp; year in the left outer corner (top or bottom); right pages show it in the right outer corner. Multiple dates on one page appear as Date 1 - Date 2.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => updatePageDate(getDefaultPageDateSettings())}
                  title="Reset date header settings to defaults"
                  className="flex items-center gap-1 rounded border border-[#E4E4E7] px-2.5 py-1 text-[11px] font-medium text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113] shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2.5 text-xs font-medium text-[#111113]">
                <input
                  type="checkbox"
                  checked={pageDate.enabled}
                  onChange={(e) => updatePageDate({ enabled: e.target.checked })}
                  className="h-4 w-4 accent-[#2563EB]"
                />
                <span>Show image month &amp; year in outer corners on all pages</span>
              </label>

              {pageDate.enabled && (
                <div className="space-y-5 text-xs">
                  {/* Standard Page Date Styling */}
                  <div className="space-y-3 border-t border-[#E4E4E7] pt-4">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111113]">
                        All Pages (Standard Style)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateStandardStyle({ ...DEFAULT_STANDARD_DATE_STYLE })
                        }
                        className="text-[11px] text-[#52525B] underline hover:text-[#111113]"
                      >
                        Reset standard
                      </button>
                    </div>
                    <DateStyleEditor
                      styleConfig={pageDate.standardStyle}
                      onChange={updateStandardStyle}
                      availableFonts={combinedFonts}
                      supportsLocalFontApi={supportsLocalFontApi}
                      localFontsLoaded={localFontsLoaded}
                      loadingLocalFonts={loadingLocalFonts}
                      fontNotice={fontNotice}
                      onLoadComputerFonts={handleLoadComputerFonts}
                      onServerFontAdded={handleServerFontAdded}
                      onFontNotice={setFontNotice}
                    />
                  </div>

                  {/* Full-Bleed Page Date Behavior */}
                  <div className="space-y-3 border-t border-[#E4E4E7] pt-4">
                    <div>
                      <div className="font-semibold text-[#111113]">
                        Full-Bleed Pages
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#52525B]">
                        Keep the same corner settings as standard pages, hide the date on full-bleed pages, or customize every setting separately for full-bleed pages.
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 rounded-md bg-[#F4F4F5] p-1">
                      {(
                        [
                          ['same', 'Same Style', Eye],
                          ['hide', 'Hide on Bleed', EyeOff],
                          ['custom', 'Custom Style', Palette],
                        ] as Array<[PageDateFullBleedMode, string, React.FC<{ className?: string }>]>
                      ).map(([modeId, label, Icon]) => (
                        <button
                          key={modeId}
                          type="button"
                          onClick={() => updatePageDate({ fullBleedMode: modeId })}
                          className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            pageDate.fullBleedMode === modeId
                              ? 'bg-white text-[#111113] shadow-xs'
                              : 'text-[#52525B] hover:text-[#111113]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>

                    {pageDate.fullBleedMode === 'custom' && (
                      <div className="space-y-3 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#111113]">
                            Full-Bleed Pages Options
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                updateFullBleedStyle({ ...pageDate.standardStyle })
                              }
                              className="flex items-center gap-1 text-[11px] text-[#2563EB] hover:underline"
                            >
                              <Copy className="h-3 w-3" />
                              Copy from standard
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateFullBleedStyle({ ...DEFAULT_FULL_BLEED_DATE_STYLE })
                              }
                              className="text-[11px] text-[#52525B] underline hover:text-[#111113]"
                            >
                              Reset bleed
                            </button>
                          </div>
                        </div>
                        <DateStyleEditor
                          styleConfig={pageDate.fullBleedStyle}
                          onChange={updateFullBleedStyle}
                          availableFonts={combinedFonts}
                          supportsLocalFontApi={supportsLocalFontApi}
                          localFontsLoaded={localFontsLoaded}
                          loadingLocalFonts={loadingLocalFonts}
                          fontNotice={fontNotice}
                          onLoadComputerFonts={handleLoadComputerFonts}
                          onServerFontAdded={handleServerFontAdded}
                          onFontNotice={setFontNotice}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Section 2: Global Book Visual Style */}
            <section className="rounded-lg border border-[#E4E4E7] bg-white p-6 space-y-4 text-xs">
              <div className="flex items-center gap-2">
                <LayoutGrid className="h-4 w-4 text-[#111113]" />
                <div>
                  <h2 className="font-serif text-xl font-semibold text-[#111113]">
                    Book Style &amp; Spacing (All Pages)
                  </h2>
                  <p className="text-[11px] text-[#52525B]">
                    Default page background, frame borders, image corner radius, and page margins used across the entire book.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {VISUAL_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onUpdateProject({
                        ...project,
                        globalDesign: {
                          ...project.globalDesign,
                          visualStylePreset: preset.id,
                          backgroundColor: preset.bg,
                          textColor: preset.text,
                          frameEnabled: preset.frameEnabled,
                          frameWidthPx: preset.frameWidthPx,
                          frameColor: preset.frameColor,
                          cornerRadiusPx: preset.cornerRadiusPx,
                          marginMm: preset.marginMm,
                          gapMm: preset.gapMm,
                        },
                      })
                    }
                    className={`rounded border px-2.5 py-2 text-left text-[11px] font-medium transition-colors ${
                      project.globalDesign.visualStylePreset === preset.id
                        ? 'border-[#2563EB] bg-[#2563EB]/8 text-[#2563EB]'
                        : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#111113] hover:bg-[#F4F4F5]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="text-[11px] font-medium text-[#52525B]">Book Page Color</label>
                  <input
                    type="color"
                    value={project.globalDesign.backgroundColor}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        globalDesign: {
                          ...project.globalDesign,
                          backgroundColor: e.target.value,
                        },
                      })
                    }
                    className="mt-1 h-8 w-full cursor-pointer rounded border border-[#E4E4E7]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-[#52525B]">Border Color</label>
                  <input
                    type="color"
                    value={project.globalDesign.frameColor}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        globalDesign: {
                          ...project.globalDesign,
                          frameColor: e.target.value,
                        },
                      })
                    }
                    className="mt-1 h-8 w-full cursor-pointer rounded border border-[#E4E4E7]"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 pt-1 font-medium text-[#111113]">
                <input
                  type="checkbox"
                  checked={project.globalDesign.frameEnabled}
                  onChange={(e) =>
                    onUpdateProject({
                      ...project,
                      globalDesign: {
                        ...project.globalDesign,
                        frameEnabled: e.target.checked,
                        frameWidthPx:
                          e.target.checked && project.globalDesign.frameWidthPx <= 0
                            ? 4
                            : project.globalDesign.frameWidthPx,
                      },
                    })
                  }
                  className="h-3.5 w-3.5 accent-[#2563EB]"
                />
                <span>Photo borders / frames</span>
              </label>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {project.globalDesign.frameEnabled && (
                  <div>
                    <div className="flex justify-between text-[11px] text-[#52525B]">
                      <span>Border Width</span>
                      <span className="font-mono tabular-nums">
                        {project.globalDesign.frameWidthPx}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={12}
                      step={0.5}
                      value={project.globalDesign.frameWidthPx}
                      onChange={(e) =>
                        onUpdateProject({
                          ...project,
                          globalDesign: {
                            ...project.globalDesign,
                            frameWidthPx: Number(e.target.value),
                          },
                        })
                      }
                      className="mt-1.5 w-full accent-[#2563EB]"
                    />
                  </div>
                )}

                <div>
                  <div className="flex justify-between text-[11px] text-[#52525B]">
                    <span>Rounded Corners (All Images)</span>
                    <span className="font-mono tabular-nums">
                      {project.globalDesign.cornerRadiusPx}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={32}
                    value={project.globalDesign.cornerRadiusPx}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        globalDesign: {
                          ...project.globalDesign,
                          cornerRadiusPx: Number(e.target.value),
                        },
                      })
                    }
                    className="mt-1.5 w-full accent-[#2563EB]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-[#52525B]">
                    <span>Page Margin</span>
                    <span className="font-mono tabular-nums">
                      {project.globalDesign.marginMm}mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={project.globalDesign.marginMm}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        globalDesign: {
                          ...project.globalDesign,
                          marginMm: Number(e.target.value),
                        },
                      })
                    }
                    className="mt-1.5 w-full accent-[#2563EB]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-[#52525B]">
                    <span>Photo Spacing</span>
                    <span className="font-mono tabular-nums">
                      {project.globalDesign.gapMm}mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={project.globalDesign.gapMm}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        globalDesign: {
                          ...project.globalDesign,
                          gapMm: Number(e.target.value),
                        },
                      })
                    }
                    className="mt-1.5 w-full accent-[#2563EB]"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Right Column: Sticky Live Preview */}
          <div className="space-y-5 lg:col-span-6 lg:sticky lg:top-6">
            <div className="rounded-lg border border-[#E4E4E7] bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-[#111113]">
                    Live All-Pages Preview
                  </h2>
                  <p className="text-xs text-[#52525B] tabular-nums">
                    {pageStats.standardPages} standard page{pageStats.standardPages === 1 ? '' : 's'} ·{' '}
                    {pageStats.fullBleedPages} full-bleed page{pageStats.fullBleedPages === 1 ? '' : 's'} in book
                  </p>
                </div>
                <span className="font-mono text-[11px] text-[#52525B] tabular-nums">
                  {project.format.widthMm}×{project.format.heightMm}mm
                </span>
              </div>

              {/* Standard 2-Page Spread Sample */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                  <span className="font-medium text-[#111113]">
                    Standard 2-Page Spread (Single Date on Left · Date Range on Right)
                  </span>
                </div>
                <div className="flex justify-center rounded-md border border-[#E4E4E7] bg-[#EAEAE8] p-5">
                  <div
                    className="relative grid w-full max-w-[460px] grid-cols-2 overflow-hidden shadow-md"
                    style={{
                      backgroundColor: project.globalDesign.backgroundColor,
                      aspectRatio: `${(project.format.widthMm * 2) / project.format.heightMm}`,
                    }}
                  >
                    {/* Center fold shadow */}
                    <div
                      className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-4 -translate-x-1/2"
                      style={{
                        background:
                          'linear-gradient(to right, rgba(0,0,0,0), rgba(0,0,0,0.08) 48%, rgba(0,0,0,0.14) 50%, rgba(0,0,0,0.05) 53%, rgba(0,0,0,0))',
                      }}
                    />

                    {/* Left Page Preview */}
                    <div className="relative h-full w-full overflow-hidden">
                      <div
                        className="absolute overflow-hidden bg-[#D4D4D8]"
                        style={{
                          left: `${Math.max(8, previewMarginPctX)}%`,
                          right: `${Math.max(8, previewMarginPctX)}%`,
                          top: `${Math.max(14, previewMarginPctY)}%`,
                          bottom: `${Math.max(14, previewMarginPctY)}%`,
                          borderStyle: previewBorderW > 0 ? 'solid' : 'none',
                          borderWidth: previewBorderW > 0 ? `${previewBorderW}px` : 0,
                          borderColor: project.globalDesign.frameColor,
                          borderRadius: `${previewRadius}px`,
                          boxSizing: 'border-box',
                        }}
                      >
                        <div
                          className="h-full w-full overflow-hidden bg-gradient-to-br from-[#D6D3D1] to-[#A8A29E]"
                          style={{ borderRadius: `${previewInnerRadius}px` }}
                        >
                          {samplePhotos[0] && (
                            <img
                              src={getThumbUrl(samplePhotos[0], samplePhotos[0].id)}
                              alt={samplePhotos[0].filename}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                      </div>
                      {pageDate.enabled && (
                        <PageCornerDateOverlay
                          side="left"
                          text={sampleSingleLabel}
                          styleConfig={pageDate.standardStyle}
                          pageWidthMm={project.format.widthMm}
                          pageHeightMm={project.format.heightMm}
                          previewScale={previewScale}
                          minFontPx={2.5}
                        />
                      )}
                    </div>

                    {/* Right Page Preview */}
                    <div className="relative h-full w-full overflow-hidden">
                      <div
                        className="absolute grid grid-rows-2 gap-1.5"
                        style={{
                          left: `${Math.max(8, previewMarginPctX)}%`,
                          right: `${Math.max(8, previewMarginPctX)}%`,
                          top: `${Math.max(14, previewMarginPctY)}%`,
                          bottom: `${Math.max(14, previewMarginPctY)}%`,
                        }}
                      >
                        {[samplePhotos[1], samplePhotos[2]].map((ph, idx) => (
                          <div
                            key={idx}
                            className="h-full w-full overflow-hidden bg-[#D4D4D8]"
                            style={{
                              borderStyle: previewBorderW > 0 ? 'solid' : 'none',
                              borderWidth: previewBorderW > 0 ? `${previewBorderW}px` : 0,
                              borderColor: project.globalDesign.frameColor,
                              borderRadius: `${previewRadius}px`,
                              boxSizing: 'border-box',
                            }}
                          >
                            <div
                              className="h-full w-full overflow-hidden bg-gradient-to-br from-[#CBD5E1] to-[#94A3B8]"
                              style={{ borderRadius: `${previewInnerRadius}px` }}
                            >
                              {ph && (
                                <img
                                  src={getThumbUrl(ph, ph.id)}
                                  alt={ph.filename}
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                      {pageDate.enabled && (
                        <PageCornerDateOverlay
                          side="right"
                          text={sampleRangeLabel}
                          styleConfig={pageDate.standardStyle}
                          pageWidthMm={project.format.widthMm}
                          pageHeightMm={project.format.heightMm}
                          previewScale={previewScale}
                          minFontPx={2.5}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Full-Bleed Page Preview */}
              <div className="space-y-2 border-t border-[#E4E4E7] pt-4">
                <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                  <span className="font-medium text-[#111113]">
                    Full-Bleed Page Preview (Right Page)
                  </span>
                  <span>
                    {!pageDate.enabled || pageDate.fullBleedMode === 'hide'
                      ? 'Date hidden on full-bleed pages'
                      : pageDate.fullBleedMode === 'custom'
                      ? 'Custom full-bleed options active'
                      : 'Using standard page options'}
                  </span>
                </div>
                <div className="flex justify-center rounded-md border border-[#E4E4E7] bg-[#EAEAE8] p-5">
                  <div
                    className="relative w-full max-w-[230px] overflow-hidden bg-gradient-to-br from-[#334155] via-[#1E293B] to-[#0F172A] shadow-md"
                    style={{
                      aspectRatio: `${project.format.widthMm} / ${project.format.heightMm}`,
                    }}
                  >
                    {(samplePhotos[3] || samplePhotos[0]) && (
                      <img
                        src={getThumbUrl(
                          samplePhotos[3] || samplePhotos[0],
                          (samplePhotos[3] || samplePhotos[0]).id
                        )}
                        alt="Full bleed sample"
                        className="h-full w-full object-cover"
                      />
                    )}
                    {pageDate.enabled && pageDate.fullBleedMode !== 'hide' && (
                      <PageCornerDateOverlay
                        side="right"
                        text={sampleFullBleedLabel}
                        styleConfig={fullBleedActiveStyle}
                        pageWidthMm={project.format.widthMm}
                        pageHeightMm={project.format.heightMm}
                        previewScale={previewScale}
                        minFontPx={2.5}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const DateStyleEditor: React.FC<{
  styleConfig: PageDateStyle;
  onChange: (patch: Partial<PageDateStyle>) => void;
  availableFonts: CombinedFontChoice[];
  supportsLocalFontApi: boolean;
  localFontsLoaded: boolean;
  loadingLocalFonts: boolean;
  fontNotice: string | null;
  onLoadComputerFonts: () => void;
  onServerFontAdded: (font: SystemFontSummary) => void;
  onFontNotice: (msg: string | null) => void;
}> = ({
  styleConfig,
  onChange,
  availableFonts,
  supportsLocalFontApi,
  localFontsLoaded,
  loadingLocalFonts,
  fontNotice,
  onLoadComputerFonts,
  onServerFontAdded,
  onFontNotice,
}) => {
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  const [fontSearch, setFontSearch] = useState('');
  const [customCssInput, setCustomCssInput] = useState(
    styleConfig.customFontFamily || ''
  );
  const [syncingFont, setSyncingFont] = useState(false);

  useEffect(() => {
    setCustomCssInput(styleConfig.customFontFamily || '');
  }, [styleConfig.customFontFamily]);

  const filteredFonts = useMemo(() => {
    const q = fontSearch.trim().toLowerCase();
    const list = q
      ? availableFonts.filter(
          (f) =>
            f.fullName.toLowerCase().includes(q) ||
            f.family.toLowerCase().includes(q)
        )
      : availableFonts;
    return list.slice(0, 120);
  }, [availableFonts, fontSearch]);

  const activeFontLabel = styleConfig.customFontFamily?.trim()
    ? styleConfig.customFontFamily
    : FONT_OPTIONS.find((f) => f.id === styleConfig.fontFamily)?.label ||
      'Editorial Serif';

  const handleSelectComputerFont = async (choice: CombinedFontChoice) => {
    onFontNotice(null);
    onChange({
      customFontFamily: choice.family,
      customFontFileId: choice.serverId,
    });
    setCustomCssInput(choice.family);

    if (!choice.serverId && choice.localHandle) {
      setSyncingFont(true);
      try {
        const blob = await choice.localHandle.blob();
        const ab = await blob.arrayBuffer();
        const base64 = await arrayBufferToBase64(ab);
        const uploaded = await api.uploadFont({
          family: choice.family,
          fullName: choice.fullName,
          style: choice.style,
          base64,
        });
        onServerFontAdded(uploaded.font);
        onChange({
          customFontFamily: choice.family,
          customFontFileId: uploaded.font.id,
        });
      } catch (err) {
        onFontNotice(
          `"${choice.fullName}" preview is active; PDF export may fall back unless uploaded as .ttf/.otf (${(err as Error).message}).`
        );
      } finally {
        setSyncingFont(false);
      }
    }
  };

  const handleManualFontUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSyncingFont(true);
    onFontNotice(null);
    try {
      const ab = await file.arrayBuffer();
      const base64 = await arrayBufferToBase64(ab);
      const ext = file.name.toLowerCase().endsWith('.otf') ? 'otf' : 'ttf';
      const baseName = file.name.replace(/\.(ttf|otf)$/i, '').replace(/[_-]+/g, ' ').trim();
      const uploaded = await api.uploadFont({
        family: baseName || 'Custom Font',
        fullName: baseName || file.name,
        ext,
        base64,
      });
      onServerFontAdded(uploaded.font);
      onChange({
        customFontFamily: uploaded.font.family,
        customFontFileId: uploaded.font.id,
      });
      setCustomCssInput(uploaded.font.family);
    } catch (err) {
      onFontNotice((err as Error).message);
    } finally {
      setSyncingFont(false);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Position: Top vs Bottom + Date Display Format */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1 text-[11px] font-medium text-[#52525B]">Vertical Corner</div>
          <div className="grid grid-cols-2 gap-1 rounded bg-[#F4F4F5] p-1">
            {(
              [
                ['top', 'Top Corner'],
                ['bottom', 'Bottom Corner'],
              ] as Array<[PageDateVerticalPosition, string]>
            ).map(([pos, label]) => (
              <button
                key={pos}
                type="button"
                onClick={() => onChange({ verticalPosition: pos })}
                className={`rounded py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  styleConfig.verticalPosition === pos
                    ? 'bg-white text-[#111113] shadow-xs'
                    : 'text-[#52525B] hover:text-[#111113]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1 text-[11px] font-medium text-[#52525B]">Date Format</div>
          <div className="grid grid-cols-3 gap-1 rounded bg-[#F4F4F5] p-1">
            {FORMAT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ format: opt.id })}
                className={`rounded py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  styleConfig.format === opt.id
                    ? 'bg-white text-[#111113] shadow-xs'
                    : 'text-[#52525B] hover:text-[#111113]'
                }`}
              >
                {opt.example}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Edge Insets */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <div className="flex justify-between text-[11px] text-[#52525B]">
            <span>
              {styleConfig.verticalPosition === 'bottom'
                ? 'Bottom Edge Distance'
                : 'Top Edge Distance'}
            </span>
            <span className="font-mono tabular-nums">{styleConfig.offsetVerticalMm}mm</span>
          </div>
          <input
            type="range"
            min={3}
            max={24}
            step={1}
            value={styleConfig.offsetVerticalMm}
            onChange={(e) => onChange({ offsetVerticalMm: Number(e.target.value) })}
            className="mt-1 w-full accent-[#2563EB]"
          />
        </div>
        <div>
          <div className="flex justify-between text-[11px] text-[#52525B]">
            <span>Outer Edge Distance</span>
            <span className="font-mono tabular-nums">{styleConfig.offsetSideMm}mm</span>
          </div>
          <input
            type="range"
            min={3}
            max={24}
            step={1}
            value={styleConfig.offsetSideMm}
            onChange={(e) => onChange({ offsetSideMm: Number(e.target.value) })}
            className="mt-1 w-full accent-[#2563EB]"
          />
        </div>
      </div>

      {/* Typography + Computer Font Picker */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-12 gap-3">
          <div className="col-span-4">
            <label className="text-[11px] text-[#52525B]">Text Color</label>
            <input
              type="color"
              value={styleConfig.textColor}
              onChange={(e) => onChange({ textColor: e.target.value })}
              className="mt-1 h-8 w-full cursor-pointer rounded border border-[#E4E4E7]"
            />
          </div>
          <div className="col-span-8">
            <label className="text-[11px] text-[#52525B]">Font</label>
            <button
              type="button"
              onClick={() => setFontPickerOpen((v) => !v)}
              className="mt-1 flex h-8 w-full items-center justify-between gap-2 rounded border border-[#E4E4E7] bg-white px-2.5 text-left text-xs text-[#111113] hover:bg-[#FAFAFA]"
            >
              <span
                className="truncate"
                style={{
                  fontFamily: styleConfig.customFontFamily
                    ? `"${styleConfig.customFontFamily.replace(/"/g, '')}", serif`
                    : undefined,
                }}
              >
                {activeFontLabel}
              </span>
              <span className="flex items-center gap-1 shrink-0 text-[10px] text-[#52525B]">
                {syncingFont && <Loader2 className="h-3 w-3 animate-spin" />}
                {fontPickerOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </span>
            </button>
          </div>
        </div>

        {fontPickerOpen && (
          <div className="space-y-2.5 rounded-md border border-[#E4E4E7] bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {supportsLocalFontApi && !localFontsLoaded && (
                  <button
                    type="button"
                    disabled={loadingLocalFonts}
                    onClick={onLoadComputerFonts}
                    className="flex items-center gap-1.5 rounded bg-[#111113] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#27272A] disabled:opacity-50"
                  >
                    {loadingLocalFonts ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Type className="h-3 w-3" />
                    )}
                    <span>Load All Computer Fonts</span>
                  </button>
                )}
                <label className="flex cursor-pointer items-center gap-1.5 rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5]">
                  <Upload className="h-3 w-3" />
                  <span>Upload .ttf / .otf</span>
                  <input
                    type="file"
                    accept=".ttf,.otf"
                    onChange={handleManualFontUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <span className="text-[10px] text-[#71717A] tabular-nums">
                {availableFonts.length} font{availableFonts.length === 1 ? '' : 's'} available
              </span>
            </div>

            {fontNotice && (
              <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                {fontNotice}
              </div>
            )}

            {/* Built-in Editorial Defaults */}
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
              {FONT_OPTIONS.map((f) => {
                const isActive =
                  !styleConfig.customFontFamily && styleConfig.fontFamily === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      onChange({
                        fontFamily: f.id,
                        customFontFamily: undefined,
                        customFontFileId: undefined,
                      });
                      setCustomCssInput('');
                    }}
                    className={`rounded border px-2 py-1 text-[11px] transition-colors whitespace-nowrap ${
                      isActive
                        ? 'border-[#2563EB] bg-[#2563EB]/8 font-medium text-[#2563EB]'
                        : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#111113] hover:bg-[#F4F4F5]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* Search Computer & System Fonts */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#71717A]" />
              <input
                type="text"
                value={fontSearch}
                onChange={(e) => setFontSearch(e.target.value)}
                placeholder="Search computer fonts..."
                className="w-full rounded border border-[#E4E4E7] bg-[#FAFAFA] py-1.5 pl-8 pr-2.5 text-xs text-[#111113] focus:border-[#2563EB] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="max-h-44 overflow-y-auto divide-y divide-[#F4F4F5] rounded border border-[#E4E4E7]">
              {filteredFonts.length === 0 ? (
                <div className="px-3 py-3 text-center text-[11px] text-[#71717A]">
                  No matching fonts found. Click &ldquo;Load All Computer Fonts&rdquo; or type a font name below.
                </div>
              ) : (
                filteredFonts.map((choice) => {
                  const selected =
                    styleConfig.customFontFamily?.toLowerCase() ===
                      choice.family.toLowerCase() &&
                    (!choice.serverId ||
                      styleConfig.customFontFileId === choice.serverId);
                  return (
                    <button
                      key={choice.key}
                      type="button"
                      onClick={() => void handleSelectComputerFont(choice)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-[#F4F4F5] ${
                        selected ? 'bg-[#2563EB]/8 text-[#2563EB]' : 'text-[#111113]'
                      }`}
                    >
                      <span
                        className="truncate"
                        style={{ fontFamily: `"${choice.family.replace(/"/g, '')}", serif` }}
                      >
                        {choice.fullName}
                      </span>
                      <span className="shrink-0 text-[10px] text-[#71717A]">
                        {choice.source === 'uploaded'
                          ? 'Ready for PDF'
                          : choice.source === 'system'
                          ? 'System'
                          : 'Computer'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Direct Font Family Name Fallback */}
            <div className="flex items-center gap-2 pt-0.5">
              <input
                type="text"
                value={customCssInput}
                onChange={(e) => setCustomCssInput(e.target.value)}
                placeholder="Or enter installed font name (e.g. Georgia, Futura)"
                className="flex-1 rounded border border-[#E4E4E7] px-2.5 py-1 text-[11px] text-[#111113] focus:border-[#2563EB] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = customCssInput.trim();
                  if (trimmed) {
                    onChange({
                      customFontFamily: trimmed,
                      customFontFileId: undefined,
                    });
                  }
                }}
                className="rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
              >
                Use Font
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 items-center">
        <div>
          <div className="flex items-center justify-between text-[11px] text-[#52525B]">
            <span>Text Size</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={2}
                max={36}
                step={0.5}
                value={styleConfig.fontSizePt}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (!Number.isNaN(v)) {
                    onChange({ fontSizePt: Math.max(2, Math.min(36, v)) });
                  }
                }}
                className="w-12 rounded border border-[#E4E4E7] bg-white px-1 py-0.5 text-right font-mono text-[11px] text-[#111113] tabular-nums"
              />
              <span className="font-mono text-[11px]">pt</span>
            </div>
          </div>
          <input
            type="range"
            min={2.5}
            max={24}
            step={0.5}
            value={Math.min(24, Math.max(2.5, styleConfig.fontSizePt))}
            onChange={(e) => onChange({ fontSizePt: Number(e.target.value) })}
            className="mt-1 w-full accent-[#2563EB]"
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 pt-3 text-[11px] text-[#111113]">
          <input
            type="checkbox"
            checked={styleConfig.uppercase}
            onChange={(e) => onChange({ uppercase: e.target.checked })}
            className="h-3.5 w-3.5 accent-[#2563EB]"
          />
          <span>All caps lettering</span>
        </label>
      </div>

      {/* Corner Backdrop */}
      <div>
        <div className="mb-1 text-[11px] text-[#52525B]">Corner Backdrop</div>
        <div className="grid grid-cols-3 gap-1.5 rounded bg-[#F4F4F5] p-1">
          {BACKDROP_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange({ backdropMode: opt.id })}
              className={`rounded py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                styleConfig.backdropMode === opt.id
                  ? 'bg-white text-[#111113] shadow-xs'
                  : 'text-[#52525B] hover:text-[#111113]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {styleConfig.backdropMode !== 'none' && (
        <div className="grid grid-cols-2 gap-3 pt-0.5">
          <div>
            <label className="text-[11px] text-[#52525B]">Backdrop Color</label>
            <input
              type="color"
              value={styleConfig.backgroundColor}
              onChange={(e) => onChange({ backgroundColor: e.target.value })}
              className="mt-1 h-8 w-full cursor-pointer rounded border border-[#E4E4E7]"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] text-[#52525B]">
              <span>Backdrop Opacity</span>
              <span className="font-mono tabular-nums">
                {Math.round(styleConfig.backgroundOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              step={5}
              value={Math.round(styleConfig.backgroundOpacity * 100)}
              onChange={(e) =>
                onChange({ backgroundOpacity: Number(e.target.value) / 100 })
              }
              className="mt-2.5 w-full accent-[#2563EB]"
            />
          </div>
        </div>
      )}

      {/* Drop Shadow Option */}
      <div className="space-y-2.5 border-t border-[#E4E4E7]/70 pt-3">
        <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-[#111113]">
          <input
            type="checkbox"
            checked={styleConfig.shadowEnabled}
            onChange={(e) => onChange({ shadowEnabled: e.target.checked })}
            className="h-3.5 w-3.5 accent-[#2563EB]"
          />
          <span>Drop shadow (for legibility over photos)</span>
        </label>

        {styleConfig.shadowEnabled && (
          <div className="grid grid-cols-12 gap-3 items-center">
            <div className="col-span-3">
              <label className="text-[11px] text-[#52525B]">Color</label>
              <input
                type="color"
                value={styleConfig.shadowColor}
                onChange={(e) => onChange({ shadowColor: e.target.value })}
                className="mt-1 h-7 w-full cursor-pointer rounded border border-[#E4E4E7]"
              />
            </div>
            <div className="col-span-5">
              <div className="flex justify-between text-[11px] text-[#52525B]">
                <span>Strength</span>
                <span className="font-mono tabular-nums">
                  {Math.round(styleConfig.shadowOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={15}
                max={100}
                step={5}
                value={Math.round(styleConfig.shadowOpacity * 100)}
                onChange={(e) =>
                  onChange({ shadowOpacity: Number(e.target.value) / 100 })
                }
                className="mt-1.5 w-full accent-[#2563EB]"
              />
            </div>
            <div className="col-span-4">
              <div className="flex justify-between text-[11px] text-[#52525B]">
                <span>Softness</span>
                <span className="font-mono tabular-nums">{styleConfig.shadowBlurPx}px</span>
              </div>
              <input
                type="range"
                min={1}
                max={16}
                step={1}
                value={styleConfig.shadowBlurPx}
                onChange={(e) =>
                  onChange({ shadowBlurPx: Number(e.target.value) })
                }
                className="mt-1.5 w-full accent-[#2563EB]"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
