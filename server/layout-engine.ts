import crypto from 'node:crypto';
import type {
  BookProject,
  BookSpread,
  CropState,
  EditorialStyle,
  HighlightCategory,
  LayoutProposal,
  LayoutSuggestion,
  LibraryPhoto,
  SpreadPhotoItem,
} from '../src/types/studio.ts';
import { DEFAULT_CROP } from './storage.ts';
import { packBusynessCollage } from '../src/lib/collagePacker.ts';

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length < 6) return [128, 128, 128];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  ).toUpperCase();
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgbTuple(hexA);
  const [r2, g2, b2] = hexToRgbTuple(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function pickChromaticColor(colors: string[] | undefined): string {
  if (!colors || colors.length === 0) return '#78716C';
  let best = colors[0];
  let bestScore = -1;
  for (const hex of colors) {
    const [r, g, b] = hexToRgbTuple(hex);
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Prefer colors with genuine chroma that aren't near-pure black or pure white
    const midBonus = lum >= 28 && lum <= 228 ? 22 : 0;
    const sc = sat + midBonus;
    if (sc > bestScore) {
      bestScore = sc;
      best = hex;
    }
  }
  return best || '#78716C';
}

function makeSoftPageTint(hex: string): string {
  const [r, g, b] = hexToRgbTuple(hex);
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  // Keep stronger tint for neutral tones and clean subtle paper tint for saturated ones
  const whiteRatio = sat >= 45 ? 0.76 : 0.72;
  return mixHex(hex, '#FAF8F5', whiteRatio);
}

function makeDeepPageGround(hex: string): string {
  return mixHex(hex, '#141416', 0.56);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h = Math.round(h * 60);
  if (h < 0) h += 360;
  return [h, s * 100, l * 100];
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hn < 60) [r1, g1, b1] = [c, x, 0];
  else if (hn < 120) [r1, g1, b1] = [x, c, 0];
  else if (hn < 180) [r1, g1, b1] = [0, c, x];
  else if (hn < 240) [r1, g1, b1] = [0, x, c];
  else if (hn < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return rgbToHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
}

function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgbTuple(hex);
  return rgbToHsl(r, g, b);
}

