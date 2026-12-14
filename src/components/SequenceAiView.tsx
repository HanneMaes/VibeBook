import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  Loader2,
  Plus,
  Sparkles,
  X,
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
import { getThumbUrl } from '../lib/mediaUrl';
import {
  DEFAULT_BLUR_SETTINGS,
  getBlurredBgImgStyle,
  getNoiseOverlayStyle,
} from '../lib/blurBackground';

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

const FORMAT_PRESETS: Array<BookFormat & { group: 'Portrait' | 'Landscape' | 'Square' }> = [
  // Portrait
  {
    group: 'Portrait',
    presetName: 'A5 Classic Portrait (148 × 210 mm)',
    widthMm: 148,
    heightMm: 210,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 10,
    defaultMarginMm: 14,
  },
  {
    group: 'Portrait',
    presetName: 'European Quarto (170 × 240 mm)',
    widthMm: 170,
    heightMm: 240,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 10,
    defaultMarginMm: 15,
  },
  {
    group: 'Portrait',
    presetName: 'Folio Monograph (200 × 270 mm)',
    widthMm: 200,
    heightMm: 270,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 18,
  },
  {
    group: 'Portrait',
    presetName: 'Editorial Portrait (210 × 270 mm)',
    widthMm: 210,
    heightMm: 270,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 18,
  },
  {
    group: 'Portrait',
    presetName: 'A4 Classic Portrait (210 × 297 mm)',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 18,
  },
  {
    group: 'Portrait',
    presetName: 'Large European Portrait (240 × 300 mm)',
    widthMm: 240,
    heightMm: 300,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 20,
  },
  {
    group: 'Portrait',
    presetName: 'XXL Exhibition Portrait (280 × 360 mm)',
    widthMm: 280,
    heightMm: 360,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 14,
    defaultMarginMm: 22,
  },
  {
    group: 'Portrait',
    presetName: 'A3 Exhibition Portrait (297 × 420 mm)',
    widthMm: 297,
    heightMm: 420,
    orientation: 'portrait',
    bleedMm: 3,
    safeMarginMm: 14,
    defaultMarginMm: 22,
  },
  // Landscape
  {
    group: 'Landscape',
    presetName: 'A5 Compact Landscape (210 × 148 mm)',
    widthMm: 210,
    heightMm: 148,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 10,
    defaultMarginMm: 14,
  },
  {
    group: 'Landscape',
    presetName: 'Classic European Landscape (240 × 190 mm)',
    widthMm: 240,
    heightMm: 190,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 16,
  },
  {
    group: 'Landscape',
    presetName: 'Landscape Editorial (280 × 210 mm)',
    widthMm: 280,
    heightMm: 210,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 18,
  },
  {
    group: 'Landscape',
    presetName: 'A4 Panoramic Landscape (297 × 210 mm)',
    widthMm: 297,
    heightMm: 210,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 18,
  },
  {
    group: 'Landscape',
    presetName: 'Coffee Table Landscape (300 × 240 mm)',
    widthMm: 300,
    heightMm: 240,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 20,
  },
  {
    group: 'Landscape',
    presetName: 'Large Folio Landscape (340 × 270 mm)',
    widthMm: 340,
    heightMm: 270,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 14,
    defaultMarginMm: 20,
  },
  {
    group: 'Landscape',
    presetName: 'XXL Panoramic Landscape (380 × 290 mm)',
    widthMm: 380,
    heightMm: 290,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 14,
    defaultMarginMm: 22,
  },
  {
    group: 'Landscape',
    presetName: 'A3 Exhibition Landscape (420 × 297 mm)',
    widthMm: 420,
    heightMm: 297,
    orientation: 'landscape',
    bleedMm: 3,
    safeMarginMm: 14,
    defaultMarginMm: 22,
  },
  // Square
  {
    group: 'Square',
    presetName: 'Compact Square (200 × 200 mm)',
    widthMm: 200,
    heightMm: 200,
    orientation: 'square',
    bleedMm: 3,
    safeMarginMm: 10,
    defaultMarginMm: 16,
  },
  {
    group: 'Square',
    presetName: 'Gallery Square (240 × 240 mm)',
    widthMm: 240,
    heightMm: 240,
    orientation: 'square',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 20,
  },
  {
    group: 'Square',
    presetName: 'Classic Square (280 × 280 mm)',
    widthMm: 280,
    heightMm: 280,
    orientation: 'square',
    bleedMm: 3,
    safeMarginMm: 12,
    defaultMarginMm: 20,
  },
  {
    group: 'Square',
    presetName: 'Large Collector Square (300 × 300 mm)',
    widthMm: 300,
    heightMm: 300,
    orientation: 'square',
    bleedMm: 3,
    safeMarginMm: 14,
    defaultMarginMm: 22,
  },
];

const CATEGORY_META: Record<
  HighlightCategory,
  { label: string; shortLabel: string }
> = {
  'full-bleed-double': {
    label: 'Full-Bleed Double Pages',
    shortLabel: 'Full Bleed Double',
  },
  'full-bleed-single': {
    label: 'Full-Bleed Single Pages',
    shortLabel: 'Full Bleed Single',
  },
  'double-page-spread': {
    label: 'Spreads (2-Page)',
    shortLabel: 'Spreads',
  },
  'panoramic-crop': {
    label: 'Extreme Crops & Panoramas',
    shortLabel: 'Panoramas',
  },
  'blurred-background': {
    label: 'Blurred Backgrounds',
    shortLabel: 'Blurred Bg',
  },
  'tinted-background': {
    label: 'Color-Matched Page Backgrounds',
    shortLabel: 'Page Colors',
  },
  'colored-border': {
    label: 'Image-Matched Photo Borders',
    shortLabel: 'Photo Borders',
  },
  'color-relationships': {
    label: 'Colour Relationships',
    shortLabel: 'Colour',
  },
  contrasting: {
    label: 'Contrasting Pictures',
    shortLabel: 'Contrasting',
  },
  asymmetrical: {
    label: 'Asymmetrical',
    shortLabel: 'Asymmetrical',
  },
  collage: {
    label: 'Collage (Lots of Small Pictures)',
    shortLabel: 'Collage Grid',
  },
  experimental: {
    label: 'Experimental',
    shortLabel: 'Experimental',
  },
};

