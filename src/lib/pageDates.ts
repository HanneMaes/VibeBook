import type {
  BookSpread,
  GlobalBookDesign,
  LibraryPhoto,
  PageDateFormat,
  PageDateSettings,
  PageDateStyle,
  SpreadPhotoItem,
} from '../types/studio.ts';

const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const DEFAULT_STANDARD_DATE_STYLE: PageDateStyle = {
  format: 'long',
  verticalPosition: 'top',
  offsetVerticalMm: 8,
  offsetSideMm: 10,
  textColor: '#52525B',
  fontSizePt: 9,
  fontFamily: 'serif',
  customFontFamily: undefined,
  customFontFileId: undefined,
  uppercase: false,
  backdropMode: 'none',
  backgroundColor: '#FFFFFF',
  backgroundOpacity: 0.82,
  shadowEnabled: false,
  shadowColor: '#000000',
  shadowOpacity: 0.55,
  shadowBlurPx: 4,
};

export const DEFAULT_FULL_BLEED_DATE_STYLE: PageDateStyle = {
  format: 'long',
  verticalPosition: 'top',
  offsetVerticalMm: 8,
  offsetSideMm: 10,
  textColor: '#FFFFFF',
  fontSizePt: 9,
  fontFamily: 'serif',
  customFontFamily: undefined,
  customFontFileId: undefined,
  uppercase: false,
  backdropMode: 'soft-tag',
  backgroundColor: '#111113',
  backgroundOpacity: 0.56,
  shadowEnabled: true,
  shadowColor: '#000000',
  shadowOpacity: 0.65,
  shadowBlurPx: 5,
};

export function getDefaultPageDateSettings(): PageDateSettings {
  return {
    enabled: true,
    standardStyle: { ...DEFAULT_STANDARD_DATE_STYLE },
    fullBleedMode: 'custom',
    fullBleedStyle: { ...DEFAULT_FULL_BLEED_DATE_STYLE },
  };
}

function mergeStyleWithFallbacks(
  base: PageDateStyle,
  savedStyle: Partial<PageDateStyle> | undefined,
  legacy?: {
    format?: PageDateFormat;
    offsetTopMm?: number;
    offsetSideMm?: number;
  }
): PageDateStyle {
  return {
    ...base,
    ...(legacy?.format ? { format: legacy.format } : {}),
    ...(typeof legacy?.offsetTopMm === 'number'
      ? { offsetVerticalMm: legacy.offsetTopMm }
      : {}),
    ...(typeof legacy?.offsetSideMm === 'number'
      ? { offsetSideMm: legacy.offsetSideMm }
      : {}),
    ...(savedStyle || {}),
  };
}

export function resolvePageDateSettings(
  globalDesign?: Partial<GlobalBookDesign>
): PageDateSettings {
  const def = getDefaultPageDateSettings();
  const saved = globalDesign?.pageDate;
  if (!saved) return def;
  const legacy = {
    format: saved.format,
    offsetTopMm: saved.offsetTopMm,
    offsetSideMm: saved.offsetSideMm,
  };
  return {
    enabled: saved.enabled ?? def.enabled,
    standardStyle: mergeStyleWithFallbacks(
      DEFAULT_STANDARD_DATE_STYLE,
      saved.standardStyle,
      legacy
    ),
    fullBleedMode: saved.fullBleedMode ?? def.fullBleedMode,
    fullBleedStyle: mergeStyleWithFallbacks(
      DEFAULT_FULL_BLEED_DATE_STYLE,
      saved.fullBleedStyle,
      legacy
    ),
  };
}

export interface YearMonth {
  year: number;
  month: number; // 1..12
}

export function extractYearMonth(raw?: string): YearMonth | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4})[-:](\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year >= 1800 && year <= 2200 && month >= 1 && month <= 12) {
      return { year, month };
    }
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
  };
}

export function formatYearMonth(ym: YearMonth, format: PageDateFormat): string {
  const idx = Math.max(0, Math.min(11, ym.month - 1));
  if (format === 'short') {
    return `${SHORT_MONTHS[idx]} ${ym.year}`;
  }
  if (format === 'numeric') {
    return `${String(ym.month).padStart(2, '0')}/${ym.year}`;
  }
  return `${LONG_MONTHS[idx]} ${ym.year}`;
}

export function computePageDateLabel(
  items: SpreadPhotoItem[],
  photosMap: Record<string, LibraryPhoto>,
  format: PageDateFormat
): string | null {
  if (!items || items.length === 0) return null;

  const dates: YearMonth[] = [];
  for (const item of items) {
    const photo = photosMap[item.photoId];
    if (!photo) continue;
    const ym =
      extractYearMonth(photo.exif?.dateTaken) ||
      extractYearMonth(photo.sortTimestamp) ||
      (photo.mtimeMs
        ? extractYearMonth(new Date(photo.mtimeMs).toISOString())
        : null);
    if (ym) {
      dates.push(ym);
    }
  }

  if (dates.length === 0) return null;

  dates.sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month));
  const earliest = dates[0];
  const latest = dates[dates.length - 1];

  if (earliest.year === latest.year && earliest.month === latest.month) {
    return formatYearMonth(earliest, format);
  }
  return `${formatYearMonth(earliest, format)} - ${formatYearMonth(latest, format)}`;
}

export function getPageSideItems(
  spread: BookSpread,
  side: 'left' | 'right'
): SpreadPhotoItem[] {
  if (spread.kind === 'spread') {
    if (side === 'left') {
      return spread.items.filter((it) => it.xPct < 49.95 && it.xPct + it.wPct > 0.05);
    }
    return spread.items.filter((it) => it.xPct < 99.95 && it.xPct + it.wPct > 50.05);
  }
  if (spread.kind === 'single-left') {
    return side === 'left' ? spread.items : [];
  }
  return side === 'right' ? spread.items : [];
}

export function isPageFullBleed(
  spread: BookSpread,
  side: 'left' | 'right',
  pageItems: SpreadPhotoItem[]
): boolean {
  if (!pageItems || pageItems.length === 0) return false;
  if (pageItems.some((it) => Boolean(it.fullBleed))) return true;
  const pageMinW = spread.kind === 'spread' ? 49 : 98;
  return pageItems.some((it) => it.wPct >= pageMinW && it.hPct >= 98);
}

export function resolvePageDateRenderSpec(
  spread: BookSpread,
  side: 'left' | 'right',
  photosMap: Record<string, LibraryPhoto>,
  settings: PageDateSettings
): { text: string; style: PageDateStyle; isFullBleed: boolean } | null {
  if (!settings.enabled) return null;
  const pageItems = getPageSideItems(spread, side);
  if (pageItems.length === 0) return null;

  const isFB = isPageFullBleed(spread, side, pageItems);
  if (isFB && settings.fullBleedMode === 'hide') {
    return null;
  }

  const activeStyle =
    isFB && settings.fullBleedMode === 'custom'
      ? settings.fullBleedStyle
      : settings.standardStyle;

  const label = computePageDateLabel(pageItems, photosMap, activeStyle.format);
  if (!label) return null;

  return {
    text: activeStyle.uppercase ? label.toUpperCase() : label,
    style: activeStyle,
    isFullBleed: isFB,
  };
}