function hueDistanceDeg(h1: number, h2: number): number {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function makeSplitMatchedGround(photo: LibraryPhoto, variantIdx: number): string {
  const base = pickChromaticColor(photo.dominantColors);
  const [h, s] = hexToHsl(base);
  const useDarkGround = photo.avgLuminance <= 48 || variantIdx % 2 === 0;
  if (useDarkGround) {
    const sat = Math.max(14, Math.min(44, s * 0.78));
    const light = Math.max(11, Math.min(24, 14 + (photo.avgLuminance % 8)));
    return hslToHex(h, sat, light);
  }
  const sat = Math.max(18, Math.min(46, s * 0.65));
  const light = 84;
  return hslToHex(h, sat, light);
}

function makeImageMatchedBorderColor(photo: LibraryPhoto): string {
  const base = pickChromaticColor(photo.dominantColors);
  const [r, g, b] = hexToRgbTuple(base);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Ensure the border reads clearly against light paper
  if (lum > 205) return mixHex(base, '#3F3F46', 0.42);
  if (lum < 22) return mixHex(base, '#52525B', 0.25);
  return base.toUpperCase();
}

function colorDistance(a: LibraryPhoto, b: LibraryPhoto): number {
  const cA = hexToRgbTuple(a.dominantColors[0] || '#808080');
  const cB = hexToRgbTuple(b.dominantColors[0] || '#808080');
  const rgbDist = Math.hypot(cA[0] - cB[0], cA[1] - cB[1], cA[2] - cB[2]);
  const lumDist = Math.abs(a.avgLuminance - b.avgLuminance) * 1.4;
  return rgbDist + lumDist;
}

function getEffectiveRatio(photo: LibraryPhoto, crop?: CropState): number {
  const cw = crop?.width ?? 1;
  const ch = crop?.height ?? 1;
  return (photo.width * cw) / Math.max(1, photo.height * ch);
}

function getPhotoBusyness(photo: LibraryPhoto): number {
  if (typeof photo.visualBusyness === 'number' && Number.isFinite(photo.visualBusyness)) {
    return photo.visualBusyness;
  }
  const colorSpread = Math.min(20, (photo.dominantColors?.length || 1) * 4);
  return 40 + colorSpread;
}

function packCollagePhotosIntoBounds(
  photos: LibraryPhoto[],
  project: BookProject,
  bounds: { xPct: number; yPct: number; wPct: number; hPct: number },
  spreadWMm: number,
  spreadHMm: number,
  gapMm: number,
  variantSeed = 0,
  zOffset = 0
): SpreadPhotoItem[] {
  if (photos.length === 0) return [];
  const byId = new Map(photos.map((p) => [p.id, p]));
  const placed = packBusynessCollage({
    items: photos.map((ph) => ({
      id: ph.id,
      aspectRatio: getEffectiveRatio(ph, project.photoOverrides[ph.id]?.crop),
      busyness: getPhotoBusyness(ph),
    })),
    bounds,
    spreadWMm,
    spreadHMm,
    gapMm,
    variantSeed,
  });

  return placed
    .map((box, idx) => {
      const ph = byId.get(box.id);
      if (!ph) return null;
      return makeItem(ph, project, box.xPct, box.yPct, box.wPct, box.hPct, false, zOffset + idx + 1);
    })
    .filter((it): it is SpreadPhotoItem => Boolean(it));
}

function makeItem(
  photo: LibraryPhoto,
  project: BookProject,
  xPct: number,
  yPct: number,
  wPct: number,
  hPct: number,
  fullBleed = false,
  zIndex = 1,
  fullBleedScope?: SpreadPhotoItem['fullBleedScope'],
  cssClass?: string,
  cropOverride?: CropState,
  frameOverride?: SpreadPhotoItem['frameOverride']
): SpreadPhotoItem {
  const overrideCrop = cropOverride ?? project.photoOverrides[photo.id]?.crop;
  return {
    id: `it_${crypto.randomUUID().slice(0, 8)}`,
    photoId: photo.id,
    xPct: Number(xPct.toFixed(2)),
    yPct: Number(yPct.toFixed(2)),
    wPct: Number(wPct.toFixed(2)),
    hPct: Number(hPct.toFixed(2)),
    zIndex,
    rotationDeg: 0,
    crop: overrideCrop ? { ...overrideCrop } : { ...DEFAULT_CROP },
    fullBleed,
    fullBleedScope: fullBleed ? fullBleedScope : undefined,
    frameOverride,
    cssClass,
  };
}

function fitRectInBox(
  photo: LibraryPhoto,
  project: BookProject,
  boxXPct: number,
  boxYPct: number,
  boxWPct: number,
  boxHPct: number,
  spreadWMm: number,
  spreadHMm: number,
  align: 'center' | 'left' | 'right' = 'center',
  cropOverride?: CropState
): { x: number; y: number; w: number; h: number } {
  const boxPhysW = (boxWPct / 100) * spreadWMm;
  const boxPhysH = (boxHPct / 100) * spreadHMm;
  const boxRatio = boxPhysW / Math.max(1, boxPhysH);
  const effectiveCrop = cropOverride ?? project.photoOverrides[photo.id]?.crop;
  const photoRatio = getEffectiveRatio(photo, effectiveCrop);

  let w = boxWPct;
  let h = boxHPct;
  if (photoRatio > boxRatio) {
    const actualPhysH = boxPhysW / Math.max(0.1, photoRatio);
    h = (actualPhysH / spreadHMm) * 100;
  } else {
    const actualPhysW = boxPhysH * photoRatio;
    w = (actualPhysW / spreadWMm) * 100;
  }

  let x = boxXPct + (boxWPct - w) / 2;
  if (align === 'left') x = boxXPct;
  if (align === 'right') x = boxXPct + (boxWPct - w);
  const y = boxYPct + (boxHPct - h) / 2;
  return { x, y, w, h };
}

/**
 * Group photographs strictly by folder and sort chronologically within each folder,
 * ordering folders chronologically by their earliest photograph.
 */
function groupByFolderChronological(
  photos: LibraryPhoto[]
): Array<{ folder: string; items: LibraryPhoto[] }> {
  const map = new Map<string, LibraryPhoto[]>();
  for (const ph of photos) {
    const key = ph.folderPath || 'Library Root';
    const arr = map.get(key) || [];
    arr.push(ph);
    map.set(key, arr);
  }

  const groups: Array<{ folder: string; earliest: string; items: LibraryPhoto[] }> = [];
  for (const [folder, list] of map.entries()) {
    const sorted = [...list].sort((a, b) => {
      const tCmp = a.sortTimestamp.localeCompare(b.sortTimestamp);
      if (tCmp !== 0) return tCmp;
      return a.filename.localeCompare(b.filename);
    });
    groups.push({
      folder,
      earliest: sorted[0]?.sortTimestamp || '',
      items: sorted,
    });
  }

  groups.sort((a, b) => {
    const tCmp = a.earliest.localeCompare(b.earliest);
    if (tCmp !== 0) return tCmp;
    return a.folder.localeCompare(b.folder);
  });

  return groups.map(({ folder, items }) => ({ folder, items }));
}

/**
 * Guarantee that no 2-page spread ever leaves its left or right page blank.
 * Any spread with items on only one half is converted to a clean single page.
 */
function sanitizeSpreadsNoBlankFacingPages(spreads: BookSpread[]): BookSpread[] {
  return spreads.map((sp, idx) => {
    if (sp.kind !== 'spread' || sp.items.length === 0) {
      return { ...sp, index: idx };
    }
    const leftUsed = sp.items.some((it) => it.xPct < 49.5);
    const rightUsed = sp.items.some((it) => it.xPct + it.wPct > 50.5);

    if (leftUsed && rightUsed) {
      return { ...sp, index: idx };
    }

    // Only one half of the 2-page spread was filled -> convert to single page cleanly
    if (leftUsed && !rightUsed) {
      return {
        ...sp,
        index: idx,
        kind: 'single-left',
        items: sp.items.map((it) => ({
          ...it,
          xPct: Number((it.xPct * 2).toFixed(2)),
          wPct: Number(Math.min(100, it.wPct * 2).toFixed(2)),
          fullBleedScope: it.fullBleed ? 'single-page' : undefined,
        })),
      };
    }

    return {
      ...sp,
      index: idx,
      kind: 'single-right',
      items: sp.items.map((it) => ({
        ...it,
        xPct: Number(((it.xPct - 50) * 2).toFixed(2)),
        wPct: Number(Math.min(100, it.wPct * 2).toFixed(2)),
        fullBleedScope: it.fullBleed ? 'single-page' : undefined,
      })),
    };
  });
}

function buildSpreadItemsForCustomGroup(
  groupPhotos: LibraryPhoto[],
  project: BookProject,
  spreadWMm: number,
  heightMm: number
): SpreadPhotoItem[] {
  const count = groupPhotos.length;
  if (count === 0) return [];

  if (count === 1) {
    const p = groupPhotos[0];
    if (project.designGuidance.allowFullBleed) {
      return [makeItem(p, project, 0, 0, 100, 100, true, 1, 'spread')];
    }
    const r = fitRectInBox(p, project, 10, 10, 80, 80, spreadWMm, heightMm, 'center');
    return [makeItem(p, project, r.x, r.y, r.w, r.h, false, 1)];
  }

  if (count === 2) {
    const [p1, p2] = groupPhotos;
    const r1 = fitRectInBox(p1, project, 6, 12, 38, 76, spreadWMm, heightMm, 'center');
    const r2 = fitRectInBox(p2, project, 56, 12, 38, 76, spreadWMm, heightMm, 'center');
    return [
      makeItem(p1, project, r1.x, r1.y, r1.w, r1.h, false, 1),
      makeItem(p2, project, r2.x, r2.y, r2.w, r2.h, false, 2),
    ];
  }

  const leftCount = Math.ceil(count / 2);
  const leftPhotos = groupPhotos.slice(0, leftCount);
  const rightPhotos = groupPhotos.slice(leftCount);
  const collageGapMm = Math.max(1.0, Math.min(2.0, (project.globalDesign?.gapMm ?? 8) * 0.2));

  return [
    ...packCollagePhotosIntoBounds(
      leftPhotos,
      project,
      { xPct: 3.4, yPct: 5.5, wPct: 44.8, hPct: 89 },
      spreadWMm,
      heightMm,
      collageGapMm,
      0,
      0
    ),
    ...packCollagePhotosIntoBounds(
      rightPhotos,
      project,
      { xPct: 51.8, yPct: 5.5, wPct: 44.8, hPct: 89 },
      spreadWMm,
      heightMm,
      collageGapMm,
      1,
      leftPhotos.length
    ),
  ];
}

function resolveValidSpreadGroups(
  project: BookProject,
  photos: LibraryPhoto[]
): Array<{
  id: string;
  name: string;
  photos: LibraryPhoto[];
  anchorFolder: string;
  anchorTimestamp: string;
}> {
  const byId = new Map(photos.map((p) => [p.id, p]));
  const claimed = new Set<string>();
  const resolved: Array<{
    id: string;
    name: string;
    photos: LibraryPhoto[];
    anchorFolder: string;
    anchorTimestamp: string;
  }> = [];

  (project.spreadGroups || []).forEach((sg, idx) => {
    const groupPhotos: LibraryPhoto[] = [];
    for (const pid of sg.photoIds) {
      if (claimed.has(pid)) continue;
      const ph = byId.get(pid);
      if (ph) {
        claimed.add(pid);
        groupPhotos.push(ph);
      }
    }
    if (groupPhotos.length === 0) return;
    const chronoSorted = [...groupPhotos].sort((a, b) =>
      a.sortTimestamp.localeCompare(b.sortTimestamp)
    );
    resolved.push({
      id: sg.id,
      name: sg.name?.trim() || `Spread Group ${idx + 1}`,
      photos: groupPhotos,
      anchorFolder: chronoSorted[0].folderPath || 'Library Root',
      anchorTimestamp: chronoSorted[0].sortTimestamp,
    });
  });

  return resolved;
}

/**
 * Primary book layout generator: strictly chronological while keeping folders separated.
 * - Custom "SpreadGroups" get their own dedicated 2-page spread with no other photos.
 * - "Spreads" (hero priority) get full 2-page double spreads.
 * - "Favourite" photos always receive their own dedicated solo page paired with a companion on the facing page (never leaving an empty page).
 */
export function generateChronologicalFolderBook(
  project: BookProject,
  photos: LibraryPhoto[],
  customDirectionNote?: string
): BookSpread[] {
  if (photos.length === 0) {
    throw new Error('Select at least one online photograph before generating a layout.');
  }

  // Guarantee each photo appears in only ONE place across the chronological book
  const seenPhotoIds = new Set<string>();
  const uniquePhotos = photos.filter((p) => {
    if (seenPhotoIds.has(p.id)) return false;
    seenPhotoIds.add(p.id);
    return true;
  });

  const resolvedSpreadGroups = resolveValidSpreadGroups(project, uniquePhotos);
  const groupedPhotoIds = new Set<string>();
  for (const rg of resolvedSpreadGroups) {
    for (const ph of rg.photos) groupedPhotoIds.add(ph.id);
  }
  const emittedGroupIds = new Set<string>();

  const groups = groupByFolderChronological(uniquePhotos);
  const { widthMm, heightMm } = project.format;
  const spreadWMm = widthMm * 2;
  const {
    maxPhotosPerPage,
    preferSinglePhotoPages,
    allowDoublePageSpreads,
    allowFullBleed,
    allowAsymmetry,
  } = project.designGuidance;

  const spreads: BookSpread[] = [];

  const emitSpreadGroup = (rg: (typeof resolvedSpreadGroups)[number]) => {
    if (emittedGroupIds.has(rg.id)) return;
    emittedGroupIds.add(rg.id);
    spreads.push({
      id: `sp_${crypto.randomUUID().slice(0, 8)}`,
      index: spreads.length,
      kind: 'spread',
      title: `${rg.name} (${rg.photos.length} ${rg.photos.length === 1 ? 'photo' : 'photos'})`,
      chapter: rg.anchorFolder,
      editorialRationale: `Custom photo group (${rg.photos.map((p) => p.filename).join(', ')}) kept together on one spread with no other photos.`,
      items: buildSpreadItemsForCustomGroup(rg.photos, project, spreadWMm, heightMm),
    });
  };

  groups.forEach((group, groupIdx) => {
    const folderGroups = resolvedSpreadGroups.filter((rg) => rg.anchorFolder === group.folder);
    const list = group.items.filter((p) => !groupedPhotoIds.has(p.id));
    let cursor = 0;

    // Emit custom spread groups whose anchor starts before remaining photos in this folder
    const flushGroupsBefore = (tsLimit: string | null) => {
      for (const rg of folderGroups) {
        if (emittedGroupIds.has(rg.id)) continue;
        if (tsLimit === null || rg.anchorTimestamp.localeCompare(tsLimit) <= 0) {
          emitSpreadGroup(rg);
        }
      }
    };

    if (list.length === 0) {
      flushGroupsBefore(null);
      return;
    }

    flushGroupsBefore(list[0].sortTimestamp);

    // Opening plate of the very first folder starts alone ONLY if explicitly Fav/Spread or 1-photo folder
    if (groupIdx === 0 && list.length > 0) {
      const opener = list[0];
      const isExplicitSolo =
        opener.priority === 'hero' ||
        opener.favourite ||
        opener.priority === 'favourite' ||
        preferSinglePhotoPages ||
        list.length === 1;

      if (isExplicitSolo) {
        cursor++;
        const isSpreadHero = opener.priority === 'hero' && allowDoublePageSpreads;
        if (isSpreadHero) {
          const rect = allowFullBleed
            ? { x: 0, y: 0, w: 100, h: 100 }
            : fitRectInBox(opener, project, 12, 10, 76, 80, spreadWMm, heightMm, 'center');
          spreads.push({
            id: `sp_${crypto.randomUUID().slice(0, 8)}`,
            index: spreads.length,
            kind: 'spread',
            title: `${group.folder} · Opening Spread`,
            chapter: group.folder,
            editorialRationale: 'Opening 2-page spread anchored by a Spreads-prioritised photograph.',
            items: [
              makeItem(
                opener,
                project,
                rect.x,
                rect.y,
                rect.w,
                rect.h,
                allowFullBleed,
                1,
                allowFullBleed ? 'spread' : undefined
              ),
            ],
          });
        } else {
          const useBleed = allowFullBleed && opener.favourite;
          const rect = useBleed
            ? { x: 0, y: 0, w: 100, h: 100 }
            : fitRectInBox(opener, project, 11, 11, 78, 78, widthMm, heightMm, 'center');
          spreads.push({
            id: `sp_${crypto.randomUUID().slice(0, 8)}`,
            index: spreads.length,
            kind: 'single-right',
            title: `${group.folder} · Opening Plate`,
            chapter: group.folder,
            editorialRationale: opener.favourite
              ? 'Opening solo page featuring a Favourite photograph.'
              : 'Opening plate introducing the first folder chronologically.',
            items: [
              makeItem(
                opener,
                project,
                rect.x,
                rect.y,
                rect.w,
                rect.h,
                useBleed,
                1,
                useBleed ? 'single-page' : undefined
              ),
            ],
          });
        }
      }
    }

    let localStep = 0;
    while (cursor < list.length) {
      const remaining = list.length - cursor;
      const current = list[cursor];
      const next = list[cursor + 1];
      const isSpreadMark = current.priority === 'hero';
      const isWide = getEffectiveRatio(current, project.photoOverrides[current.id]?.crop) >= 1.25;

      // Case 1: Photo marked "Spreads" -> Full 2-page spread
      if (isSpreadMark && allowDoublePageSpreads) {
        cursor++;
        const rect = allowFullBleed
          ? { x: 0, y: 0, w: 100, h: 100 }
          : fitRectInBox(current, project, 12, 10, 76, 80, spreadWMm, heightMm, 'center');
        spreads.push({
          id: `sp_${crypto.randomUUID().slice(0, 8)}`,
          index: spreads.length,
          kind: 'spread',
          title: `${group.folder} · Double Spread`,
          chapter: group.folder,
          editorialRationale: 'Full 2-page spread for a Spreads-prioritised photograph.',
          items: [
            makeItem(
              current,
              project,
              rect.x,
              rect.y,
              rect.w,
              rect.h,
              allowFullBleed,
              1,
              allowFullBleed ? 'spread' : undefined
            ),
          ],
        });
        localStep++;
        continue;
      }

      // Case 2: Only 1 photo remains in this folder -> never leave half a 2-page spread empty!
      if (remaining === 1) {
        cursor++;
        if (isWide && allowDoublePageSpreads && allowFullBleed) {
          spreads.push({
            id: `sp_${crypto.randomUUID().slice(0, 8)}`,
            index: spreads.length,
            kind: 'spread',
            title: `${group.folder} · Closing Spread`,
            chapter: group.folder,
            editorialRationale: 'Panoramic closing 2-page spread ending the folder sequence.',
            items: [makeItem(current, project, 0, 0, 100, 100, true, 1, 'spread')],
          });
        } else {
          const useBleed = allowFullBleed && current.favourite;
          const rect = useBleed
            ? { x: 0, y: 0, w: 100, h: 100 }
            : fitRectInBox(current, project, 11, 11, 78, 78, widthMm, heightMm, 'center');
          spreads.push({
            id: `sp_${crypto.randomUUID().slice(0, 8)}`,
            index: spreads.length,
            kind: 'single-left',
            title: `${group.folder} · Closing Plate`,
            chapter: group.folder,
            editorialRationale: 'Single-page plate completing the folder cleanly with no blank page.',
            items: [
              makeItem(
                current,
                project,
                rect.x,
                rect.y,
                rect.w,
                rect.h,
                useBleed,
                1,
                useBleed ? 'single-page' : undefined
              ),
            ],
          });
        }
        localStep++;
        continue;
      }

      // Case 3: If either current or next is a Favourite (or Spreads), keep each on its own solo page (1 per page, 2 per spread)
      const currentFav = current.favourite || current.priority === 'hero';
      const nextFav = next ? next.favourite || next.priority === 'hero' : false;

      // Wait: if the NEXT photo is marked "Spreads", don't trap it on a half-page unless current needs a partner and no other photos follow;
      // actually if current is Favourite and next is Spreads, give current a clean single page so next gets its 2-page spread!
      if (next && next.priority === 'hero' && allowDoublePageSpreads) {
        cursor++;
        const useBleed = allowFullBleed && current.favourite;
        const rect = useBleed
          ? { x: 0, y: 0, w: 100, h: 100 }
          : fitRectInBox(current, project, 11, 11, 78, 78, widthMm, heightMm, 'center');
        spreads.push({
          id: `sp_${crypto.randomUUID().slice(0, 8)}`,
          index: spreads.length,
          kind: 'single-right',
          title: `${group.folder} · Solo Plate`,
          chapter: group.folder,
          editorialRationale: 'Solo page preceding a full 2-page spread.',
          items: [
            makeItem(
              current,
              project,
              rect.x,
              rect.y,
              rect.w,
              rect.h,
              useBleed,
              1,
              useBleed ? 'single-page' : undefined
            ),
          ],
        });
        localStep++;
        continue;
      }

      // Case 4: Standard 2-page spread inside this folder
      const perPageMax = preferSinglePhotoPages
        ? 1
        : Math.max(1, Math.min(10, Math.round(maxPhotosPerPage || 4)));

      // Count how many consecutive non-hero photos are available starting at cursor
      let stdRun = 0;
      for (let k = 0; k < remaining; k++) {
        const cand = list[cursor + k];
        if (cand.priority === 'hero') break;
        if (k > 0 && (cand.favourite || cand.priority === 'favourite')) break;
        stdRun++;
      }

      let leftCount = 1;
      let rightCount = 1;

      if (perPageMax === 1 || stdRun <= 2 || currentFav || nextFav) {
        // Keep Favourite on its own solo page; if followed by >= 3 standard photos and perPageMax >= 2, pack right page
        if (current.favourite && !nextFav && perPageMax >= 2 && stdRun >= 3) {
          leftCount = 1;
          rightCount = Math.min(perPageMax, stdRun - 1);
          if (stdRun - (leftCount + rightCount) === 1 && rightCount > 2) {
            rightCount -= 1;
          }
        } else {
          leftCount = 1;
          rightCount = 1;
        }
      } else {
        // Multi-photo layout honoring perPageMax (up to 10 photos on a single page)
        const targetHigh = Math.min(perPageMax, stdRun - 1);
        const targetMid = Math.max(2, Math.ceil(perPageMax * 0.6));

        if (stdRun === 3) {
          if (localStep % 2 === 0) {
            leftCount = 1;
            rightCount = Math.min(perPageMax, 2);
          } else {
            leftCount = Math.min(perPageMax, 2);
            rightCount = 1;
          }
        } else if (stdRun === 4) {
          if (perPageMax >= 3 && localStep % 2 === 0) {
            leftCount = 1;
            rightCount = 3;
          } else {
            leftCount = 2;
            rightCount = 2;
          }
        } else if (stdRun === 5) {
          if (perPageMax >= 4 && localStep % 2 === 0) {
            leftCount = 1;
            rightCount = 4;
          } else {
            leftCount = Math.min(perPageMax, 2);
            rightCount = Math.min(perPageMax, 3);
          }
        } else {
          // 6+ consecutive standard photos: showcase up to perPageMax on one page cleanly
          const highOnRight = localStep % 2 === 0;
          const highSide = targetHigh;
          const availForOther = stdRun - highSide;
          let otherSide = Math.min(
            perPageMax,
            Math.max(1, availForOther <= perPageMax ? availForOther : targetMid)
          );
          // Avoid leaving a single non-fav photo stranded right after this spread
          if (stdRun - (highSide + otherSide) === 1) {
            if (otherSide + 1 <= perPageMax) otherSide += 1;
            else if (otherSide > 2) otherSide -= 1;
          }
          leftCount = highOnRight ? otherSide : highSide;
          rightCount = highOnRight ? highSide : otherSide;
        }
      }

      const batchCount = Math.min(remaining, leftCount + rightCount);
      const batch = list.slice(cursor, cursor + batchCount);
      cursor += batch.length;

      const items: SpreadPhotoItem[] = [];
      let rationale = '';

      if (batch.length === 2) {
        const [p1, p2] = batch;
        if ((p1.favourite || p2.favourite) && allowFullBleed && localStep % 2 === 0) {
          if (p1.favourite) {
            items.push(makeItem(p1, project, 0, 0, 50, 100, true, 1, 'left-page'));
            const r2 = fitRectInBox(p2, project, 57, 14, 36, 72, spreadWMm, heightMm, 'center');
            items.push(makeItem(p2, project, r2.x, r2.y, r2.w, r2.h, false, 2));
            rationale = 'Favourite photo on a dedicated full-bleed solo page paired with a facing photo.';
          } else {
            const r1 = fitRectInBox(p1, project, 7, 14, 36, 72, spreadWMm, heightMm, 'center');
            items.push(makeItem(p1, project, r1.x, r1.y, r1.w, r1.h, false, 1));
            items.push(makeItem(p2, project, 50, 0, 50, 100, true, 2, 'right-page'));
            rationale = 'Framed photo paired with a Favourite full-bleed solo page.';
          }
        } else if (allowAsymmetry && localStep % 3 === 1) {
          const r1 = fitRectInBox(p1, project, 5, 10, 40, 80, spreadWMm, heightMm, 'left');
          const r2 = fitRectInBox(p2, project, 58, 22, 33, 56, spreadWMm, heightMm, 'right');
          items.push(makeItem(p1, project, r1.x, r1.y, r1.w, r1.h, false, 1));
          items.push(makeItem(p2, project, r2.x, r2.y, r2.w, r2.h, false, 2));
          rationale = 'Chronological pairing with asymmetrical scale contrast.';
        } else {
          const r1 = fitRectInBox(p1, project, 6, 12, 38, 76, spreadWMm, heightMm, 'center');
          const r2 = fitRectInBox(p2, project, 56, 12, 38, 76, spreadWMm, heightMm, 'center');
          items.push(makeItem(p1, project, r1.x, r1.y, r1.w, r1.h, false, 1));
          items.push(makeItem(p2, project, r2.x, r2.y, r2.w, r2.h, false, 2));
          rationale =
            p1.favourite || p2.favourite
              ? 'Favourite solo page paired with the next chronological photograph in this folder.'
              : 'Chronological facing diptych within folder.';
        }
      } else {
        // Tight collage packing inside each multi-photo page with busyness-driven frame sizes
        const actualLeft = Math.min(leftCount, batch.length - 1);
        const leftPhotos = batch.slice(0, actualLeft);
        const rightPhotos = batch.slice(actualLeft);
        const collageGapMm = Math.max(1.0, Math.min(2.0, (project.globalDesign?.gapMm ?? 8) * 0.2));

        const leftBounds =
          leftPhotos.length === 1
            ? { xPct: 4.5, yPct: 9, wPct: 41.5, hPct: 82 }
            : { xPct: 3.4, yPct: 5.5, wPct: 44.8, hPct: 89 };
        const rightBounds =
          rightPhotos.length === 1
            ? { xPct: 54, yPct: 9, wPct: 41.5, hPct: 82 }
            : { xPct: 51.8, yPct: 5.5, wPct: 44.8, hPct: 89 };

        items.push(
          ...packCollagePhotosIntoBounds(
            leftPhotos,
            project,
            leftBounds,
            spreadWMm,
            heightMm,
            collageGapMm,
            localStep,
            0
          ),
          ...packCollagePhotosIntoBounds(
            rightPhotos,
            project,
            rightBounds,
            spreadWMm,
            heightMm,
            collageGapMm,
            localStep + 1,
            leftPhotos.length
          )
        );
        rationale = `Chronological ${batch.length}-photo collage (${leftPhotos.length} left, ${rightPhotos.length} right) within ${group.folder} sized by visual busyness with tight ${collageGapMm.toFixed(1)}mm spacing.`;
      }

      spreads.push({
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: spreads.length,
        kind: 'spread',
        title: `${group.folder} · Spread ${localStep + 1}`,
        chapter: group.folder,
        editorialRationale: customDirectionNote ? `${rationale} (${customDirectionNote})` : rationale,
        items,
      });
      localStep++;
      if (cursor < list.length) {
        flushGroupsBefore(list[cursor].sortTimestamp);
      }
    }

    flushGroupsBefore(null);
  });

  for (const rg of resolvedSpreadGroups) {
    emitSpreadGroup(rg);
  }

  return sanitizeSpreadsNoBlankFacingPages(spreads);
}

/**
 * Generates ONLY the strongest, highest-scoring creative highlight suggestions
 * across the 6 requested categories so the user can choose which to include.
 */
export function generateCuratedSuggestions(
  project: BookProject,
  allInputPhotos: LibraryPhoto[],
  passedBgTextures: LibraryPhoto[] = []
): LayoutSuggestion[] {
  const regularPhotosInput = allInputPhotos.filter((p) => !p.isBackgroundTexture);
  const bgTextures =
    passedBgTextures.length > 0
      ? passedBgTextures.filter((p) => p.status === 'online')
      : allInputPhotos.filter((p) => Boolean(p.isBackgroundTexture) && p.status === 'online');
  if (regularPhotosInput.length === 0) return [];
  const { widthMm, heightMm } = project.format;
  const spreadWMm = widthMm * 2;
  const candidates: LayoutSuggestion[] = [];

  const addCandidate = (s: LayoutSuggestion) => {
    const fixed = sanitizeSpreadsNoBlankFacingPages([s.spread])[0];
    candidates.push({ ...s, spread: fixed });
  };

  // 0. Custom Spread Groups selected by the user in the Photos tab (never mixed with other photos)
  const resolvedSpreadGroups = resolveValidSpreadGroups(project, regularPhotosInput);
  const groupedPhotoIds = new Set<string>();
  for (const rg of resolvedSpreadGroups) {
    for (const ph of rg.photos) groupedPhotoIds.add(ph.id);
    addCandidate({
      id: `sug_group_${rg.id}`,
      category: 'double-page-spread',
      title: `${rg.name} · ${rg.photos.length} ${rg.photos.length === 1 ? 'Photo' : 'Photos'}`,
      reason: `Your grouped selection (${rg.photos.map((p) => p.filename).join(', ')}) arranged together on its own spread with no other photos.`,
      score: 100,
      anchorFolder: rg.anchorFolder,
      anchorTimestamp: rg.anchorTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: rg.name,
        chapter: rg.anchorFolder,
        editorialRationale: 'User-selected Spread Group containing exclusively the grouped photographs.',
        items: buildSpreadItemsForCustomGroup(rg.photos, project, spreadWMm, heightMm),
      },
    });
  }

  // Keep grouped photos strictly isolated so automatic suggestions never mix them with other photos
  const photos = regularPhotosInput.filter((p) => !groupedPhotoIds.has(p.id));
  const groups = groupByFolderChronological(photos);

  // 1a. Full-Bleed Double Pages (panoramic or Spreads-marked photos filling both pages edge-to-edge)
  const usedDoubleBleedIds = new Set<string>();
  const doubleBleedPicks = photos
    .map((ph) => {
      const ratio = getEffectiveRatio(ph, project.photoOverrides[ph.id]?.crop);
      const targetSpreadRatio = spreadWMm / Math.max(1, heightMm);
      const ratioDelta = Math.abs(ratio - targetSpreadRatio);
      const isHero = ph.priority === 'hero';
      const minDim = Math.min(ph.width, ph.height);
      let score = 0;
      if (isHero) score += 42;
      if (ratio >= 1.35) score += 30;
      else if (ratio >= 1.15) score += 16;
      if (ratioDelta < 0.35) score += 10;
      if (ph.width >= 2400) score += 22;
      else if (ph.width >= 1500) score += 14;
      if (minDim < 700) score -= 25;
      return { ph, ratio, score };
    })
    .filter((x) => x.score >= 56)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const { ph, ratio, score } of doubleBleedPicks) {
    usedDoubleBleedIds.add(ph.id);
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'full-bleed-double',
      title: `${ph.filename} — Full-Bleed Double Page`,
      reason:
        ph.priority === 'hero'
          ? `Marked as Spreads · ${ph.width}×${ph.height}px (${ratio.toFixed(2)} aspect) fills both facing pages edge-to-edge.`
          : `Wide ${ratio.toFixed(2)} framing & ${ph.width}×${ph.height}px detail holds up seamlessly across a 2-page full bleed.`,
      score: Math.min(99, score),
      anchorFolder: ph.folderPath || 'Library Root',
      anchorTimestamp: ph.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: `${ph.folderPath || 'Spread'} · Full-Bleed Double`,
        chapter: ph.folderPath || undefined,
        editorialRationale: 'Curated full-bleed 2-page spread spanning edge-to-edge.',
        items: [makeItem(ph, project, 0, 0, 100, 100, true, 1, 'spread')],
      },
    });
  }

  // 1b. Full-Bleed Single Pages (edge-to-edge 1-page plates matching page proportions cleanly)
  const pageTargetRatio = widthMm / Math.max(1, heightMm);
  const singleBleedPicks = photos
    .filter((ph) => !usedDoubleBleedIds.has(ph.id))
    .map((ph) => {
      const ratio = getEffectiveRatio(ph, project.photoOverrides[ph.id]?.crop);
      const ratioFit = Math.max(0, 32 - Math.abs(ratio - pageTargetRatio) * 35);
      const isFav = ph.favourite || ph.priority === 'favourite';
      const minDim = Math.min(ph.width, ph.height);
      let score = ratioFit;
      if (isFav) score += 28;
      if (minDim >= 1800) score += 26;
      else if (minDim >= 1100) score += 16;
      else if (minDim < 700) score -= 22;
      if (ph.avgLuminance >= 20 && ph.avgLuminance <= 82) score += 8;
      return { ph, ratio, score: Math.round(score) };
    })
    .filter((x) => x.score >= 54)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const { ph, ratio, score } of singleBleedPicks) {
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'full-bleed-single',
      title: `${ph.filename} — Full-Bleed Single Page`,
      reason: `Aspect (${ratio.toFixed(2)}) matches a single page cleanly (${ph.width}×${ph.height}px) for edge-to-edge impact without heavy cropping.`,
      score: Math.min(98, score),
      anchorFolder: ph.folderPath || 'Library Root',
      anchorTimestamp: ph.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'single-right',
        title: `${ph.folderPath || 'Page'} · Full-Bleed Single`,
        chapter: ph.folderPath || undefined,
        editorialRationale: 'Edge-to-edge single-page full bleed.',
        items: [makeItem(ph, project, 0, 0, 100, 100, true, 1, 'single-page')],
      },
    });
  }

  // 1c. Editorial Spreads (framed 2-page gallery spreads & sequential 2-page compositions)
  const editorialSpreadPool = photos
    .filter((ph) => ph.priority === 'hero' || !usedDoubleBleedIds.has(ph.id))
    .map((ph) => {
      const ratio = getEffectiveRatio(ph, project.photoOverrides[ph.id]?.crop);
      let score = 40;
      if (ph.priority === 'hero') score += 32;
      else if (ph.favourite) score += 18;
      if (ratio >= 1.2) score += 22;
      if (ph.width >= 1600) score += 12;
      return { ph, ratio, score };
    })
    .filter((x) => x.score >= 60)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const { ph, ratio, score } of editorialSpreadPool) {
    const r = fitRectInBox(ph, project, 10, 10, 80, 80, spreadWMm, heightMm, 'center');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'double-page-spread',
      title: `${ph.filename} — Framed Gallery Spread`,
      reason: `Wide ${ratio.toFixed(2)} composition framed generously across both pages with quiet archival margins.`,
      score: Math.min(97, score),
      anchorFolder: ph.folderPath || 'Library Root',
      anchorTimestamp: ph.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: `${ph.folderPath || 'Spread'} · Gallery Spread`,
        chapter: ph.folderPath || undefined,
        editorialRationale: 'Wide gallery plate framed with balanced two-page margins.',
        items: [makeItem(ph, project, r.x, r.y, r.w, r.h, false, 1)],
      },
    });
  }

  for (const group of groups) {
    if (group.items.length >= 3) {
      const [p1, p2, p3] = group.items.slice(0, 3);
      const r1 = fitRectInBox(p1, project, 5, 10, 41, 80, spreadWMm, heightMm, 'center');
      const r2 = fitRectInBox(p2, project, 54, 10, 40, 38, spreadWMm, heightMm, 'center');
      const r3 = fitRectInBox(p3, project, 54, 52, 40, 38, spreadWMm, heightMm, 'center');
      addCandidate({
        id: `sug_${crypto.randomUUID().slice(0, 8)}`,
        category: 'double-page-spread',
        title: `${group.folder} · 3-Photo Narrative Spread`,
        reason: `Pairs one anchor photograph on the left with two sequential moments stacked on the right.`,
        score: 84,
        anchorFolder: group.folder,
        anchorTimestamp: p1.sortTimestamp,
        spread: {
          id: `sp_${crypto.randomUUID().slice(0, 8)}`,
          index: 0,
          kind: 'spread',
          title: `${group.folder} · Narrative Spread`,
          chapter: group.folder,
          editorialRationale: 'Structured three-photo chronological spread.',
          items: [
            makeItem(p1, project, r1.x, r1.y, r1.w, r1.h, false, 1),
            makeItem(p2, project, r2.x, r2.y, r2.w, r2.h, false, 2),
            makeItem(p3, project, r3.x, r3.y, r3.w, r3.h, false, 3),
          ],
        },
      });
      break;
    }
  }

  // 1d. Extreme Crops & Panoramas (wide cinema/panoramic letterbox crops across 2-page spreads)
  const panoPool = photos
    .map((ph) => {
      const baseRatio = ph.width / Math.max(1, ph.height);
      let score = 45;
      if (ph.width >= 2600) score += 26;
      else if (ph.width >= 1800) score += 16;
      else if (ph.width < 1200) score -= 25;
      if (baseRatio >= 1.25) score += 14;
      if (ph.priority === 'hero' || ph.favourite) score += 12;
      return { ph, baseRatio, score };
    })
    .filter((x) => x.score >= 62)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  panoPool.forEach(({ ph, score }, idx) => {
    // True panoramic aspect ratio (~3.0:1 to 3.8:1) without squeezing or vertical mismatch
    const srcRatio = ph.width / Math.max(1, ph.height);
    const targetPanoRatio = Math.max(2.9, Math.min(3.8, Math.max(srcRatio * 2.1, 3.1)));
    const panoCropHeight = Number(Math.max(0.18, Math.min(0.62, srcRatio / targetPanoRatio)).toFixed(3));
    const panoCrop: CropState = {
      x: 0,
      y: Number(((1 - panoCropHeight) / 2).toFixed(3)),
      width: 1,
      height: panoCropHeight,
      aspectRatioPreset: 'free',
      rotation: 0,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
    };
    const croppedRatio = (ph.width * panoCrop.width) / Math.max(1, ph.height * panoCrop.height);
    const fullBleedBand = idx === 0;
    if (fullBleedBand) {
      const bandHMm = spreadWMm / Math.max(1, croppedRatio);
      const bandHPct = Number(((bandHMm / heightMm) * 100).toFixed(2));
      const bandYPct = Number(((100 - bandHPct) / 2).toFixed(2));
      addCandidate({
        id: `sug_${crypto.randomUUID().slice(0, 8)}`,
        category: 'panoramic-crop',
        title: `${ph.filename} — Ultra-Wide Bleed Panorama`,
        reason: `Extreme ${croppedRatio.toFixed(1)}:1 letterbox crop spans edge-to-edge across both pages with stark architectural whitespace above and below.`,
        score: Math.min(97, score + 6),
        anchorFolder: ph.folderPath || 'Library Root',
        anchorTimestamp: ph.sortTimestamp,
        spread: {
          id: `sp_${crypto.randomUUID().slice(0, 8)}`,
          index: 0,
          kind: 'spread',
          title: `${ph.folderPath || 'Spread'} · Panoramic Crop`,
          chapter: ph.folderPath || undefined,
          editorialRationale: 'Extreme panoramic crop ribbon spanning full spread width.',
          items: [
            makeItem(ph, project, 0, bandYPct, 100, bandHPct, true, 1, 'spread', undefined, panoCrop),
          ],
        },
      });
    } else {
      const r = fitRectInBox(ph, project, 5, 16, 90, 68, spreadWMm, heightMm, 'center', panoCrop);
      addCandidate({
        id: `sug_${crypto.randomUUID().slice(0, 8)}`,
        category: 'panoramic-crop',
        title: `${ph.filename} — Cinematic Strip Crop`,
        reason: `Non-destructive ${croppedRatio.toFixed(1)}:1 panoramic slice removes distracting top/bottom edges and turns a standard frame into a wide focal strip.`,
        score: Math.min(95, score),
        anchorFolder: ph.folderPath || 'Library Root',
        anchorTimestamp: ph.sortTimestamp,
        spread: {
          id: `sp_${crypto.randomUUID().slice(0, 8)}`,
          index: 0,
          kind: 'spread',
          title: `${ph.folderPath || 'Spread'} · Cinema Crop`,
          chapter: ph.folderPath || undefined,
          editorialRationale: 'Framed ultra-wide panoramic crop across both pages.',
          items: [
            makeItem(ph, project, r.x, r.y, r.w, r.h, false, 1, undefined, undefined, panoCrop),
          ],
        },
      });
    }
  });

  // Per-folder pair/group analysis so suggestions respect folder context cleanly
  const colorPairs: Array<{ a: LibraryPhoto; b: LibraryPhoto; dist: number; score: number }> = [];
  const contrastPairs: Array<{ a: LibraryPhoto; b: LibraryPhoto; lumDiff: number; score: number }> = [];
  const asymPairs: Array<{ a: LibraryPhoto; b: LibraryPhoto; ratioDiff: number; score: number }> = [];
  const experimentalList: Array<{ ph: LibraryPhoto[]; mode: 'dark-solo' | 'overlap-trio'; score: number }> = [];

  for (const group of groups) {
    const list = group.items;

    // Pairwise analysis inside folder (capped window for fast O(N) on huge libraries)
    const sample = list.slice(0, 80);
    for (let i = 0; i < sample.length; i++) {
      for (let j = i + 1; j < Math.min(sample.length, i + 18); j++) {
        const a = sample[i];
        const b = sample[j];
        const dist = colorDistance(a, b);
        const lumDiff = Math.abs(a.avgLuminance - b.avgLuminance);
        const rA = getEffectiveRatio(a, project.photoOverrides[a.id]?.crop);
        const rB = getEffectiveRatio(b, project.photoOverrides[b.id]?.crop);
        const ratioDiff = Math.abs(rA - rB);

        // Color relationship candidate
        if (dist <= 65 && (a.colorTemperature === b.colorTemperature || dist <= 40)) {
          const score = Math.round(Math.max(70, Math.min(98, 102 - dist * 0.5)));
          colorPairs.push({ a, b, dist, score });
        }

        // Contrasting pictures candidate
        const tempClash =
          (a.colorTemperature === 'warm' && b.colorTemperature === 'cool') ||
          (a.colorTemperature === 'cool' && b.colorTemperature === 'warm');
        if (lumDiff >= 26 || (tempClash && dist >= 110)) {
          const score = Math.round(
            Math.min(98, 52 + lumDiff * 0.75 + (tempClash ? 18 : 0) + Math.min(16, dist / 18))
          );
          if (score >= 76) {
            contrastPairs.push({ a, b, lumDiff, score });
          }
        }

        // Asymmetrical candidate (distinct aspect ratios + cohesive tone)
        if (ratioDiff >= 0.42 && dist <= 130) {
          const score = Math.round(Math.min(97, 68 + ratioDiff * 24 - dist * 0.1));
          if (score >= 76) {
            asymPairs.push({ a, b, ratioDiff, score });
          }
        }
      }
    }

    // Tight-spaced Busyness-Weighted Collage Spread (5–12 photos from same folder)
    if (list.length >= 5) {
      const batch = list.slice(0, Math.min(12, list.length));
      const collageGapMm = 1.4;
      const leftCount = Math.ceil(batch.length / 2);
      const leftPhotos = batch.slice(0, leftCount);
      const rightPhotos = batch.slice(leftCount);

      const items: SpreadPhotoItem[] = [
        ...packCollagePhotosIntoBounds(
          leftPhotos,
          project,
          { xPct: 3.2, yPct: 5, wPct: 45.2, hPct: 90 },
          spreadWMm,
          heightMm,
          collageGapMm,
          0,
          0
        ),
        ...packCollagePhotosIntoBounds(
          rightPhotos,
          project,
          { xPct: 51.6, yPct: 5, wPct: 45.2, hPct: 90 },
          spreadWMm,
          heightMm,
          collageGapMm,
          1,
          leftPhotos.length
        ),
      ];

      const score = Math.min(96, 80 + batch.length);
      addCandidate({
        id: `sug_${crypto.randomUUID().slice(0, 8)}`,
        category: 'collage',
        title: `${group.folder} · ${batch.length}-Photo Collage Spread`,
        reason: `${batch.length} moments from "${group.folder}" packed tightly (${collageGapMm}mm gap) with larger frames for visually busy scenes and smaller frames for calmer shots.`,
        score,
        anchorFolder: group.folder,
        anchorTimestamp: batch[0].sortTimestamp,
        spread: {
          id: `sp_${crypto.randomUUID().slice(0, 8)}`,
          index: 0,
          kind: 'spread',
          title: `${group.folder} · Collage (${batch.length})`,
          chapter: group.folder,
          editorialRationale: `Tight-spaced ${batch.length}-photo collage weighted by visual busyness.`,
          items,
        },
      });
    }

    // Experimental: dark dramatic gallery plates or layered overlapping trio
    const darkPhotos = list.filter((p) => p.avgLuminance <= 36);
    if (darkPhotos.length >= 2) {
      const pair = darkPhotos.slice(0, 2);
      const score = Math.round(Math.min(95, 80 + (36 - pair[0].avgLuminance) * 0.4));
      experimentalList.push({ ph: pair, mode: 'dark-solo', score });
    } else if (list.length >= 3) {
      const trio = list.slice(0, 3);
      const lSpread = Math.max(...trio.map((p) => p.avgLuminance)) - Math.min(...trio.map((p) => p.avgLuminance));
      if (lSpread >= 25) {
        experimentalList.push({ ph: trio, mode: 'overlap-trio', score: Math.min(92, Math.round(70 + lSpread * 0.45)) });
      }
    }
  }

  // Contrast-driven Collage Spread mixing busiest & calmest photographs across the book
  const collageCountSoFar = candidates.filter((c) => c.category === 'collage').length;
  if (photos.length >= 6 && collageCountSoFar < 2) {
    const byBusy = [...photos].sort((a, b) => getPhotoBusyness(b) - getPhotoBusyness(a));
    const targetCount = Math.min(10, byBusy.length);
    const chosen: LibraryPhoto[] = [];
    let lo = 0;
    let hi = byBusy.length - 1;
    while (chosen.length < targetCount && lo <= hi) {
      chosen.push(byBusy[lo++]);
      if (chosen.length < targetCount && lo <= hi) {
        chosen.push(byBusy[hi--]);
      }
    }
    const leftPhotos: LibraryPhoto[] = [];
    const rightPhotos: LibraryPhoto[] = [];
    for (let k = 0; k < chosen.length; k += 2) {
      const pair = chosen.slice(k, k + 2);
      if ((k / 2) % 2 === 0) {
        leftPhotos.push(...pair);
      } else {
        rightPhotos.push(...pair);
      }
    }
    const collageGapMm = 1.4;
    const items: SpreadPhotoItem[] = [
      ...packCollagePhotosIntoBounds(
        leftPhotos,
        project,
        { xPct: 3.2, yPct: 5, wPct: 45.2, hPct: 90 },
        spreadWMm,
        heightMm,
        collageGapMm,
        2,
        0
      ),
      ...packCollagePhotosIntoBounds(
        rightPhotos,
        project,
        { xPct: 51.6, yPct: 5, wPct: 45.2, hPct: 90 },
        spreadWMm,
        heightMm,
        collageGapMm,
        3,
        leftPhotos.length
      ),
    ];
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'collage',
      title: `Visual Rhythm Collage · ${chosen.length} Photos`,
      reason: `Tight-spaced (${collageGapMm}mm gap) collage contrasting high-detail busy scenes in large frames with calmer minimalist shots in smaller companion frames.`,
      score: 91,
      anchorFolder: chosen[0]?.folderPath || 'Library Root',
      anchorTimestamp: chosen[0]?.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: `Visual Rhythm Collage (${chosen.length})`,
        chapter: chosen[0]?.folderPath || undefined,
        editorialRationale: `Busyness-weighted collage with tight ${collageGapMm}mm spacing.`,
        items,
      },
    });
  }

  // Pick top 2 non-overlapping Color Relationships
  const usedColorIds = new Set<string>();
  for (const pair of colorPairs.sort((x, y) => y.score - x.score)) {
    if (usedColorIds.has(pair.a.id) || usedColorIds.has(pair.b.id)) continue;
    usedColorIds.add(pair.a.id);
    usedColorIds.add(pair.b.id);
    const r1 = fitRectInBox(pair.a, project, 6, 12, 38, 76, spreadWMm, heightMm, 'center');
    const r2 = fitRectInBox(pair.b, project, 56, 12, 38, 76, spreadWMm, heightMm, 'center');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'color-relationships',
      title: `Colour Harmony · ${pair.a.filename} + ${pair.b.filename}`,
      reason: `Shared ${pair.a.colorTemperature} tonal palette (${pair.a.dominantColors[0] || ''} & ${pair.b.dominantColors[0] || ''}) creates strong facing dialogue.`,
      score: pair.score,
      anchorFolder: pair.a.folderPath || 'Library Root',
      anchorTimestamp: pair.a.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: 'Colour Harmony Diptych',
        chapter: pair.a.folderPath || undefined,
        editorialRationale: 'Facing diptych curated for colour harmony.',
        items: [
          makeItem(pair.a, project, r1.x, r1.y, r1.w, r1.h, false, 1),
          makeItem(pair.b, project, r2.x, r2.y, r2.w, r2.h, false, 2),
        ],
      },
    });
    if (usedColorIds.size >= 4) break;
  }

  // Pick top 2 Contrasting Pictures
  const usedContrastIds = new Set<string>();
  for (const pair of contrastPairs.sort((x, y) => y.score - x.score)) {
    if (usedContrastIds.has(pair.a.id) || usedContrastIds.has(pair.b.id)) continue;
    usedContrastIds.add(pair.a.id);
    usedContrastIds.add(pair.b.id);
    const r1 = fitRectInBox(pair.a, project, 5, 11, 40, 78, spreadWMm, heightMm, 'center');
    const r2 = fitRectInBox(pair.b, project, 55, 11, 40, 78, spreadWMm, heightMm, 'center');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'contrasting',
      title: `High Contrast · ${pair.a.filename} vs ${pair.b.filename}`,
      reason: `Strong ${pair.lumDiff}% brightness & ${pair.a.colorTemperature}/${pair.b.colorTemperature} tone contrast across facing pages.`,
      score: pair.score,
      anchorFolder: pair.a.folderPath || 'Library Root',
      anchorTimestamp: pair.a.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: 'Contrasting Diptych',
        chapter: pair.a.folderPath || undefined,
        editorialRationale: 'Curated light-and-tone contrasting spread.',
        items: [
          makeItem(pair.a, project, r1.x, r1.y, r1.w, r1.h, false, 1),
          makeItem(pair.b, project, r2.x, r2.y, r2.w, r2.h, false, 2),
        ],
      },
    });
    if (usedContrastIds.size >= 4) break;
  }

  // Pick top 2 Asymmetrical spreads
  const usedAsymIds = new Set<string>();
  for (const pair of asymPairs.sort((x, y) => y.score - x.score)) {
    if (usedAsymIds.has(pair.a.id) || usedAsymIds.has(pair.b.id)) continue;
    usedAsymIds.add(pair.a.id);
    usedAsymIds.add(pair.b.id);
    const r1 = fitRectInBox(pair.a, project, 4, 8, 42, 84, spreadWMm, heightMm, 'left');
    const r2 = fitRectInBox(pair.b, project, 60, 28, 30, 48, spreadWMm, heightMm, 'right');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'asymmetrical',
      title: `Asymmetric Scale · ${pair.a.filename} + ${pair.b.filename}`,
      reason: `Strong shape contrast between anchor plate and quiet inset creates editorial tension and breathing room.`,
      score: pair.score,
      anchorFolder: pair.a.folderPath || 'Library Root',
      anchorTimestamp: pair.a.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: 'Asymmetric Composition',
        chapter: pair.a.folderPath || undefined,
        editorialRationale: 'Curated asymmetrical two-page scale contrast.',
        items: [
          makeItem(pair.a, project, r1.x, r1.y, r1.w, r1.h, false, 1),
          makeItem(pair.b, project, r2.x, r2.y, r2.w, r2.h, false, 2),
        ],
      },
    });
    if (usedAsymIds.size >= 4) break;
  }

  // 1e. Color-Matched Page Backgrounds (tinted paper & deep grounds pulled from the images on the page)
  const bgPicks = [...photos]
    .map((ph) => {
      const base = pickChromaticColor(ph.dominantColors);
      const [r, g, b] = hexToRgbTuple(base);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      let score = 56 + Math.min(28, sat * 0.35);
      if (ph.favourite || ph.priority === 'hero') score += 10;
      if (ph.width >= 1600) score += 6;
      return { ph, base, sat, score: Math.round(score) };
    })
    .sort((a, b) => b.score - a.score);

  // Contrasting-Color Two-Side Spreads (facing pages in distinct contrasting hues pulled from the images)
  const allContrastCandidates: Array<{
    a: LibraryPhoto;
    b: LibraryPhoto;
    hueDiff: number;
    leftHex: string;
    rightHex: string;
    score: number;
  }> = [];
  const allSameSatCandidates: Array<{
    a: LibraryPhoto;
    b: LibraryPhoto;
    hueDiff: number;
    sharedSat: number;
    leftHex: string;
    rightHex: string;
    score: number;
  }> = [];

  for (let i = 0; i < photos.length; i++) {
    const a = photos[i];
    const baseA = pickChromaticColor(a.dominantColors);
    const [hA, sA] = hexToHsl(baseA);
    for (let j = i + 1; j < photos.length; j++) {
      const b = photos[j];
      const baseB = pickChromaticColor(b.dominantColors);
      const [hB, sB] = hexToHsl(baseB);
      const hueDiff = hueDistanceDeg(hA, hB);
      const sameFolderBonus = a.folderPath === b.folderPath ? 6 : 0;

      // Contrasting color sides: strong hue opposition (>= 75°) or warm/cool contrast
      if (hueDiff >= 75 || (a.colorTemperature !== b.colorTemperature && hueDiff >= 40)) {
        const satA = Math.max(24, Math.min(54, sA * 0.72));
        const satB = Math.max(24, Math.min(54, sB * 0.72));
        // Contrast both hue and optional tonal depth on alternating pairs
        const deepRight = (i + j) % 2 === 1;
        const leftBg = hslToHex(hA, satA, deepRight ? 86 : 82);
        const rightBg = hslToHex(hB, satB, deepRight ? 24 : 80);
        const score = Math.round(Math.min(98, 66 + hueDiff * 0.16 + sameFolderBonus));
        allContrastCandidates.push({
          a,
          b,
          hueDiff,
          leftHex: leftBg,
          rightHex: rightBg,
          score,
        });
      }

      // Same-saturation color sides: distinct hues normalized to identical HSL saturation & balanced lightness
      if (hueDiff >= 28) {
        const avgSat = Math.round(Math.max(24, Math.min(52, (sA + sB) / 2)));
        const useRichMid = (i + j) % 3 === 0;
        const targetLightness = useRichMid ? 30 : 85;
        const leftBg = hslToHex(hA, avgSat, targetLightness);
        const rightBg = hslToHex(hB, avgSat, targetLightness);
        const score = Math.round(
          Math.min(97, 70 + Math.min(18, hueDiff * 0.14) + sameFolderBonus)
        );
        allSameSatCandidates.push({
          a,
          b,
          hueDiff,
          sharedSat: avgSat,
          leftHex: leftBg,
          rightHex: rightBg,
          score,
        });
      }
    }
  }

  // Emit top 3 Contrasting Two-Side Color-Matched spreads
  const usedContrastBgPairs = new Set<string>();
  let contrastCount = 0;
  for (const c of allContrastCandidates.sort((x, y) => y.score - x.score)) {
    const pairKey = [c.a.id, c.b.id].sort().join(':');
    if (usedContrastBgPairs.has(pairKey)) continue;
    usedContrastBgPairs.add(pairKey);
    const r1 = fitRectInBox(c.a, project, 6, 12, 38, 76, spreadWMm, heightMm, 'center');
    const r2 = fitRectInBox(c.b, project, 56, 12, 38, 76, spreadWMm, heightMm, 'center');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'tinted-background',
      title: `Contrasting Page Colors · ${c.a.filename} & ${c.b.filename}`,
      reason: `Left page (${c.leftHex}) and right page (${c.rightHex}) pull opposing hues (${Math.round(c.hueDiff)}° apart) from each photograph for crisp two-side color contrast.`,
      score: c.score,
      anchorFolder: c.a.folderPath || 'Library Root',
      anchorTimestamp: c.a.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: 'Contrasting Color Sides',
        chapter: c.a.folderPath || undefined,
        editorialRationale: 'Facing pages tinted with contrasting hues sampled from each photograph.',
        leftPageOverrides: { backgroundColor: c.leftHex },
        rightPageOverrides: { backgroundColor: c.rightHex },
        items: [
          makeItem(c.a, project, r1.x, r1.y, r1.w, r1.h, false, 1),
          makeItem(c.b, project, r2.x, r2.y, r2.w, r2.h, false, 2),
        ],
      },
    });
    contrastCount++;
    if (contrastCount >= 3) break;
  }

  // Emit top 3 Same-Saturation Two-Side Color-Matched spreads
  const usedSameSatPairs = new Set<string>();
  let sameSatCount = 0;
  for (const s of allSameSatCandidates.sort((x, y) => y.score - x.score)) {
    const pairKey = [s.a.id, s.b.id].sort().join(':');
    if (usedSameSatPairs.has(pairKey)) continue;
    usedSameSatPairs.add(pairKey);
    const r1 = fitRectInBox(s.a, project, 6, 12, 38, 76, spreadWMm, heightMm, 'center');
    const r2 = fitRectInBox(s.b, project, 56, 12, 38, 76, spreadWMm, heightMm, 'center');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'tinted-background',
      title: `Same-Saturation Sides (${s.sharedSat}%) · ${s.a.filename} & ${s.b.filename}`,
      reason: `Left (${s.leftHex}) and right (${s.rightHex}) sample different hues from each photo normalized to the exact same ${s.sharedSat}% saturation for balanced color weight.`,
      score: s.score,
      anchorFolder: s.a.folderPath || 'Library Root',
      anchorTimestamp: s.a.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: `Same-Saturation Facing Colors (${s.sharedSat}%)`,
        chapter: s.a.folderPath || undefined,
        editorialRationale: `Facing pages with distinct image-matched hues locked to equal ${s.sharedSat}% saturation.`,
        leftPageOverrides: { backgroundColor: s.leftHex },
        rightPageOverrides: { backgroundColor: s.rightHex },
        items: [
          makeItem(s.a, project, r1.x, r1.y, r1.w, r1.h, false, 1),
          makeItem(s.b, project, r2.x, r2.y, r2.w, r2.h, false, 2),
        ],
      },
    });
    sameSatCount++;
    if (sameSatCount >= 3) break;
  }

  // Single-page soft color-tinted plate + 2-page rich color ground spread
  if (bgPicks.length >= 1) {
    const pSingle = bgPicks[0];
    const softTint = makeSoftPageTint(pSingle.base);
    const rSingle = fitRectInBox(pSingle.ph, project, 12, 12, 76, 76, widthMm, heightMm, 'center');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'tinted-background',
      title: `Color-Matched Single Page · ${pSingle.ph.filename}`,
      reason: `Soft ${softTint} page background sampled directly from the photograph's dominant palette (${pSingle.base}) replaces stark white margins.`,
      score: Math.min(95, pSingle.score),
      anchorFolder: pSingle.ph.folderPath || 'Library Root',
      anchorTimestamp: pSingle.ph.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'single-right',
        title: `${pSingle.ph.folderPath || 'Page'} · Color-Tinted Plate`,
        chapter: pSingle.ph.folderPath || undefined,
        editorialRationale: 'Single-page plate on a paper tone sampled from the photograph.',
        rightPageOverrides: { backgroundColor: softTint },
        spreadOverrides: { backgroundColor: softTint },
        items: [
          makeItem(pSingle.ph, project, rSingle.x, rSingle.y, rSingle.w, rSingle.h, false, 1),
        ],
      },
    });
  }

  if (bgPicks.length >= 2) {
    const pairAnchor = bgPicks.find((x) => x.ph.id !== bgPicks[0].ph.id) || bgPicks[1];
    const deepBg = makeDeepPageGround(pairAnchor.base);
    const partner =
      photos.find(
        (q) =>
          q.id !== pairAnchor.ph.id &&
          (q.folderPath === pairAnchor.ph.folderPath || colorDistance(q, pairAnchor.ph) < 95)
      ) || bgPicks[0].ph;
    if (partner.id !== pairAnchor.ph.id) {
      const r1 = fitRectInBox(pairAnchor.ph, project, 6, 12, 38, 76, spreadWMm, heightMm, 'center');
      const r2 = fitRectInBox(partner, project, 56, 12, 38, 76, spreadWMm, heightMm, 'center');
      addCandidate({
        id: `sug_${crypto.randomUUID().slice(0, 8)}`,
        category: 'tinted-background',
        title: `Rich Toned Spread · ${pairAnchor.ph.filename} + ${partner.filename}`,
        reason: `Deep atmospheric ${deepBg} page color blended from ${pairAnchor.ph.filename}'s shadow palette (${pairAnchor.base}) makes highlights pop.`,
        score: Math.min(94, pairAnchor.score),
        anchorFolder: pairAnchor.ph.folderPath || 'Library Root',
        anchorTimestamp: pairAnchor.ph.sortTimestamp,
        spread: {
          id: `sp_${crypto.randomUUID().slice(0, 8)}`,
          index: 0,
          kind: 'spread',
          title: 'Rich Toned Gallery Spread',
          chapter: pairAnchor.ph.folderPath || undefined,
          editorialRationale: 'Deep color-matched spread background derived from dominant image tones.',
          spreadOverrides: { backgroundColor: deepBg },
          items: [
            makeItem(pairAnchor.ph, project, r1.x, r1.y, r1.w, r1.h, false, 1),
            makeItem(partner, project, r2.x, r2.y, r2.w, r2.h, false, 2),
          ],
        },
      });
    }
  }

  // 1f. Image-Matched Photo Borders (crisp colored borders sampled from each photo on the page)
  if (bgPicks.length >= 2) {
    const pairA = bgPicks[0].ph;
    const pairB =
      photos.find(
        (q) => q.id !== pairA.id && (q.folderPath === pairA.folderPath || colorDistance(q, pairA) < 90)
      ) || bgPicks[1].ph;
    const borderA = makeImageMatchedBorderColor(pairA);
    const borderB = makeImageMatchedBorderColor(pairB);
    const r1 = fitRectInBox(pairA, project, 6, 12, 38, 76, spreadWMm, heightMm, 'center');
    const r2 = fitRectInBox(pairB, project, 56, 12, 38, 76, spreadWMm, heightMm, 'center');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'colored-border',
      title: `Image-Matched Borders · ${pairA.filename} + ${pairB.filename}`,
      reason: `Frames each photograph with a colored border sampled directly from its palette (${borderA} & ${borderB}).`,
      score: Math.min(96, bgPicks[0].score + 2),
      anchorFolder: pairA.folderPath || 'Library Root',
      anchorTimestamp: pairA.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: 'Palette-Bordered Diptych',
        chapter: pairA.folderPath || undefined,
        editorialRationale: 'Two-page diptych with colored borders extracted from each photo.',
        items: [
          makeItem(pairA, project, r1.x, r1.y, r1.w, r1.h, false, 1, undefined, undefined, undefined, {
            enabled: true,
            widthPx: 4,
            color: borderA,
          }),
          makeItem(pairB, project, r2.x, r2.y, r2.w, r2.h, false, 2, undefined, undefined, undefined, {
            enabled: true,
            widthPx: 4,
            color: borderB,
          }),
        ],
      },
    });
  }

  if (bgPicks.length >= 1) {
    const soloPick = bgPicks.find((x, idx) => idx > 0 && x.ph.id !== bgPicks[0].ph.id) || bgPicks[0];
    const borderCol = makeImageMatchedBorderColor(soloPick.ph);
    const rSolo = fitRectInBox(soloPick.ph, project, 13, 13, 74, 74, widthMm, heightMm, 'center');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'colored-border',
      title: `Colored Frame Plate · ${soloPick.ph.filename}`,
      reason: `A bold ${borderCol} frame pulled from ${soloPick.ph.filename}'s dominant colors turns the border into a deliberate graphic accent.`,
      score: Math.min(94, soloPick.score),
      anchorFolder: soloPick.ph.folderPath || 'Library Root',
      anchorTimestamp: soloPick.ph.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'single-right',
        title: `${soloPick.ph.folderPath || 'Page'} · Color-Bordered Plate`,
        chapter: soloPick.ph.folderPath || undefined,
        editorialRationale: 'Solo page accented with a frame color sampled from the image.',
        items: [
          makeItem(soloPick.ph, project, rSolo.x, rSolo.y, rSolo.w, rSolo.h, false, 1, undefined, undefined, undefined, {
            enabled: true,
            widthPx: 4,
            color: borderCol,
          }),
        ],
      },
    });
  }

  if (bgPicks.length >= 3) {
    const trio = bgPicks.slice(0, 3).map((x) => x.ph);
    const rects = [
      fitRectInBox(trio[0], project, 4, 12, 29, 76, spreadWMm, heightMm, 'center'),
      fitRectInBox(trio[1], project, 35.5, 12, 29, 76, spreadWMm, heightMm, 'center'),
      fitRectInBox(trio[2], project, 67, 12, 29, 76, spreadWMm, heightMm, 'center'),
    ];
    const colors = trio.map((ph) => makeImageMatchedBorderColor(ph));
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'colored-border',
      title: `Color-Bordered Trio · ${trio[0].folderPath || trio[0].filename}`,
      reason: `Three gallery prints across a spread, each framed with its own image-derived color (${colors.join(', ')}).`,
      score: 91,
      anchorFolder: trio[0].folderPath || 'Library Root',
      anchorTimestamp: trio[0].sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: 'Color-Bordered Trio Spread',
        chapter: trio[0].folderPath || undefined,
        editorialRationale: 'Triptych framed with individualized image-matched colored borders.',
        items: trio.map((ph, idx) =>
          makeItem(
            ph,
            project,
            rects[idx].x,
            rects[idx].y,
            rects[idx].w,
            rects[idx].h,
            false,
            idx + 1,
            undefined,
            undefined,
            undefined,
            {
              enabled: true,
              widthPx: 4,
              color: colors[idx],
            }
          )
        ),
      },
    });
  }

  // Experimental: 5 Full-Side + Matched Colored-Background Split Spreads (alternating Left vs Right full-page)
  const usedSplitAnchors = new Set<string>();
  const splitCandidates = [...bgPicks];
  let splitAdded = 0;

  for (const anchor of splitCandidates) {
    if (usedSplitAnchors.has(anchor.ph.id)) continue;
    const pFull = anchor.ph;
    const partner =
      photos.find(
        (q) =>
          q.id !== pFull.id &&
          !usedSplitAnchors.has(q.id) &&
          (q.folderPath === pFull.folderPath || colorDistance(q, pFull) < 120)
      ) || photos.find((q) => q.id !== pFull.id);
    if (!partner) continue;

    usedSplitAnchors.add(pFull.id);
    const bleedOnLeft = splitAdded % 2 === 0;
    const matchedBg = makeSplitMatchedGround(pFull, splitAdded);
    const boxX = bleedOnLeft ? 57 : 7;
    const rInset = fitRectInBox(partner, project, boxX, 18, 36, 64, spreadWMm, heightMm, 'center');

    const fullItem = bleedOnLeft
      ? makeItem(pFull, project, 0, 0, 50, 100, true, 1, 'left-page')
      : makeItem(pFull, project, 50, 0, 50, 100, true, 1, 'right-page');
    const insetItem = makeItem(partner, project, rInset.x, rInset.y, rInset.w, rInset.h, false, 2);

    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'experimental',
      title: `Split Color Match · ${pFull.filename} + ${partner.filename}`,
      reason: `${
        bleedOnLeft ? 'Left' : 'Right'
      } full-page plate paired with a ${matchedBg} colored opposite page sampled directly from ${pFull.filename}'s palette.`,
      score: Math.min(97, 86 + Math.max(0, 5 - splitAdded)),
      anchorFolder: pFull.folderPath || 'Library Root',
      anchorTimestamp: pFull.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: `Matched Color Split · ${pFull.folderPath || pFull.filename}`,
        chapter: pFull.folderPath || undefined,
        editorialRationale: 'Full-page image opposite a colored page ground sampled directly from it.',
        spreadOverrides: { backgroundColor: matchedBg },
        leftPageOverrides: !bleedOnLeft ? { backgroundColor: matchedBg } : undefined,
        rightPageOverrides: bleedOnLeft ? { backgroundColor: matchedBg } : undefined,
        items: bleedOnLeft ? [fullItem, insetItem] : [insetItem, fullItem],
      },
    });
    splitAdded++;
    if (splitAdded >= 5) break;
  }

  // Plus 1 Cross-Gutter experimental trio if available
  const overlapExp = experimentalList.find((e) => e.mode === 'overlap-trio');
  if (overlapExp) {
    const [p1, p2, p3] = overlapExp.ph;
    const r1 = fitRectInBox(p1, project, 4, 10, 44, 78, spreadWMm, heightMm, 'left');
    const r2 = fitRectInBox(p2, project, 36, 46, 26, 42, spreadWMm, heightMm, 'center');
    const r3 = fitRectInBox(p3, project, 63, 12, 32, 60, spreadWMm, heightMm, 'right');
    addCandidate({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      category: 'experimental',
      title: `Cross-Gutter Trio · ${p1.folderPath || p1.filename}`,
      reason: `Overlapping cross-gutter rhythm breaks standard margins with dynamic visual layering.`,
      score: overlapExp.score,
      anchorFolder: p1.folderPath || 'Library Root',
      anchorTimestamp: p1.sortTimestamp,
      spread: {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'spread',
        title: 'Experimental Cross-Gutter',
        chapter: p1.folderPath || undefined,
        editorialRationale: 'Experimental layered cross-gutter triptych.',
        items: [
          makeItem(p1, project, r1.x, r1.y, r1.w, r1.h, false, 1),
          makeItem(p2, project, r2.x, r2.y, r2.w, r2.h, false, 3),
          makeItem(p3, project, r3.x, r3.y, r3.w, r3.h, false, 2),
        ],
      },
    });
  }

  // 1g. BG Texture Backgrounds (Similar Colors & Contrasting Colors from BG folder)
  if (bgTextures.length > 0 && photos.length > 0) {
    interface TextureMatchCandidate {
      photo: LibraryPhoto;
      tex: LibraryPhoto;
      harmony: 'similar' | 'contrasting';
      score: number;
      hueDiff: number;
      lumDiff: number;
      photoHex: string;
      texHex: string;
    }

    const similarMatches: TextureMatchCandidate[] = [];
    const contrastMatches: TextureMatchCandidate[] = [];

    for (const photo of photos) {
      const photoHex = pickChromaticColor(photo.dominantColors);
      const [hP, sP] = hexToHsl(photoHex);
      for (const tex of bgTextures) {
        const texHex = pickChromaticColor(tex.dominantColors);
        const [hT, sT] = hexToHsl(texHex);
        const dist = colorDistance(photo, tex);
        const hueDiff = hueDistanceDeg(hP, hT);
        const lumDiff = Math.abs(photo.avgLuminance - tex.avgLuminance);
        const tempMatch = photo.colorTemperature === tex.colorTemperature;
        const tempClash =
          (photo.colorTemperature === 'warm' && tex.colorTemperature === 'cool') ||
          (photo.colorTemperature === 'cool' && tex.colorTemperature === 'warm');
        const favBonus = photo.priority === 'hero' ? 6 : photo.favourite ? 4 : 0;

        // Similar color harmony: close chromatic distance or close hue + compatible tone
        const bothNeutral = sP < 18 && sT < 18 && lumDiff <= 32;
        if (hueDiff <= 62 || dist <= 85 || bothNeutral) {
          const similarScore = Math.round(
            Math.max(
              55,
              Math.min(
                99,
                97 - dist * 0.28 - hueDiff * 0.22 + (tempMatch ? 7 : 0) + favBonus
              )
            )
          );
          similarMatches.push({
            photo,
            tex,
            harmony: 'similar',
            score: similarScore,
            hueDiff,
            lumDiff,
            photoHex,
            texHex,
          });
        }

        // Contrasting color harmony: opposing hues, warm/cool tension, or dark/light separation
        if (hueDiff >= 70 || lumDiff >= 26 || tempClash) {
          const contrastScore = Math.round(
            Math.max(
              55,
              Math.min(
                99,
                56 +
                  Math.min(32, hueDiff * 0.21) +
                  Math.min(24, lumDiff * 0.45) +
                  (tempClash ? 12 : 0) +
                  favBonus
              )
            )
          );
          contrastMatches.push({
            photo,
            tex,
            harmony: 'contrasting',
            score: contrastScore,
            hueDiff,
            lumDiff,
            photoHex,
            texHex,
          });
        }
      }
    }

    const emitTextureCandidates = (
      pool: TextureMatchCandidate[],
      harmony: 'similar' | 'contrasting',
      maxCount: number
    ) => {
      const usedPhotoIds = new Set<string>();
      let emitted = 0;
      for (const m of pool.sort((a, b) => b.score - a.score)) {
        if (usedPhotoIds.has(m.photo.id)) continue;
        usedPhotoIds.add(m.photo.id);

        const makeSpread = emitted % 2 === 1 && photos.length >= 2;
        const partner = makeSpread
          ? photos.find(
              (q) =>
                q.id !== m.photo.id &&
                !usedPhotoIds.has(q.id) &&
                (q.folderPath === m.photo.folderPath || colorDistance(q, m.photo) < 95)
            ) || photos.find((q) => q.id !== m.photo.id)
          : undefined;

        const items = partner
          ? (() => {
              const r1 = fitRectInBox(m.photo, project, 6, 12, 38, 76, spreadWMm, heightMm, 'center');
              const r2 = fitRectInBox(partner, project, 56, 12, 38, 76, spreadWMm, heightMm, 'center');
              return [
                makeItem(m.photo, project, r1.x, r1.y, r1.w, r1.h, false, 2),
                makeItem(partner, project, r2.x, r2.y, r2.w, r2.h, false, 3),
              ];
            })()
          : (() => {
              const rSolo = fitRectInBox(m.photo, project, 12, 12, 76, 76, widthMm, heightMm, 'center');
              return [makeItem(m.photo, project, rSolo.x, rSolo.y, rSolo.w, rSolo.h, false, 2)];
            })();

        const harmonyLabel = harmony === 'similar' ? 'Similar Colors' : 'Contrasting Colors';
        const reason =
          harmony === 'similar'
            ? `Similar colors: ${m.tex.filename} (${m.texHex}) harmonizes with ${m.photo.filename} (${m.photoHex}) as an unblurred background texture (blur unchecked by default).`
            : `Contrasting colors: ${m.tex.filename} (${m.texHex}) gives ${Math.round(m.hueDiff)}° hue / ${m.lumDiff}% light contrast behind ${m.photo.filename} (${m.photoHex}) as an unblurred background texture.`;

        addCandidate({
          id: `sug_${crypto.randomUUID().slice(0, 8)}`,
          category: 'texture-background',
          textureHarmony: harmony,
          title: `${harmonyLabel} · ${m.photo.filename}${partner ? ` + ${partner.filename}` : ''} on ${m.tex.filename}`,
          reason,
          score: m.score,
          anchorFolder: m.photo.folderPath || 'Library Root',
          anchorTimestamp: m.photo.sortTimestamp,
          spread: {
            id: `sp_${crypto.randomUUID().slice(0, 8)}`,
            index: 0,
            kind: partner ? 'spread' : 'single-right',
            title: `${harmonyLabel} · ${m.tex.filename}`,
            chapter: m.photo.folderPath || undefined,
            editorialRationale: `${harmonyLabel} BG texture paired non-blurred behind framed photograph(s).`,
            blurredBackground: {
              enabled: true,
              photoId: m.tex.id,
              blurEnabled: false,
              blurAmount: 70,
              noiseAmount: 0,
              noiseScale: 1.4,
              saturation: 100,
            },
            items,
          },
        });
        emitted++;
        if (emitted >= maxCount) break;
      }
    };

    emitTextureCandidates(similarMatches, 'similar', 5);
    emitTextureCandidates(contrastMatches, 'contrasting', 5);
  }

  return candidates.sort((a, b) => b.score - a.score);
}