function computeSuggestionCropStyle(
  photo: LibraryPhoto | undefined,
  crop: BookProject['spreads'][number]['items'][number]['crop'] | undefined,
  frameWPct: number,
  frameHPct: number,
  spreadWMm: number,
  spreadHMm: number
): React.CSSProperties | undefined {
  if (!photo || !crop) return undefined;
  const cx = Math.max(0, Math.min(0.99, crop.x ?? 0));
  const cy = Math.max(0, Math.min(0.99, crop.y ?? 0));
  const cw = Math.max(0.01, Math.min(1 - cx, crop.width ?? 1));
  const ch = Math.max(0.01, Math.min(1 - cy, crop.height ?? 1));
  const scale = Math.max(1, crop.scale || 1);

  if (cx === 0 && cy === 0 && cw === 1 && ch === 1 && scale === 1 && !crop.rotation) {
    return undefined;
  }

  const framePhysW = Math.max(0.1, (frameWPct / 100) * spreadWMm);
  const framePhysH = Math.max(0.1, (frameHPct / 100) * spreadHMm);
  const frameRatio = framePhysW / framePhysH;
  const cropRatio = (photo.width * cw) / Math.max(1, photo.height * ch);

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

  return {
    position: 'absolute',
    left: `${50 - cropCenterX * imgW}%`,
    top: `${50 - cropCenterY * imgH}%`,
    width: `${imgW}%`,
    height: `${imgH}%`,
    maxWidth: 'none',
    maxHeight: 'none',
    objectFit: 'cover',
    transform: crop.rotation ? `rotate(${crop.rotation}deg)` : undefined,
    transformOrigin: 'center center',
  };
}

