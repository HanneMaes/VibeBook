import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  LayoutGrid,
  Loader2,
  Plus,
} from 'lucide-react';
import type {
  BookFormat,
  BookProject,
  BookSpread,
  EditorialStyle,
  HighlightCategory,
  LayoutProposal,
  LayoutSuggestion,
  LibraryPhoto,
} from '../types/studio';

interface SequenceAiViewProps {
  project: BookProject;
  photosMap: Record<string, LibraryPhoto>;
  onUpdateProject: (updated: BookProject) => void;
  onGenerateProposal: (
    editorialStyle?: EditorialStyle,
    customDirectionNote?: string
  ) => Promise<{ proposal: LayoutProposal; suggestions: LayoutSuggestion[]; project: BookProject }>;
  onGoToStudio: () => void;
}

const FORMAT_PRESETS: Array<BookFormat> = [
  {
    presetName: 'Editorial Portrait (210 × 270 mm)',
    widthMm: 210,
    heightMm: 270,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 18,
  },
  {
    presetName: 'Landscape Editorial (280 × 210 mm)',
    widthMm: 280,
    heightMm: 210,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 18,
  },
  {
    presetName: 'Gallery Square (240 × 240 mm)',
    widthMm: 240,
    heightMm: 240,
    orientation: 'square',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 20,
  },
  {
    presetName: 'A4 Classic Portrait (210 × 297 mm)',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 18,
  },
];

const CATEGORY_META: Record<
  HighlightCategory,
  { label: string; shortLabel: string }
> = {
  experimental: {
    label: 'Experimental',
    shortLabel: 'Experimental',
  },
  asymmetrical: {
    label: 'Asymmetrical',
    shortLabel: 'Asymmetrical',
  },
  'color-relationships': {
    label: 'Colour Relationships',
    shortLabel: 'Colour',
  },
  contrasting: {
    label: 'Contrasting Pictures',
    shortLabel: 'Contrasting',
  },
  collage: {
    label: 'Collage (Lots of Small Pictures)',
    shortLabel: 'Collage Grid',
  },
  'double-page-spread': {
    label: 'Double-Page Spreads',
    shortLabel: 'Double Spread',
  },
};

