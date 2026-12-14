import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Check, Plus, Sparkles, Star } from 'lucide-react';
import type {
  BlurredBackgroundEffect,
  BookProject,
  BookSpread,
  LibraryPhoto,
} from '../types/studio';
import {
  DEFAULT_BLUR_SETTINGS,
  fitCenteredItemRect,
  getBlurredBgImgStyle,
  getDefaultItemCrop,
  getNoiseOverlayStyle,
} from '../lib/blurBackground';

interface BlurredSuggestionsViewProps {
  project: BookProject;
  photosMap: Record<string, LibraryPhoto>;
  onUpdateProject: (updated: BookProject) => void;
  onGoToPhotos: () => void;
  onGoToStudio: (spreadIndex?: number) => void;
}

type BlurFilter = 'all' | 'hero' | 'favourite';

export const BlurredSuggestionsView: React.FC<BlurredSuggestionsViewProps> = ({
  project,
  photosMap,
  onUpdateProject,
  onGoToPhotos,
  onGoToStudio,
}) => {
  const [blurAmount, setBlurAmount] = useState<number>(DEFAULT_BLUR_SETTINGS.blurAmount);
  const [filter, setFilter] = useState<BlurFilter>('all');
  const [justAddedPhotoId, setJustAddedPhotoId] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(project.selectedPhotoIds), [project.selectedPhotoIds]);

  const candidates = useMemo(() => {
    const all = Object.values(photosMap).filter((p) => p.status === 'online');
    const marked = all.filter(
      (p) => p.priority === 'hero' || p.priority === 'favourite' || p.favourite
    );
    // Keep folder + chronological order consistent with the rest of the book
    marked.sort((a, b) => {
      const fCmp = a.folderPath.localeCompare(b.folderPath);
      if (fCmp !== 0) return fCmp;
      return a.sortTimestamp.localeCompare(b.sortTimestamp);
    });
    return marked;
  }, [photosMap]);

  const heroCount = useMemo(
    () => candidates.filter((p) => p.priority === 'hero').length,
    [candidates]
  );
  const favCount = useMemo(
    () => candidates.filter((p) => p.priority !== 'hero').length,
    [candidates]
  );

  const filteredCandidates = useMemo(() => {
    if (filter === 'hero') return candidates.filter((p) => p.priority === 'hero');
    if (filter === 'favourite') return candidates.filter((p) => p.priority !== 'hero');
    return candidates;
  }, [candidates, filter]);

  const buildBlurredSpread = (photo: LibraryPhoto): BookSpread => {
    const isHero = photo.priority === 'hero';
    const kind: BookSpread['kind'] = isHero ? 'spread' : 'single-right';
    const spWMm = isHero ? project.format.widthMm * 2 : project.format.widthMm;
    const spHMm = project.format.heightMm;
    const crop = getDefaultItemCrop(project, photo.id);

    const rect = isHero
      ? fitCenteredItemRect(photo, crop, 11, 11, 78, 78, spWMm, spHMm)
      : fitCenteredItemRect(photo, crop, 13, 13, 74, 74, spWMm, spHMm);

    const blurredBackground: BlurredBackgroundEffect = {
      enabled: true,
      photoId: photo.id,
      blurAmount,
      noiseAmount: DEFAULT_BLUR_SETTINGS.noiseAmount,
      noiseScale: DEFAULT_BLUR_SETTINGS.noiseScale,
      saturation: DEFAULT_BLUR_SETTINGS.saturation,
    };

    return {
      id: `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      index: project.spreads.length,
      kind,
      title: `${photo.filename} · Blurred Background`,
      chapter: photo.folderPath || undefined,
      editorialRationale: isHero
        ? '2-page spread framed over a softly blurred duplicate background of the same photograph.'
        : 'Favourite plate framed over a softly blurred duplicate background of the same photograph.',
      manuallyEdited: true,
      blurredBackground,
      items: [
        {
          id: `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          photoId: photo.id,
          ...rect,
          zIndex: 2,
          rotationDeg: 0,
          crop,
          fullBleed: false,
        },
      ],
    };
  };

  const addBlurredSpreadToBook = (photo: LibraryPhoto, openInEditor = false) => {
    const fresh = buildBlurredSpread(photo);
    const result = [...project.spreads];
    const folderIdx = fresh.chapter
      ? result.findIndex((sp) => sp.chapter === fresh.chapter)
      : -1;
    const insertAt = folderIdx >= 0 ? folderIdx + 1 : result.length;
    result.splice(insertAt, 0, fresh);
    const nextSpreads = result.map((sp, i) => ({ ...sp, index: i }));

    const nextSelected = selectedSet.has(photo.id)
      ? project.selectedPhotoIds
      : [...project.selectedPhotoIds, photo.id];

    onUpdateProject({
      ...project,
      selectedPhotoIds: nextSelected,
      spreads: nextSpreads,
    });

    setJustAddedPhotoId(photo.id);
    window.setTimeout(() => {
      setJustAddedPhotoId((curr) => (curr === photo.id ? null : curr));
    }, 2200);

    if (openInEditor) {
      onGoToStudio(insertAt);
    }
  };

  const handleAddAllToBook = () => {
    if (filteredCandidates.length === 0) return;
    const result = [...project.spreads];
    const nextSelected = new Set(project.selectedPhotoIds);

    for (const photo of filteredCandidates) {
      nextSelected.add(photo.id);
      const fresh = buildBlurredSpread(photo);
      const folderIdx = fresh.chapter
        ? result.findIndex((sp) => sp.chapter === fresh.chapter)
        : -1;
      const insertAt = folderIdx >= 0 ? folderIdx + 1 : result.length;
      result.splice(insertAt, 0, fresh);
    }

    const nextSpreads = result.map((sp, i) => ({ ...sp, index: i }));
    onUpdateProject({
      ...project,
      selectedPhotoIds: Array.from(nextSelected),
      spreads: nextSpreads,
    });
    onGoToStudio(Math.max(0, result.length - filteredCandidates.length));
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F5] p-6 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header + Global Blur Slider */}
        <section className="rounded-lg border border-[#E4E4E7] bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#52525B]">
                <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                <span>Blurred Background Suggestions</span>
              </div>
              <h1 className="mt-1 font-serif text-2xl font-semibold text-[#111113]">
                Favourites &amp; 2-Page Spreads on Blurred Self-Backgrounds
              </h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#52525B]">
                Every photo you marked with <strong>Star</strong> (1-page plate) or <strong>Spread</strong> (2-page spread) paired with a softly blurred full-bleed version of itself behind the frame. Set your starting blur below, then fine-tune blur, noise amount, noise scale, and saturation in <strong>3. Edit Pages</strong>.
              </p>
            </div>

            {filteredCandidates.length > 0 && (
              <button
                type="button"
                onClick={handleAddAllToBook}
                className="flex items-center gap-1.5 rounded-md bg-[#111113] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add All ({filteredCandidates.length}) &amp; Edit
              </button>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#E4E4E7] pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-3 text-xs font-medium text-[#111113]">
                <span>Background Blur</span>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={1}
                  value={blurAmount}
                  onChange={(e) => setBlurAmount(Number(e.target.value))}
                  className="w-52 accent-[#2563EB]"
                />
                <span className="w-12 font-mono text-xs text-[#2563EB] tabular-nums">
                  {blurAmount}px
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `All (${candidates.length})`],
                  ['hero', `2-Page Spreads (${heroCount})`],
                  ['favourite', `Favourites (${favCount})`],
                ] as Array<[BlurFilter, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFilter(mode)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    filter === mode
                      ? 'border-[#111113] bg-[#111113] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#111113]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Empty State or Full-Width Suggestion Cards */}
        {candidates.length === 0 ? (
          <section className="rounded-lg border border-dashed border-[#D4D4D8] bg-white p-12 text-center">
            <h2 className="font-serif text-xl font-semibold text-[#111113]">
              No Starred or Spread Photos Yet
            </h2>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[#52525B]">
              In <strong>1. Photos</strong>, hover over any photograph and click <strong>Star</strong> (Favourite) or <strong>Spread</strong> (2-page spread) to see it here with a blurred background preview.
            </p>
            <button
              type="button"
              onClick={onGoToPhotos}
              className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8]"
            >
              <span>Go to 1. Photos</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </section>
        ) : (
          <div className="space-y-6">
            {filteredCandidates.map((photo) => {
              const isHero = photo.priority === 'hero';
              const spWMm = isHero ? project.format.widthMm * 2 : project.format.widthMm;
              const spHMm = project.format.heightMm;
              const spreadRatio = spWMm / Math.max(1, spHMm);
              const maxPreviewWidthPx = isHero
                ? Math.min(980, Math.round(520 * spreadRatio))
                : Math.min(440, Math.round(420 * spreadRatio));

              const crop = getDefaultItemCrop(project, photo.id);
              const rect = isHero
                ? fitCenteredItemRect(photo, crop, 11, 11, 78, 78, spWMm, spHMm)
                : fitCenteredItemRect(photo, crop, 13, 13, 74, 74, spWMm, spHMm);

              const bgEffect: BlurredBackgroundEffect = {
                enabled: true,
                photoId: photo.id,
                blurAmount,
                noiseAmount: DEFAULT_BLUR_SETTINGS.noiseAmount,
                noiseScale: DEFAULT_BLUR_SETTINGS.noiseScale,
                saturation: DEFAULT_BLUR_SETTINGS.saturation,
              };

              const wasAdded = justAddedPhotoId === photo.id;

              return (
                <div
                  key={photo.id}
                  className="w-full rounded-lg border border-[#E4E4E7] bg-white p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${
                          isHero
                            ? 'bg-[#2563EB]/10 text-[#1D4ED8]'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {isHero ? (
                          <>
                            <BookOpen className="h-3 w-3" />
                            2-Page Spread
                          </>
                        ) : (
                          <>
                            <Star className="h-3 w-3" fill="currentColor" />
                            Favourite (1-Page)
                          </>
                        )}
                      </span>
                      <span className="text-xs text-[#71717A]">
                        {photo.folderPath || 'Library Root'}
                      </span>
                      {!selectedSet.has(photo.id) && (
                        <span className="rounded bg-[#F4F4F5] px-2 py-0.5 text-[11px] text-[#52525B]">
                          Will include in book when added
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-xs text-[#52525B] tabular-nums">
                      Blur {blurAmount}px
                    </span>
                  </div>

                  {/* Full-Width Large Unsquished Spread Preview */}
                  <div className="mt-4 flex w-full items-center justify-center rounded-md border border-[#E4E4E7] bg-[#EFEFED] p-5 sm:p-8">
                    <div
                      className="relative overflow-hidden border border-black/15 shadow-lg"
                      style={{
                        backgroundColor: project.globalDesign.backgroundColor,
                        aspectRatio: `${spWMm} / ${spHMm}`,
                        width: '100%',
                        maxWidth: `${maxPreviewWidthPx}px`,
                      }}
                    >
                      {/* Blurred Twin Background */}
                      <div className="pointer-events-none absolute inset-0 overflow-hidden">
                        <img
                          src={`/api/media/thumb/${photo.id}`}
                          alt=""
                          style={getBlurredBgImgStyle(bgEffect, 0.72)}
                        />
                        {bgEffect.noiseAmount > 0 && (
                          <div
                            className="absolute inset-0"
                            style={getNoiseOverlayStyle(bgEffect, 0.72)}
                          />
                        )}
                      </div>

                      {isHero && (
                        <div className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-px bg-white/30" />
                      )}

                      {/* Sharp Centered Photo Frame */}
                      <div
                        className="absolute z-10 overflow-hidden shadow-[0_12px_32px_rgba(0,0,0,0.32)] ring-1 ring-white/25"
                        style={{
                          left: `${rect.xPct}%`,
                          top: `${rect.yPct}%`,
                          width: `${rect.wPct}%`,
                          height: `${rect.hPct}%`,
                        }}
                      >
                        <img
                          src={`/api/media/thumb/${photo.id}`}
                          alt={photo.filename}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-[#111113]">{photo.filename}</h3>
                      <p className="mt-0.5 text-xs text-[#52525B]">
                        {isHero
                          ? 'Full 2-page spread with softly blurred twin photo background.'
                          : 'Solo plate with softly blurred twin photo background.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => addBlurredSpreadToBook(photo, false)}
                        className={`flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          wasAdded
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#111113] text-white hover:bg-[#27272A]'
                        }`}
                      >
                        {wasAdded ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Added to Book
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5" />
                            {isHero ? 'Add Spread to Book' : 'Add Page to Book'}
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => addBlurredSpreadToBook(photo, true)}
                        className="flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap"
                      >
                        <span>Add &amp; Fine-Tune</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