export const SequenceAiView: React.FC<SequenceAiViewProps> = ({
  project,
  photosMap,
  onUpdateProject,
  onGenerateProposal,
  onGoToStudio,
}) => {
  const [customNote, setCustomNote] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [generating, setGenerating] = useState<'book' | 'suggestions' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingApply, setPendingApply] = useState<{
    spreads: BookSpread[];
    baseProject: BookProject;
  } | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | HighlightCategory>('all');
  const [perSuggestionBlur, setPerSuggestionBlur] = useState<Record<string, boolean>>({});
  const [perSuggestionColoredBg, setPerSuggestionColoredBg] = useState<Record<string, boolean>>({});
  const [perSuggestionColorOverrides, setPerSuggestionColorOverrides] = useState<
    Record<string, { spreadBg?: string; leftBg?: string; rightBg?: string }>
  >({});
  const [blurSliderPx, setBlurSliderPx] = useState<number>(DEFAULT_BLUR_SETTINGS.blurAmount);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [confirmDuplicateSugId, setConfirmDuplicateSugId] = useState<string | null>(null);
  const [lastBuiltInfo, setLastBuiltInfo] = useState<{
    mode: 'book' | 'suggestions';
    count: number;
  } | null>(null);

  const selectedOnlineCount = project.selectedPhotoIds.filter(
    (id) => photosMap[id]?.status === 'online'
  ).length;
  const effectiveCount =
    selectedOnlineCount > 0
      ? selectedOnlineCount
      : Object.values(photosMap).filter((p) => p.status === 'online').length;

  const suggestions = useMemo(
    () => (project.suggestions || []).filter((s) => s.category !== 'blurred-background'),
    [project.suggestions]
  );

  const isManuallyAddedSpread = (sp: BookSpread): boolean =>
    Boolean(sp.sourceSuggestionId) || (Boolean(sp.manuallyEdited) && sp.items.length > 0);

  const manualSpreads = project.spreads.filter((sp) => sp.manuallyEdited || sp.locked);

  const autoGeneratedNonEmptyCount = useMemo(
    () =>
      project.spreads.filter(
        (sp) =>
          !sp.sourceSuggestionId &&
          !sp.manuallyEdited &&
          !sp.locked &&
          sp.items.length > 0
      ).length,
    [project.spreads]
  );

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

  // Only track spreads the user manually added (selected suggestions or manually edited spreads in Step 3)
  const manuallyAddedSpreads = useMemo(
    () =>
      project.spreads
        .map((sp, idx) => ({ sp, idx }))
        .filter(({ sp }) => isManuallyAddedSpread(sp)),
    [project.spreads]
  );

  const selectedSuggestionIds = useMemo(
    () =>
      new Set(
        manuallyAddedSpreads
          .map(({ sp }) => sp.sourceSuggestionId)
          .filter((id): id is string => Boolean(id))
      ),
    [manuallyAddedSpreads]
  );

  const photosFromManualSpreads = useMemo(() => {
    const map = new Map<
      string,
      Array<{ spreadId: string; sugId?: string; title: string; spreadIndex: number }>
    >();
    for (const { sp, idx } of manuallyAddedSpreads) {
      const sugId = sp.sourceSuggestionId;
      const title = sugId
        ? suggestions.find((s) => s.id === sugId)?.title || sp.title || 'Selected suggestion'
        : `${sp.title || `Spread ${idx + 1}`} (manually edited)`;
      for (const it of sp.items) {
        const list = map.get(it.photoId) || [];
        if (!list.some((x) => x.spreadId === sp.id)) {
          list.push({ spreadId: sp.id, sugId, title, spreadIndex: idx });
        }
        map.set(it.photoId, list);
      }
    }
    return map;
  }, [manuallyAddedSpreads, suggestions]);

  const overlappingSuggestionCount = useMemo(() => {
    let count = 0;
    for (const sug of suggestions) {
      const hasOverlap = sug.spread.items.some((it) =>
        (photosFromManualSpreads.get(it.photoId) || []).some(
          (src) => src.sugId !== sug.id
        )
      );
      if (hasOverlap) count++;
    }
    return count;
  }, [suggestions, photosFromManualSpreads]);

  const canApplySoloBlurredBg = (sug: LayoutSuggestion): boolean => {
    if (sug.spread.items.length !== 1) return false;
    if (sug.category === 'tinted-background') return false;
    const item = sug.spread.items[0];
    return !(item.fullBleed && item.wPct >= 99 && item.hPct >= 99);
  };

  const isSuggestionBlurOn = (sug: LayoutSuggestion): boolean => {
    if (!canApplySoloBlurredBg(sug)) return false;
    return perSuggestionBlur[sug.id] ?? true;
  };

  const toggleSuggestionBlur = (sugId: string) => {
    setPerSuggestionBlur((prev) => ({
      ...prev,
      [sugId]: !(prev[sugId] ?? true),
    }));
  };

  const hasColoredPageBg = (sug: LayoutSuggestion): boolean =>
    Boolean(
      sug.spread.leftPageOverrides?.backgroundColor ||
        sug.spread.rightPageOverrides?.backgroundColor ||
        sug.spread.spreadOverrides?.backgroundColor
    );

  const isSuggestionColoredBgOn = (sug: LayoutSuggestion): boolean => {
    if (!hasColoredPageBg(sug)) return false;
    return perSuggestionColoredBg[sug.id] ?? true;
  };

  const toggleSuggestionColoredBg = (sugId: string) => {
    setPerSuggestionColoredBg((prev) => ({
      ...prev,
      [sugId]: !(prev[sugId] ?? true),
    }));
  };

  const uniqueHexes = (list: Array<string | undefined>): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of list) {
      if (!raw) continue;
      const norm = raw.trim().toUpperCase();
      if (!norm.startsWith('#') || seen.has(norm)) continue;
      seen.add(norm);
      out.push(norm);
    }
    return out;
  };

  const getExtractedColorGroups = (
    sug: LayoutSuggestion
  ): Array<{
    key: 'left' | 'right' | 'spread' | 'single';
    label: string;
    activeHex: string | undefined;
    colors: string[];
  }> => {
    if (!hasColoredPageBg(sug)) return [];
    const baseSp = sug.spread;
    const isSpread = baseSp.kind === 'spread';
    const hasBothSides = Boolean(
      isSpread &&
        baseSp.leftPageOverrides?.backgroundColor &&
        baseSp.rightPageOverrides?.backgroundColor
    );

    const ov = perSuggestionColorOverrides[sug.id];

    if (hasBothSides) {
      const leftItems = baseSp.items.filter((it) => it.xPct + it.wPct / 2 < 50);
      const rightItems = baseSp.items.filter((it) => it.xPct + it.wPct / 2 >= 50);
      const allItemColors = baseSp.items.flatMap(
        (it) => photosMap[it.photoId]?.dominantColors || []
      );
      const leftColors = uniqueHexes([
        baseSp.leftPageOverrides?.backgroundColor,
        ...leftItems.flatMap((it) => photosMap[it.photoId]?.dominantColors || []),
        ...(leftItems.length === 0 ? allItemColors : []),
      ]);
      const rightColors = uniqueHexes([
        baseSp.rightPageOverrides?.backgroundColor,
        ...rightItems.flatMap((it) => photosMap[it.photoId]?.dominantColors || []),
        ...(rightItems.length === 0 ? allItemColors : []),
      ]);
      return [
        {
          key: 'left',
          label: 'Left Page Colors',
          activeHex: (
            ov?.leftBg ?? baseSp.leftPageOverrides?.backgroundColor
          )?.toUpperCase(),
          colors: leftColors,
        },
        {
          key: 'right',
          label: 'Right Page Colors',
          activeHex: (
            ov?.rightBg ?? baseSp.rightPageOverrides?.backgroundColor
          )?.toUpperCase(),
          colors: rightColors,
        },
      ];
    }

    // Split spread (one full-bleed side + one colored side) or single-page/full-spread ground
    const orderedItems = [...baseSp.items].sort((a, b) =>
      a.fullBleed === b.fullBleed ? a.zIndex - b.zIndex : a.fullBleed ? -1 : 1
    );
    const extracted = orderedItems.flatMap(
      (it) => photosMap[it.photoId]?.dominantColors || []
    );

    let key: 'left' | 'right' | 'spread' | 'single' = 'spread';
    let label = 'Page Colors';
    let defaultHex = baseSp.spreadOverrides?.backgroundColor;
    let activeHex = ov?.spreadBg ?? defaultHex;

    if (!isSpread) {
      key = 'single';
      label = 'Page Colors';
      defaultHex =
        baseSp.rightPageOverrides?.backgroundColor ||
        baseSp.leftPageOverrides?.backgroundColor ||
        baseSp.spreadOverrides?.backgroundColor;
      activeHex = ov?.rightBg ?? ov?.leftBg ?? ov?.spreadBg ?? defaultHex;
    } else if (baseSp.leftPageOverrides?.backgroundColor && !baseSp.rightPageOverrides?.backgroundColor) {
      key = 'left';
      label = 'Colored Side (Left)';
      defaultHex =
        baseSp.leftPageOverrides.backgroundColor || baseSp.spreadOverrides?.backgroundColor;
      activeHex = ov?.leftBg ?? ov?.spreadBg ?? defaultHex;
    } else if (baseSp.rightPageOverrides?.backgroundColor && !baseSp.leftPageOverrides?.backgroundColor) {
      key = 'right';
      label = 'Colored Side (Right)';
      defaultHex =
        baseSp.rightPageOverrides.backgroundColor || baseSp.spreadOverrides?.backgroundColor;
      activeHex = ov?.rightBg ?? ov?.spreadBg ?? defaultHex;
    }

    return [
      {
        key,
        label,
        activeHex: activeHex?.toUpperCase(),
        colors: uniqueHexes([defaultHex, ...extracted]),
      },
    ];
  };

  const handleSelectSuggestionColor = (
    sug: LayoutSuggestion,
    target: 'left' | 'right' | 'spread' | 'single',
    hex: string
  ) => {
    setPerSuggestionColoredBg((prev) => ({ ...prev, [sug.id]: true }));
    setPerSuggestionColorOverrides((prev) => {
      const curr = prev[sug.id] || {};
      if (target === 'left') {
        const isSplit = !sug.spread.rightPageOverrides?.backgroundColor;
        return {
          ...prev,
          [sug.id]: {
            ...curr,
            leftBg: hex,
            spreadBg: isSplit ? hex : curr.spreadBg,
          },
        };
      }
      if (target === 'right') {
        const isSplit = !sug.spread.leftPageOverrides?.backgroundColor;
        return {
          ...prev,
          [sug.id]: {
            ...curr,
            rightBg: hex,
            spreadBg: isSplit ? hex : curr.spreadBg,
          },
        };
      }
      if (target === 'single') {
        return {
          ...prev,
          [sug.id]: {
            spreadBg: hex,
            leftBg: sug.spread.kind === 'single-left' ? hex : curr.leftBg,
            rightBg: sug.spread.kind !== 'single-left' ? hex : curr.rightBg,
          },
        };
      }
      return {
        ...prev,
        [sug.id]: {
          ...curr,
          spreadBg: hex,
        },
      };
    });
  };

  const resolveSuggestionSpread = (sug: LayoutSuggestion): BookSpread => {
    let resolved: BookSpread = sug.spread;

    if (hasColoredPageBg(sug)) {
      if (!isSuggestionColoredBgOn(sug)) {
        const cleanCss = resolved.spreadOverrides?.cssClass
          ?.replace(/\bpage-dark\b/g, '')
          .trim();
        resolved = {
          ...resolved,
          spreadOverrides: resolved.spreadOverrides
            ? {
                ...resolved.spreadOverrides,
                backgroundColor: undefined,
                cssClass: cleanCss || undefined,
              }
            : undefined,
          leftPageOverrides: resolved.leftPageOverrides
            ? { ...resolved.leftPageOverrides, backgroundColor: undefined }
            : undefined,
          rightPageOverrides: resolved.rightPageOverrides
            ? { ...resolved.rightPageOverrides, backgroundColor: undefined }
            : undefined,
        };
      } else {
        const ov = perSuggestionColorOverrides[sug.id];
        if (ov) {
          resolved = {
            ...resolved,
            spreadOverrides:
              ov.spreadBg !== undefined || resolved.spreadOverrides
                ? {
                    ...resolved.spreadOverrides,
                    backgroundColor: ov.spreadBg ?? resolved.spreadOverrides?.backgroundColor,
                  }
                : undefined,
            leftPageOverrides:
              ov.leftBg !== undefined || resolved.leftPageOverrides
                ? {
                    ...resolved.leftPageOverrides,
                    backgroundColor: ov.leftBg ?? resolved.leftPageOverrides?.backgroundColor,
                  }
                : undefined,
            rightPageOverrides:
              ov.rightBg !== undefined || resolved.rightPageOverrides
                ? {
                    ...resolved.rightPageOverrides,
                    backgroundColor: ov.rightBg ?? resolved.rightPageOverrides?.backgroundColor,
                  }
                : undefined,
          };
        }
      }
    }

    if (canApplySoloBlurredBg(sug)) {
      if (!isSuggestionBlurOn(sug)) {
        resolved = {
          ...resolved,
          blurredBackground: undefined,
        };
      } else {
        const soloItem = sug.spread.items[0];
        resolved = {
          ...resolved,
          blurredBackground: {
            enabled: true,
            photoId: soloItem.photoId,
            blurAmount: blurSliderPx,
            noiseAmount: DEFAULT_BLUR_SETTINGS.noiseAmount,
            noiseScale: DEFAULT_BLUR_SETTINGS.noiseScale,
            saturation: DEFAULT_BLUR_SETTINGS.saturation,
          },
          items: sug.spread.items.map((it) => ({
            ...it,
            zIndex: Math.max(2, it.zIndex),
          })),
        };
      }
    }

    return resolved;
  };

  const cloneSpreadFresh = (sp: BookSpread, index: number, sourceSuggestionId?: string): BookSpread => {
    const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    return {
      ...sp,
      id: `sp_${uid}`,
      index,
      sourceSuggestionId,
      items: sp.items.map((it, idx) => ({
        ...it,
        id: `it_${uid}_${idx}`,
      })),
    };
  };

  const applySpreadsToBook = (
    nextSpreads: BookSpread[],
    preserveManual: boolean,
    targetBaseProject: BookProject = project,
    navigateAfter = true
  ) => {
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
      ...targetBaseProject,
      spreads: finalSpreads,
    });
    setPendingApply(null);
    setLastBuiltInfo({ mode: 'book', count: finalSpreads.length });
    if (navigateAfter) {
      onGoToStudio();
    }
  };

  const handleBuildBook = async () => {
    setGenerating('book');
    setError(null);
    try {
      const res = await onGenerateProposal('chronological', customNote.trim() || undefined);
      const generatedSpreads = res.proposal.spreads.map((sp, i) => ({ ...sp, index: i }));

      if (manualSpreads.length > 0) {
        setPendingApply({ spreads: generatedSpreads, baseProject: res.project });
      } else {
        onUpdateProject({
          ...res.project,
          spreads: generatedSpreads,
        });
        setLastBuiltInfo({ mode: 'book', count: generatedSpreads.length });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(null);
    }
  };

  const handleFindSuggestionsOnly = async () => {
    setGenerating('suggestions');
    setError(null);
    try {
      const res = await onGenerateProposal('chronological', customNote.trim() || undefined);
      const keptSpreads = res.project.spreads
        .filter((sp) => Boolean(sp.sourceSuggestionId) || Boolean(sp.manuallyEdited) || Boolean(sp.locked))
        .map((sp, i) => ({ ...sp, index: i }));
      onUpdateProject({
        ...res.project,
        spreads: keptSpreads,
      });
      setLastBuiltInfo({ mode: 'suggestions', count: res.suggestions.length });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(null);
    }
  };

  const handleKeepOnlySelectedSuggestions = () => {
    const kept = project.spreads
      .filter((sp) => Boolean(sp.sourceSuggestionId) || Boolean(sp.manuallyEdited) || Boolean(sp.locked))
      .map((sp, i) => ({ ...sp, index: i }));
    onUpdateProject({
      ...project,
      spreads: kept,
    });
  };

  const removeSuggestionFromBook = (sugId: string) => {
    const nextSpreads = project.spreads
      .filter((sp) => sp.sourceSuggestionId !== sugId)
      .map((sp, i) => ({ ...sp, index: i }));
    onUpdateProject({
      ...project,
      spreads: nextSpreads,
    });
    if (confirmDuplicateSugId === sugId) {
      setConfirmDuplicateSugId(null);
    }
  };

  const addSuggestionToBook = (sug: LayoutSuggestion, replaceConflicts = false) => {
    const conflictingSpreadIds = new Set<string>();
    for (const it of sug.spread.items) {
      for (const src of photosFromManualSpreads.get(it.photoId) || []) {
        if (src.sugId !== sug.id) {
          conflictingSpreadIds.add(src.spreadId);
        }
      }
    }

    if (conflictingSpreadIds.size > 0 && !replaceConflicts && confirmDuplicateSugId !== sug.id) {
      setConfirmDuplicateSugId(sug.id);
      return;
    }

    const fresh = cloneSpreadFresh(resolveSuggestionSpread(sug), project.spreads.length, sug.id);

    // Drop any unedited empty starter plates + any conflicting other manually-added spreads
    let firstRemovedIdx: number | null = null;
    const filtered: BookSpread[] = [];
    for (const sp of project.spreads) {
      const isEmptyStarter =
        !sp.sourceSuggestionId && !sp.manuallyEdited && !sp.locked && sp.items.length === 0;
      if (isEmptyStarter) continue;

      if (conflictingSpreadIds.has(sp.id)) {
        if (firstRemovedIdx === null) {
          firstRemovedIdx = filtered.length;
        }
        continue;
      }
      filtered.push(sp);
    }

    if (firstRemovedIdx !== null) {
      filtered.splice(Math.min(firstRemovedIdx, filtered.length), 0, fresh);
    } else {
      const folderIdx = sug.anchorFolder
        ? filtered.findIndex((sp) => sp.chapter === sug.anchorFolder)
        : -1;
      if (folderIdx >= 0) {
        filtered.splice(folderIdx + 1, 0, fresh);
      } else {
        filtered.push(fresh);
      }
    }

    const nextSpreads = filtered.map((s, i) => ({ ...s, index: i }));
    const nextSelected = new Set(project.selectedPhotoIds);
    for (const it of fresh.items) {
      nextSelected.add(it.photoId);
    }
    onUpdateProject({
      ...project,
      selectedPhotoIds: Array.from(nextSelected),
      spreads: nextSpreads,
    });
    setConfirmDuplicateSugId(null);
    setJustAddedId(sug.id);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === sug.id ? null : curr));
    }, 2000);
  };

  const isMixedMode = !project.designGuidance.preferSinglePhotoPages;

  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F5] p-6 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Step 2 Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E4E7] pb-5">
          <div>
            <div className="text-xs font-semibold text-[#2563EB]">
              Step 2 · Book Style &amp; Layout Ideas
            </div>
            <h1 className="mt-1 font-serif text-3xl font-semibold text-[#111113]">
              Arrange Your Book &amp; Review Ideas
            </h1>
            <p className="mt-1 text-sm text-[#52525B]">
              Pick your page style, build your chronological book, and optionally add any Best Suggestions below.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#52525B] tabular-nums">
              <strong className="text-[#111113]">{effectiveCount}</strong> photos ·{' '}
              <strong className="text-[#111113]">{project.spreads.length}</strong> spreads in book
            </span>
            <button
              type="button"
              onClick={onGoToStudio}
              className="flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap shrink-0"
            >
              <span>Next: Step 3 (Edit Pages)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Step 2A: Simple Book Size & Page Style */}
        <section className="rounded-lg border border-[#E4E4E7] bg-white p-6">
          <div className="text-xs font-semibold text-[#52525B]">Step 2A</div>
          <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#111113]">
            Book Size &amp; Page Style
          </h2>

          <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#111113]">Book Format</label>
              <select
                value={project.format.presetName}
                onChange={(e) => {
                  const found = FORMAT_PRESETS.find((p) => p.presetName === e.target.value);
                  if (found) {
                    const { group: _group, ...bookFormat } = found;
                    onUpdateProject({ ...project, format: bookFormat });
                  }
                }}
                className="mt-1.5 w-full rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-sm text-[#111113] focus:border-[#2563EB] focus:outline-none"
              >
                {(['Portrait', 'Landscape', 'Square'] as const).map((groupName) => (
                  <optgroup key={groupName} label={`${groupName} European Formats`}>
                    {FORMAT_PRESETS.filter((p) => p.group === groupName).map((p) => (
                      <option key={p.presetName} value={p.presetName}>
                        {p.presetName}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value="Custom">
                  Custom ({project.format.widthMm} × {project.format.heightMm} mm)
                </option>
              </select>
            </div>

            <div>
              <div className="text-xs font-medium text-[#111113]">Photos per Page</div>
              <div className="mt-1.5 grid grid-cols-2 gap-2 rounded-md bg-[#F4F4F5] p-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProject({
                      ...project,
                      designGuidance: {
                        ...project.designGuidance,
                        editorialStyle: 'chronological',
                        preferSinglePhotoPages: false,
                        allowDoublePageSpreads: true,
                        maxPhotosPerPage: Math.max(4, project.designGuidance.maxPhotosPerPage),
                      },
                    })
                  }
                  className={`rounded px-3 py-2 text-xs font-medium transition-colors ${
                    isMixedMode
                      ? 'bg-white text-[#111113] shadow-xs'
                      : 'text-[#52525B] hover:text-[#111113]'
                  }`}
                >
                  Mixed Spreads (1–5 photos)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProject({
                      ...project,
                      designGuidance: {
                        ...project.designGuidance,
                        preferSinglePhotoPages: true,
                      },
                    })
                  }
                  className={`rounded px-3 py-2 text-xs font-medium transition-colors ${
                    !isMixedMode
                      ? 'bg-white text-[#111113] shadow-xs'
                      : 'text-[#52525B] hover:text-[#111113]'
                  }`}
                >
                  1 Photo per Page
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-[#71717A]">
                {isMixedMode
                  ? 'Combines multi-photo spreads, paired facing pages, starred solo pages, and full 2-page spreads.'
                  : 'Places one featured photograph on each page (plus any 2-page Spread-marked photos).'}
              </p>
            </div>
          </div>

          {/* Optional Advanced Settings (Collapsed by Default) */}
          <div className="mt-4 border-t border-[#F4F4F5] pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-[#52525B] hover:text-[#111113]"
            >
              {showAdvanced ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              <span>Advanced dimensions &amp; layout options</span>
            </button>

            {showAdvanced && (
              <div className="mt-4 space-y-4 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
                      className="mt-1 w-full rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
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
                      className="mt-1 w-full rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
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
                      className="mt-1 w-full rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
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
                      className="mt-1 w-full rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-[#52525B]">
                    Max Photos per Spread ({project.designGuidance.maxPhotosPerPage})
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
                    className="mt-1 w-64 accent-[#2563EB]"
                  />
                </div>

                <div className="flex flex-wrap gap-4 text-xs">
                  {(
                    [
                      ['allowDoublePageSpreads', 'Allow 2-page spreads'],
                      ['allowFullBleed', 'Allow full-bleed edges'],
                      ['allowAsymmetry', 'Allow asymmetrical layouts'],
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

                <div>
                  <label className="block text-xs text-[#52525B]">Optional Note</label>
                  <input
                    type="text"
                    value={customNote}
                    onChange={(e) => setCustomNote(e.target.value)}
                    placeholder="Optional note for this book layout..."
                    className="mt-1 w-full rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs text-[#111113] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Step 2B: Build Chronological Book + Find Best Suggestions */}
        <section className="rounded-lg border border-[#E4E4E7] bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[#52525B]">Step 2B</div>
              <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#111113]">
                Build Chronological Book
              </h2>
              <p className="mt-1 text-xs text-[#52525B]">
                Keeps folders separated in chronological order. Starred photos get solo pages; Spread-marked photos span 2 pages; all other photos use your chosen style above.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={generating !== null || effectiveCount === 0}
                onClick={handleFindSuggestionsOnly}
                className="flex items-center gap-2 rounded-md bg-[#2563EB] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {generating === 'suggestions' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Finding Suggestions...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Find Suggestions Only
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={generating !== null || effectiveCount === 0}
                onClick={handleBuildBook}
                className="flex items-center gap-2 rounded-md border border-[#D4D4D8] bg-white px-4 py-2.5 text-sm font-medium text-[#111113] transition-colors hover:bg-[#F4F4F5] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {generating === 'book' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Building Book &amp; Ideas...
                  </>
                ) : (
                  <>
                    <LayoutGrid className="h-4 w-4" />
                    Build Full Book &amp; Suggestions
                  </>
                )}
              </button>

              {project.spreads.some((sp) => sp.items.length > 0) && (
                <button
                  type="button"
                  onClick={onGoToStudio}
                  className="flex items-center gap-1.5 rounded-md bg-[#111113] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#27272A] whitespace-nowrap shrink-0"
                >
                  <span>Edit Pages in Step 3</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {lastBuiltInfo && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
              <span>
                {lastBuiltInfo.mode === 'suggestions' ? (
                  <>
                    Found <strong>{lastBuiltInfo.count}</strong> suggestions. Only the suggestions you add below will be included in your final book (<strong>{project.spreads.length}</strong> spread{project.spreads.length === 1 ? '' : 's'} selected).
                  </>
                ) : (
                  <>
                    Your book has been updated with <strong>{lastBuiltInfo.count}</strong> chronological spreads. Add any extra spreads from <strong>Best Suggestions</strong> below, or continue to Step 3.
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={onGoToStudio}
                className="font-semibold text-emerald-800 hover:underline whitespace-nowrap"
              >
                Open Step 3: Edit Pages →
              </button>
            </div>
          )}

          {autoGeneratedNonEmptyCount > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5 text-xs text-[#52525B]">
              <span>
                Your book currently includes <strong className="text-[#111113]">{autoGeneratedNonEmptyCount}</strong> auto-generated spread{autoGeneratedNonEmptyCount === 1 ? '' : 's'} alongside <strong className="text-[#111113]">{selectedSuggestionIds.size}</strong> selected suggestion{selectedSuggestionIds.size === 1 ? '' : 's'}.
              </span>
              <button
                type="button"
                onClick={handleKeepOnlySelectedSuggestions}
                className="rounded border border-[#D4D4D8] bg-white px-2.5 py-1 font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap"
              >
                Keep Only Selected Suggestions
              </button>
            </div>
          )}

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* Step 2C: Best Suggestions — Full Width of Parent */}
        {suggestions.length > 0 && (
          <section className="space-y-4">
            <div>
              <div className="text-xs font-semibold text-[#52525B]">Step 2C (Optional)</div>
              <h3 className="mt-0.5 font-serif text-2xl font-semibold text-[#111113]">
                Best Suggestions ({suggestions.length})
              </h3>
              <p className="text-xs text-[#52525B]">
                Special spread ideas found in your photos (full-bleed pages, panoramas, color-matched page backgrounds, image-matched photo borders, pairings, and collages). Toggle <strong>Blurred Bg</strong> on or off per solo suggestion before clicking <strong>Add Spread to Book</strong>.
              </p>
              {overlappingSuggestionCount > 0 && (
                <div className="mt-2.5 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    <strong>{overlappingSuggestionCount}</strong>{' '}
                    {overlappingSuggestionCount === 1 ? 'suggestion uses' : 'suggestions use'} a photo already selected in your manually added spreads. Choosing one will replace the other spread so each photo is only used once.
                  </span>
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
                All ({suggestions.length})
              </button>
              {(Object.keys(CATEGORY_META) as HighlightCategory[])
                .filter((cat) => cat !== 'blurred-background')
                .map((cat) => {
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

            {filteredSuggestions.some((s) => canApplySoloBlurredBg(s)) && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#E4E4E7] bg-white px-5 py-3.5">
                <div className="text-xs text-[#52525B]">
                  <span className="font-semibold text-[#111113]">
                    Blurred Background Strength:
                  </span>{' '}
                  Applies to solo single-page and 2-page spread suggestions where <strong>Blurred Bg</strong> is toggled On (noise &amp; saturation can be tuned in <strong>3. Edit Pages</strong>).
                </div>
                <label className="flex items-center gap-3 text-xs font-medium text-[#111113] shrink-0">
                  <span>Blur</span>
                  <input
                    type="range"
                    min={0}
                    max={150}
                    step={1}
                    value={blurSliderPx}
                    onChange={(e) => setBlurSliderPx(Number(e.target.value))}
                    className="w-44 accent-[#2563EB]"
                  />
                  <span className="w-12 font-mono text-xs text-[#2563EB] tabular-nums">
                    {blurSliderPx}px
                  </span>
                </label>
              </div>
            )}

            {/* Full-Width Suggestion Cards */}
            <div className="space-y-6">
              {filteredSuggestions.map((sug) => {
                const wasAdded = justAddedId === sug.id;
                const alreadyInBookFromThisSug = selectedSuggestionIds.has(sug.id);
                const seenCardPhotos = new Set<string>();
                const manualConflicts: Array<{
                  photoId: string;
                  filename: string;
                  sources: Array<{ spreadId: string; sugId?: string; title: string; spreadIndex: number }>;
                }> = [];
                for (const it of sug.spread.items) {
                  if (seenCardPhotos.has(it.photoId)) continue;
                  seenCardPhotos.add(it.photoId);
                  const filename = photosMap[it.photoId]?.filename || it.photoId;
                  const otherSources = (photosFromManualSpreads.get(it.photoId) || []).filter(
                    (src) => src.sugId !== sug.id
                  );
                  if (otherSources.length > 0) {
                    manualConflicts.push({ photoId: it.photoId, filename, sources: otherSources });
                  }
                }
                const confirmingDup = confirmDuplicateSugId === sug.id;
                const supportsBlur = canApplySoloBlurredBg(sug);
                const blurOn = isSuggestionBlurOn(sug);
                const supportsColoredBg = hasColoredPageBg(sug);
                const coloredBgOn = isSuggestionColoredBgOn(sug);
                const colorGroups = supportsColoredBg ? getExtractedColorGroups(sug) : [];
                const sp = resolveSuggestionSpread(sug);
                const isSpread = sp.kind === 'spread';
                const spWMm = isSpread ? project.format.widthMm * 2 : project.format.widthMm;
                const spHMm = project.format.heightMm;
                const spreadRatio = spWMm / Math.max(1, spHMm);
                const maxPreviewWidthPx = isSpread
                  ? Math.min(980, Math.round(540 * spreadRatio))
                  : Math.min(440, Math.round(420 * spreadRatio));
                const formatTag =
                  sug.category === 'full-bleed-double'
                    ? '2-Page Full Bleed'
                    : sug.category === 'full-bleed-single'
                    ? '1-Page Full Bleed'
                    : sug.category === 'panoramic-crop'
                    ? 'Ultra-Wide Panorama Crop'
                    : sug.category === 'blurred-background'
                    ? isSpread
                      ? '2-Page Blurred Twin'
                      : '1-Page Blurred Twin'
                    : sug.category === 'tinted-background'
                    ? isSpread
                      ? '2-Page Tinted Ground'
                      : '1-Page Tinted Ground'
                    : sug.category === 'colored-border'
                    ? isSpread
                      ? '2-Page Colored Borders'
                      : '1-Page Colored Border'
                    : isSpread
                    ? '2-Page Spread'
                    : '1-Page Plate';
                const spBaseBg =
                  sp.spreadOverrides?.backgroundColor || project.globalDesign.backgroundColor;
                const spLeftBg = sp.leftPageOverrides?.backgroundColor || spBaseBg;
                const spRightBg = sp.rightPageOverrides?.backgroundColor || spBaseBg;
                return (
                  <div
                    key={sug.id}
                    className={`w-full rounded-lg border bg-white p-6 ${
                      manualConflicts.length > 0
                        ? 'border-amber-300'
                        : 'border-[#E4E4E7]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#F4F4F5] px-2.5 py-1 text-xs font-semibold text-[#111113]">
                          {CATEGORY_META[sug.category].label}
                        </span>
                        <span className="text-xs text-[#71717A]">{formatTag}</span>
                        {alreadyInBookFromThisSug && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            <Check className="h-3 w-3" />
                            Selected in book
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs font-medium text-[#2563EB] tabular-nums">
                        {sug.score}% match
                      </span>
                    </div>

                    {manualConflicts.length > 0 && (
                      <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <div>
                          <span className="font-semibold">
                            Photo already selected in another spread:
                          </span>{' '}
                          {manualConflicts.map((c, idx) => (
                            <span key={c.photoId}>
                              <strong className="font-medium">{c.filename}</strong> (in{' '}
                              {c.sources.map((s) => `"${s.title}"`).join(', ')})
                              {idx < manualConflicts.length - 1 ? '; ' : ''}
                            </span>
                          ))}
                          <span> — replacing will remove the other spread from your book.</span>
                        </div>
                      </div>
                    )}

                    {/* Full-Width Large Unsquished Spread Preview */}
                    <div className="mt-4 flex w-full items-center justify-center rounded-md border border-[#E4E4E7] bg-[#EFEFED] p-5 sm:p-8">
                      <div
                        className="relative overflow-hidden border border-black/15 shadow-lg"
                        style={{
                          backgroundColor: isSpread ? spBaseBg : spRightBg,
                          aspectRatio: `${spWMm} / ${spHMm}`,
                          width: '100%',
                          maxWidth: `${maxPreviewWidthPx}px`,
                        }}
                      >
                        {isSpread ? (
                          <>
                            <div
                              className="absolute inset-y-0 left-0 w-1/2"
                              style={{ backgroundColor: spLeftBg }}
                            />
                            <div
                              className="absolute inset-y-0 right-0 w-1/2"
                              style={{ backgroundColor: spRightBg }}
                            />
                            <div className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-px bg-black/20" />
                          </>
                        ) : (
                          <div
                            className="absolute inset-0"
                            style={{ backgroundColor: spRightBg }}
                          />
                        )}
                        {sp.blurredBackground?.enabled &&
                          photosMap[sp.blurredBackground.photoId] && (
                            <div className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
                              <img
                                src={getThumbUrl(
                                  photosMap[sp.blurredBackground.photoId],
                                  sp.blurredBackground.photoId
                                )}
                                alt=""
                                style={getBlurredBgImgStyle(sp.blurredBackground, 0.72)}
                              />
                              {sp.blurredBackground.noiseAmount > 0 && (
                                <div
                                  className="absolute inset-0"
                                  style={getNoiseOverlayStyle(sp.blurredBackground, 0.72)}
                                />
                              )}
                            </div>
                          )}
                        {sp.items.map((item) => {
                          const photo = photosMap[item.photoId];
                          const cropStyle = computeSuggestionCropStyle(
                            photo,
                            item.crop,
                            item.wPct,
                            item.hPct,
                            spWMm,
                            spHMm
                          );
                          const frameEnabled =
                            !item.fullBleed &&
                            (item.frameOverride?.enabled ?? project.globalDesign.frameEnabled);
                          const frameWidthPx =
                            item.frameOverride?.widthPx ?? project.globalDesign.frameWidthPx;
                          const frameColor =
                            item.frameOverride?.color ?? project.globalDesign.frameColor;
                          const borderRadiusPx = item.fullBleed
                            ? 0
                            : item.frameOverride?.radiusPx ?? project.globalDesign.cornerRadiusPx;
                          return (
                            <div
                              key={item.id}
                              className={`absolute ${
                                sp.blurredBackground?.enabled
                                  ? 'shadow-[0_10px_28px_rgba(0,0,0,0.3)] ring-1 ring-white/25'
                                  : ''
                              }`}
                              style={{
                                left: `${item.xPct}%`,
                                top: `${item.yPct}%`,
                                width: `${item.wPct}%`,
                                height: `${item.hPct}%`,
                                zIndex: Math.max(2, item.zIndex),
                                borderStyle: frameEnabled ? 'solid' : 'none',
                                borderWidth: frameEnabled ? `${frameWidthPx}px` : 0,
                                borderColor: frameColor,
                                borderRadius: `${borderRadiusPx}px`,
                                boxSizing: 'border-box',
                              }}
                            >
                              <div className="relative h-full w-full overflow-hidden">
                                <img
                                  src={getThumbUrl(photo, item.photoId)}
                                  alt=""
                                  style={cropStyle}
                                  className={
                                    cropStyle
                                      ? undefined
                                      : `h-full w-full ${
                                          item.fullBleed ? 'object-cover' : 'object-contain'
                                        }`
                                  }
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Extracted Page Color Swatches (only on colored-background suggestions) */}
                    {colorGroups.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5">
                        {colorGroups.map((group) => (
                          <div key={group.key} className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-medium text-[#52525B]">
                              {group.label}:
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {group.colors.map((hex) => {
                                const isActive = coloredBgOn && group.activeHex === hex;
                                return (
                                  <button
                                    key={hex}
                                    type="button"
                                    title={`Use extracted color ${hex}`}
                                    aria-label={`Set ${group.label} to ${hex}`}
                                    onClick={() =>
                                      handleSelectSuggestionColor(sug, group.key, hex)
                                    }
                                    style={{ backgroundColor: hex }}
                                    className={`h-6 w-6 rounded border transition-transform hover:scale-110 ${
                                      isActive
                                        ? 'border-[#111113] ring-2 ring-[#111113] ring-offset-1'
                                        : 'border-black/20'
                                    } ${!coloredBgOn ? 'opacity-50' : ''}`}
                                  />
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h4 className="text-base font-semibold text-[#111113]">{sug.title}</h4>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#52525B]">
                          {sug.reason}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 shrink-0">
                        {supportsColoredBg && (
                          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] select-none">
                            <input
                              type="checkbox"
                              checked={coloredBgOn}
                              onChange={() => toggleSuggestionColoredBg(sug.id)}
                              className="h-3.5 w-3.5 rounded border-[#D4D4D8] accent-[#2563EB]"
                            />
                            <span>Colored Bg</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                coloredBgOn
                                  ? 'bg-blue-50 text-[#2563EB]'
                                  : 'bg-[#E4E4E7] text-[#52525B]'
                              }`}
                            >
                              {coloredBgOn ? 'On' : 'Off'}
                            </span>
                          </label>
                        )}
                        {supportsBlur && (
                          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] select-none">
                            <input
                              type="checkbox"
                              checked={blurOn}
                              onChange={() => toggleSuggestionBlur(sug.id)}
                              className="h-3.5 w-3.5 rounded border-[#D4D4D8] accent-[#2563EB]"
                            />
                            <span>Blurred Bg</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                blurOn
                                  ? 'bg-blue-50 text-[#2563EB]'
                                  : 'bg-[#E4E4E7] text-[#52525B]'
                              }`}
                            >
                              {blurOn ? 'On' : 'Off'}
                            </span>
                          </label>
                        )}
                        {confirmingDup ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDuplicateSugId(null)}
                              className="rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => addSuggestionToBook(sug, true)}
                              className="flex items-center gap-1.5 rounded-md bg-amber-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-700 whitespace-nowrap"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Confirm: Remove Other &amp; Use This
                            </button>
                          </div>
                        ) : alreadyInBookFromThisSug ? (
                          <div className="flex items-center gap-2">
                            <span className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap">
                              <Check className="h-3.5 w-3.5" />
                              Selected in Book
                            </span>
                            <button
                              type="button"
                              onClick={() => removeSuggestionFromBook(sug.id)}
                              className="flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#52525B] hover:border-red-300 hover:bg-red-50 hover:text-red-700 whitespace-nowrap"
                            >
                              <X className="h-3.5 w-3.5" />
                              Remove
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => addSuggestionToBook(sug)}
                            className={`flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                              wasAdded
                                ? 'bg-emerald-600 text-white'
                                : manualConflicts.length > 0
                                ? 'border border-amber-400 bg-amber-50 text-amber-950 hover:bg-amber-100'
                                : 'bg-[#111113] text-white hover:bg-[#27272A]'
                            }`}
                          >
                            {wasAdded ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                Added to Book
                              </>
                            ) : manualConflicts.length > 0 ? (
                              <>
                                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                                {isSpread
                                  ? 'Use This Spread Instead (Replaces Other)'
                                  : 'Use This Page Instead (Replaces Other)'}
                              </>
                            ) : (
                              <>
                                <Plus className="h-3.5 w-3.5" />
                                {isSpread ? 'Add Spread to Book' : 'Add Page to Book'}
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Manual Edit Protection Modal */}
      {pendingApply && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-lg border border-[#E4E4E7] bg-white p-6 shadow-xl">
            <h3 className="font-serif text-xl font-semibold text-[#111113]">
              Keep Your Manual Edits?
            </h3>
            <p className="mt-2 text-sm text-[#52525B]">
              You have {manualSpreads.length} manually edited or locked spread(s). How would you like to apply the new layout?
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
                onClick={() =>
                  applySpreadsToBook(pendingApply.spreads, false, pendingApply.baseProject, false)
                }
                className="rounded-md border border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-100"
              >
                Replace All Spreads
              </button>
              <button
                type="button"
                onClick={() =>
                  applySpreadsToBook(pendingApply.spreads, true, pendingApply.baseProject, false)
                }
                className="rounded-md bg-[#111113] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A]"
              >
                Keep Manual Spreads
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