/**
 * Compatibility wrapper returning the chronological folder-separated layout
 * along with curated highlight suggestions.
 */
export function generateBookLayoutProposal(params: {
  project: BookProject;
  photos: LibraryPhoto[];
  bgTextures?: LibraryPhoto[];
  editorialStyle?: EditorialStyle;
  customDirectionNote?: string;
  targetSpreadIndices?: number[];
  excludePhotoIds?: string[];
}): { proposal: LayoutProposal; suggestions: LayoutSuggestion[] } {
  const {
    project,
    photos,
    bgTextures = [],
    customDirectionNote,
    targetSpreadIndices,
    excludePhotoIds,
  } = params;
  const bookPhotos = photos.filter((p) => !p.isBackgroundTexture);
  const excludedSet = new Set(excludePhotoIds || []);
  const remainingPhotos =
    excludedSet.size > 0 ? bookPhotos.filter((p) => !excludedSet.has(p.id)) : bookPhotos;
  const spreads =
    remainingPhotos.length > 0
      ? generateChronologicalFolderBook(project, remainingPhotos, customDirectionNote)
      : [];
  const suggestions = generateCuratedSuggestions(project, bookPhotos, bgTextures);

  const finalSpreads =
    Array.isArray(targetSpreadIndices) && targetSpreadIndices.length > 0
      ? spreads.slice(0, Math.max(spreads.length, Math.max(...targetSpreadIndices) + 1))
      : spreads;

  const proposal: LayoutProposal = {
    id: `prop_${crypto.randomUUID().slice(0, 8)}`,
    name: 'Chronological by Folder',
    editorialStyle: 'chronological',
    summary:
      customDirectionNote ||
      `Chronological layout across ${finalSpreads.length} spreads keeping folders separated, with ${suggestions.length} curated layout highlights.`,
    pacingNotes:
      'Folders stay separated in chronological order; Favourites receive solo pages and Spreads-marked images fill 2-page spreads.',
    createdAt: new Date().toISOString(),
    spreads: finalSpreads,
  };

  return { proposal, suggestions };
}