export const SequenceAiView: React.FC<SequenceAiViewProps> = ({
  project,
  photosMap,
  onUpdateProject,
  onGenerateProposal,
  onGoToStudio,
}) => {
  const [customNote, setCustomNote] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingApply, setPendingApply] = useState<BookSpread[] | null>(null);
  const [selectedSugIds, setSelectedSugIds] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<'all' | HighlightCategory>('all');
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  const selectedOnlineCount = project.selectedPhotoIds.filter(
    (id) => photosMap[id]?.status === 'online'
  ).length;
  const effectiveCount =
    selectedOnlineCount > 0
      ? selectedOnlineCount
      : Object.values(photosMap).filter((p) => p.status === 'online').length;

  const baseProposal = project.proposals[0] || null;
  const suggestions = project.suggestions || [];
  const manualSpreads = project.spreads.filter((sp) => sp.manuallyEdited || sp.locked);

  const filteredSuggestions = useMemo(() => {
    if (categoryFilter === 'all') return suggestions;
    return suggestions.filter((s) => s.category === categoryFilter);
  }, [suggestions, categoryFilter]);

  const availableCategories = useMemo(() => {
    const counts = new Map<HighlightCategory, number>();
    for (const s of suggestions) {
      counts.set(s.category, (counts.get(s.category) || 0) + 1);
    }
    return counts;
  }, [suggestions]);

  const cloneSpreadFresh = (sp: BookSpread, index: number): BookSpread => {
    const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    return {
      ...sp,
      id: `sp_${uid}`,
      index,
      items: sp.items.map((it, idx) => ({
        ...it,
        id: `it_${uid}_${idx}`,
      })),
    };
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const res = await onGenerateProposal('chronological', customNote.trim() || undefined);
      setSelectedSugIds([]);
      // If current project has no real spreads yet (default empty placeholder), apply automatically
      const hasPlacedItems = project.spreads.some((sp) => sp.items.length > 0);
      if (!hasPlacedItems && res.proposal.spreads.length > 0) {
        onUpdateProject({
          ...res.project,
          spreads: res.proposal.spreads.map((sp, i) => ({ ...sp, index: i })),
        });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const toggleSuggestion = (id: string) => {
    setSelectedSugIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const buildComposedSpreads = (includeSelectedSuggestions: boolean): BookSpread[] => {
    const base = (baseProposal?.spreads || project.spreads).map((sp, i) =>
      cloneSpreadFresh(sp, i)
    );
    if (!includeSelectedSuggestions || selectedSugIds.length === 0) {
      return base;
    }

    const picked = suggestions.filter((s) => selectedSugIds.includes(s.id));
    const result = [...base];

    for (const sug of picked) {
      const fresh = cloneSpreadFresh(sug.spread, result.length);
      // Place suggestion right inside its matching folder chapter if possible
      const folderIdx = sug.anchorFolder
        ? result.findIndex((sp) => sp.chapter === sug.anchorFolder)
        : -1;
      if (folderIdx >= 0) {
        result.splice(folderIdx + 1, 0, fresh);
      } else {
        result.push(fresh);
      }
    }

    return result.map((sp, i) => ({ ...sp, index: i }));
  };

  const applySpreadsToBook = (nextSpreads: BookSpread[], preserveManual: boolean) => {
    let finalSpreads = nextSpreads.map((sp, i) => ({ ...sp, index: i }));
    if (preserveManual && manualSpreads.length > 0) {
      const preserved = manualSpreads.map((m) => ({ ...m }));
      const maxLen = Math.max(finalSpreads.length, ...preserved.map((p) => p.index + 1));
      const merged: BookSpread[] = [];
      for (let i = 0; i < maxLen; i++) {
        const manualAtIdx = preserved.find((m) => m.index === i);
        if (manualAtIdx) merged.push(manualAtIdx);
        else if (finalSpreads[i]) merged.push(finalSpreads[i]);
      }
      finalSpreads = merged.map((sp, i) => ({ ...sp, index: i }));
    }

    onUpdateProject({
      ...project,
      spreads: finalSpreads,
    });
    setPendingApply(null);
    onGoToStudio();
  };

  const handleRequestApply = (includeSelectedSuggestions: boolean) => {
    const nextSpreads = buildComposedSpreads(includeSelectedSuggestions);
    if (manualSpreads.length > 0) {
      setPendingApply(nextSpreads);
    } else {
      applySpreadsToBook(nextSpreads, false);
    }
  };

  const addSuggestionToBook = (sug: LayoutSuggestion) => {
    const fresh = cloneSpreadFresh(sug.spread, project.spreads.length);
    const nextSpreads = [...project.spreads, fresh].map((s, i) => ({ ...s, index: i }));
    onUpdateProject({ ...project, spreads: nextSpreads });
    setJustAddedId(sug.id);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === sug.id ? null : curr));
    }, 1500);
  };

  const appendSelectedSuggestionsToCurrentBook = () => {
    const picked = suggestions.filter((s) => selectedSugIds.includes(s.id));
    if (picked.length === 0) return;
    const appended = picked.map((s, i) =>
      cloneSpreadFresh(s.spread, project.spreads.length + i)
    );
    const nextSpreads = [...project.spreads, ...appended].map((s, i) => ({
      ...s,
      index: i,
    }));
    onUpdateProject({ ...project, spreads: nextSpreads });
    setSelectedSugIds([]);
    onGoToStudio();
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F5] p-8">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Header Row */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E4E7] pb-6">
          <div>
            <h1 className="font-serif text-3xl font-semibold text-[#111113]">
              Book Sequencing &amp; Best Layout Suggestions
            </h1>
            <p className="mt-1 text-sm text-[#52525B]">
              Arrange your book chronologically while keeping folders separate, then choose only the strongest creative spread suggestions to include.
            </p>
          </div>
          <div className="text-right text-xs text-[#52525B] tabular-nums">
            <span className="font-medium text-[#111113]">{effectiveCount} photographs</span> ready
            <span aria-hidden="true"> · </span>
            <span>{project.spreads.length} spreads in book</span>
          </div>
        </div>

        {/* Two-column Configuration: Format & Design Guidance */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Book Format */}
          <div className="rounded-lg border border-[#E4E4E7] bg-white p-6 lg:col-span-5">
            <h2 className="font-serif text-xl font-semibold text-[#111113]">
              Book Format &amp; Trim Dimensions
            </h2>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-[#52525B]">Preset Format</label>
              <select
                value={project.format.presetName}
                onChange={(e) => {
                  const found = FORMAT_PRESETS.find((p) => p.presetName === e.target.value);
                  if (found) {
                    onUpdateProject({ ...project, format: { ...found } });
                  }
                }}
                className="w-full rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-sm text-[#111113] focus:border-[#2563EB] focus:outline-none"
              >
                {FORMAT_PRESETS.map((p) => (
                  <option key={p.presetName} value={p.presetName}>
                    {p.presetName}
                  </option>
                ))}
                <option value="Custom">Custom Dimensions</option>
              </select>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-xs text-[#52525B]">Width (mm)</label>
                  <input
                    type="number"
                    min={80}
                    max={600}
                    value={project.format.widthMm}
                    onChange={(e) => {
                      const w = Number(e.target.value) || 210;
                      const h = project.format.heightMm;
                      onUpdateProject({
                        ...project,
                        format: {
                          ...project.format,
                          presetName: 'Custom',
                          widthMm: w,
                          orientation: w > h ? 'landscape' : w < h ? 'portrait' : 'square',
                        },
                      });
                    }}
                    className="mt-1 w-full rounded-md border border-[#E4E4E7] px-3 py-1.5 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#52525B]">Height (mm)</label>
                  <input
                    type="number"
                    min={80}
                    max={600}
                    value={project.format.heightMm}
                    onChange={(e) => {
                      const h = Number(e.target.value) || 270;
                      const w = project.format.widthMm;
                      onUpdateProject({
                        ...project,
                        format: {
                          ...project.format,
                          presetName: 'Custom',
                          heightMm: h,
                          orientation: w > h ? 'landscape' : w < h ? 'portrait' : 'square',
                        },
                      });
                    }}
                    className="mt-1 w-full rounded-md border border-[#E4E4E7] px-3 py-1.5 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#52525B]">Bleed (mm)</label>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    step={0.5}
                    value={project.format.bleedMm}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        format: { ...project.format, bleedMm: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full rounded-md border border-[#E4E4E7] px-3 py-1.5 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#52525B]">Safe Margin (mm)</label>
                  <input
                    type="number"
                    min={3}
                    max={40}
                    value={project.format.safeMarginMm}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        format: { ...project.format, safeMarginMm: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full rounded-md border border-[#E4E4E7] px-3 py-1.5 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Design Rules */}
          <div className="rounded-lg border border-[#E4E4E7] bg-white p-6 lg:col-span-7">
            <h2 className="font-serif text-xl font-semibold text-[#111113]">
              Chronological Book Rules
            </h2>
            <p className="mt-0.5 text-xs text-[#52525B]">
              Photos stay separated by folder and ordered chronologically. Favourites receive their own solo page (paired without blank pages); Spreads-marked photos fill full 2-page spreads.
            </p>
            <textarea
              rows={2}
              value={project.designGuidance.prompt}
              onChange={(e) =>
                onUpdateProject({
                  ...project,
                  designGuidance: { ...project.designGuidance, prompt: e.target.value },
                })
              }
              className="mt-3 w-full rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-3 text-sm leading-relaxed text-[#111113] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />

            <div className="mt-4">
              <label className="block text-xs text-[#52525B]">
                Max Photos per Page ({project.designGuidance.maxPhotosPerPage})
              </label>
              <input
                type="range"
                min={1}
                max={6}
                value={project.designGuidance.maxPhotosPerPage}
                onChange={(e) =>
                  onUpdateProject({
                    ...project,
                    designGuidance: {
                      ...project.designGuidance,
                      maxPhotosPerPage: Number(e.target.value),
                    },
                  })
                }
                className="mt-1.5 w-64 accent-[#2563EB]"
              />
            </div>

            <div className="mt-4 flex flex-wrap gap-4 border-t border-[#E4E4E7] pt-4 text-xs">
              {(
                [
                  ['preferSinglePhotoPages', 'Favour single-photo pages'],
                  ['allowDoublePageSpreads', 'Allow double-page spreads'],
                  ['allowFullBleed', 'Allow full-bleed edges'],
                  ['allowAsymmetry', 'Use asymmetrical compositions'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-2 text-[#111113]">
                  <input
                    type="checkbox"
                    checked={project.designGuidance[key]}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        designGuidance: {
                          ...project.designGuidance,
                          [key]: e.target.checked,
                        },
                      })
                    }
                    className="h-4 w-4 rounded border-[#D4D4D8] accent-[#2563EB]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Single Chronological + Curated Suggestions Action */}
        <div className="rounded-lg border border-[#E4E4E7] bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-[#111113]">
                Chronological Layout &amp; Best Suggestions
              </h2>
              <p className="mt-0.5 text-xs text-[#52525B]">
                Builds one clean chronological book keeping every folder separate, plus finds only the strongest optional spread ideas to add.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={generating || effectiveCount === 0}
                onClick={handleGenerate}
                className="flex items-center gap-2 rounded-md bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing &amp; Sequencing...
                  </>
                ) : (
                  <>
                    <LayoutGrid className="h-4 w-4" />
                    Arrange Book &amp; Find Best Suggestions
                  </>
                )}
              </button>
              {baseProposal && (
                <button
                  type="button"
                  onClick={() => handleRequestApply(true)}
                  className="flex items-center gap-1.5 rounded-md bg-[#111113] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#27272A] whitespace-nowrap shrink-0"
                >
                  <Check className="h-4 w-4" />
                  {selectedSugIds.length > 0
                    ? `Apply Book + ${selectedSugIds.length} Selected`
                    : 'Apply Chronological Book'}
                </button>
              )}
            </div>
          </div>

          <div className="mt-4">
            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Optional note for this book layout..."
              className="w-full rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2 text-sm text-[#111113] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>

          {baseProposal && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5 text-xs text-[#52525B]">
              <span>
                <span className="font-semibold text-[#111113]">
                  Ready: {baseProposal.spreads.length} chronological spreads
                </span>{' '}
                (folders kept separated, zero blank facing pages)
              </span>
              <button
                type="button"
                onClick={onGoToStudio}
                className="font-medium text-[#2563EB] hover:underline"
              >
                Open in Studio →
              </button>
            </div>
          )}

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Curated Best Creative Suggestions */}
        {suggestions.length > 0 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#111113]">
                  Best Suggestions to Include ({suggestions.length})
                </h3>
                <p className="text-xs text-[#52525B]">
                  Only the strongest matches from your photos are shown. Check the ones you want and add them to your book.
                </p>
              </div>

              {selectedSugIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#2563EB]/30 bg-white px-3 py-2 text-xs shadow-xs">
                  <span className="font-medium text-[#111113] tabular-nums">
                    {selectedSugIds.length} selected
                  </span>
                  <button
                    type="button"
                    onClick={appendSelectedSuggestionsToCurrentBook}
                    className="rounded bg-[#111113] px-3 py-1 font-medium text-white hover:bg-[#27272A]"
                  >
                    Add Selected to Book
                  </button>
                  {baseProposal && (
                    <button
                      type="button"
                      onClick={() => handleRequestApply(true)}
                      className="rounded bg-[#2563EB] px-3 py-1 font-medium text-white hover:bg-[#1D4ED8]"
                    >
                      Rebuild Chronological Book + Selected
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedSugIds([])}
                    className="px-2 py-1 text-[#52525B] hover:text-[#111113]"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {/* Category Filter Chips */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  categoryFilter === 'all'
                    ? 'border-[#111113] bg-[#111113] text-white'
                    : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#111113]'
                }`}
              >
                All Best ({suggestions.length})
              </button>
              {(Object.keys(CATEGORY_META) as HighlightCategory[]).map((cat) => {
                const count = availableCategories.get(cat) || 0;
                if (count === 0) return null;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                      categoryFilter === cat
                        ? 'border-[#111113] bg-[#111113] text-white'
                        : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#111113]'
                    }`}
                  >
                    {CATEGORY_META[cat].label} ({count})
                  </button>
                );
              })}
            </div>

            {/* Curated Suggestion Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredSuggestions.map((sug) => {
                const isSelected = selectedSugIds.includes(sug.id);
                const wasAdded = justAddedId === sug.id;
                const sp = sug.spread;
                return (
                  <div
                    key={sug.id}
                    onClick={() => toggleSuggestion(sug.id)}
                    className={`flex cursor-pointer flex-col justify-between rounded-lg border bg-white p-4 transition-colors ${
                      isSelected
                        ? 'border-[#2563EB] ring-1 ring-[#2563EB]'
                        : 'border-[#E4E4E7] hover:border-[#A1A1AA]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-[#F4F4F5] px-2 py-0.5 text-[10px] font-semibold text-[#111113]">
                          {CATEGORY_META[sug.category].label}
                        </span>
                        <span className="font-mono text-[11px] font-medium text-[#2563EB] tabular-nums">
                          {sug.score}% match
                        </span>
                      </div>

                      {/* Unstretched Spread Miniature */}
                      <div className="mt-3 flex items-center justify-center rounded border border-[#E4E4E7] bg-[#F6F6F5] p-3">
                        <div
                          className="relative overflow-hidden border border-black/10 shadow-xs"
                          style={{
                            backgroundColor:
                              sp.spreadOverrides?.backgroundColor ||
                              project.globalDesign.backgroundColor,
                            aspectRatio:
                              sp.kind === 'spread'
                                ? `${(project.format.widthMm * 2) / project.format.heightMm}`
                                : `${project.format.widthMm / project.format.heightMm}`,
                            height: '110px',
                          }}
                        >
                          {sp.kind === 'spread' && (
                            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-black/15" />
                          )}
                          {sp.items.map((item) => (
                            <div
                              key={item.id}
                              className="absolute overflow-hidden"
                              style={{
                                left: `${item.xPct}%`,
                                top: `${item.yPct}%`,
                                width: `${item.wPct}%`,
                                height: `${item.hPct}%`,
                              }}
                            >
                              <img
                                src={`/api/media/thumb/${item.photoId}`}
                                alt=""
                                className={`h-full w-full ${
                                  item.fullBleed ? 'object-cover' : 'object-contain'
                                }`}
                              />
                            </div>
                          ))}
                        </div>
                      </div>

                      <h4 className="mt-3 text-sm font-semibold text-[#111113]">
                        {sug.title}
                      </h4>
                      <p className="mt-1 text-xs leading-relaxed text-[#52525B]">
                        {sug.reason}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-[#F4F4F5] pt-3">
                      <label
                        className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#111113]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSuggestion(sug.id)}
                          className="h-3.5 w-3.5 accent-[#2563EB]"
                        />
                        <span>Include</span>
                      </label>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          addSuggestionToBook(sug);
                        }}
                        className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          wasAdded
                            ? 'bg-emerald-600 text-white'
                            : 'border border-[#E4E4E7] bg-[#FAFAFA] text-[#111113] hover:bg-[#111113] hover:text-white'
                        }`}
                      >
                        {wasAdded ? (
                          <>
                            <Check className="h-3 w-3" />
                            Added
                          </>
                        ) : (
                          <>
                            <Plus className="h-3 w-3" />
                            Add Spread
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Manual Edit Protection Modal */}
      {pendingApply && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-lg border border-[#E4E4E7] bg-white p-6 shadow-xl">
            <h3 className="font-serif text-xl font-semibold text-[#111113]">
              Preserve Your Manual Edits?
            </h3>
            <p className="mt-2 text-sm text-[#52525B]">
              You have {manualSpreads.length} manually adjusted or locked spread(s). Choose how to apply the new chronological layout:
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingApply(null)}
                className="rounded-md border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => applySpreadsToBook(pendingApply, false)}
                className="rounded-md border border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-100"
              >
                Overwrite All Spreads
              </button>
              <button
                type="button"
                onClick={() => applySpreadsToBook(pendingApply, true)}
                className="rounded-md bg-[#111113] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A]"
              >
                Preserve Manual Spreads
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
