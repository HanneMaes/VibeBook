import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Crop,
  Eye,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Star,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  BlurredBackgroundEffect,
  BookProject,
  BookSpread,
  CropState,
  LibraryPhoto,
  PhotoPriority,
  SpreadPhotoItem,
} from '../types/studio';
import { scopeBookCss } from '../lib/cssScoper';
import { getOriginalUrl, getThumbUrl } from '../lib/mediaUrl';
import {
  DEFAULT_BLUR_SETTINGS,
  DEFAULT_TEXTURE_BG_SETTINGS,
  getBlurredBgImgStyle,
  getNoiseOverlayStyle,
} from '../lib/blurBackground';
import { packBusynessCollage } from '../lib/collagePacker';
import {
  resolvePageDateRenderSpec,
  resolvePageDateSettings,
} from '../lib/pageDates';
import { PageCornerDateOverlay } from './PageCornerDateOverlay';

interface BookStudioViewProps {
  project: BookProject;
  defaultCss: string;
  photosMap: Record<string, LibraryPhoto>;
  activeSpreadIndex: number;
  jumpRequest?: { spreadIndex: number; itemId?: string; nonce: number } | null;
  onChangeSpreadIndex: (index: number) => void;
  onUpdateProject: (updated: BookProject) => void;
  onUpdatePhotoMeta?: (
    photoId: string,
    patch: { favourite?: boolean; priority?: PhotoPriority; userNotes?: string }
  ) => Promise<void>;
  onOpenCropForItem: (spreadId: string, item: SpreadPhotoItem) => void;
  onRegenerateSpread: (spreadIndex: number) => Promise<void>;
  onGoToGlobalSettings?: () => void;
  onGoToPrint?: () => void;
}

const DEFAULT_ITEM_CROP: CropState = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
  aspectRatioPreset: 'original',
  rotation: 0,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};

function resolveContrastFrameColor(bgHex: string | undefined, preferred: string): string {
  const bg = (bgHex || '#FFFFFF').toUpperCase();
  if (preferred.toUpperCase() !== bg) return preferred;
  const clean = bg.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 255;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 140 ? '#18181B' : '#F4F4F5';
}

function getItemPageOverride(sp: BookSpread, item: SpreadPhotoItem) {
  if (sp.kind !== 'spread') {
    return sp.rightPageOverrides || sp.leftPageOverrides || sp.spreadOverrides;
  }
  const centerX = item.xPct + item.wPct / 2;
  return (centerX < 50 ? sp.leftPageOverrides : sp.rightPageOverrides) || sp.spreadOverrides;
}

function getCroppedPhotoRatio(
  photo: LibraryPhoto | undefined,
  crop: CropState | undefined,
  rotationDeg = 0
): number {
  if (!photo) return 1.5;
  const cw = crop?.width ?? 1;
  const ch = crop?.height ?? 1;
  const base = (photo.width * cw) / Math.max(1, photo.height * ch);
  const rotSwap = Math.abs(rotationDeg) % 180 === 90;
  return rotSwap ? 1 / Math.max(0.05, base) : Math.max(0.05, base);
}

function fitProportionalRect(
  photo: LibraryPhoto | undefined,
  crop: CropState | undefined,
  rotationDeg: number,
  boxXPct: number,
  boxYPct: number,
  boxWPct: number,
  boxHPct: number,
  spreadWMm: number,
  spreadHMm: number,
  align: 'center' | 'left' | 'right' = 'center'
): { xPct: number; yPct: number; wPct: number; hPct: number } {
  const boxPhysW = (boxWPct / 100) * spreadWMm;
  const boxPhysH = (boxHPct / 100) * spreadHMm;
  const boxRatio = boxPhysW / Math.max(1, boxPhysH);
  const photoRatio = getCroppedPhotoRatio(photo, crop, rotationDeg);

  let wPct = boxWPct;
  let hPct = boxHPct;
  if (photoRatio > boxRatio) {
    const actualPhysH = boxPhysW / Math.max(0.05, photoRatio);
    hPct = (actualPhysH / spreadHMm) * 100;
  } else {
    const actualPhysW = boxPhysH * photoRatio;
    wPct = (actualPhysW / spreadWMm) * 100;
  }

  let xPct = boxXPct + (boxWPct - wPct) / 2;
  if (align === 'left') xPct = boxXPct;
  if (align === 'right') xPct = boxXPct + (boxWPct - wPct);
  const yPct = boxYPct + (boxHPct - hPct) / 2;

  return {
    xPct: Number(xPct.toFixed(2)),
    yPct: Number(yPct.toFixed(2)),
    wPct: Number(wPct.toFixed(2)),
    hPct: Number(hPct.toFixed(2)),
  };
}

function getEffectiveBleedScope(
  item: SpreadPhotoItem,
  spreadKind: BookSpread['kind']
): 'off' | 'left-page' | 'right-page' | 'single-page' | 'spread' {
  if (!item.fullBleed) return 'off';
  if (item.fullBleedScope) return item.fullBleedScope;
  if (spreadKind !== 'spread') return 'single-page';
  if (item.wPct >= 90) return 'spread';
  return item.xPct + item.wPct / 2 < 50 ? 'left-page' : 'right-page';
}

function computeCroppedImgLayout(
  photo: LibraryPhoto,
  crop: CropState,
  frameWPct: number,
  frameHPct: number,
  spreadWMm: number,
  spreadHMm: number
): React.CSSProperties {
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

type CrossMoveTarget =
  | { type: 'spread'; spreadId: string; spreadIndex: number; clientX: number; clientY: number }
  | { type: 'insert'; insertIdx: number; kind: 'single-right' | 'spread' };

export const BookStudioView: React.FC<BookStudioViewProps> = ({
  project,
  defaultCss,
  photosMap,
  activeSpreadIndex,
  jumpRequest,
  onChangeSpreadIndex,
  onUpdateProject,
  onUpdatePhotoMeta,
  onOpenCropForItem,
  onRegenerateSpread,
  onGoToGlobalSettings,
  onGoToPrint,
}) => {
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [showAdvancedItem, setShowAdvancedItem] = useState(false);
  const [showCustomCss, setShowCustomCss] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [pageBorderScope, setPageBorderScope] = useState<'both' | 'left' | 'right'>('both');
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegenManual, setConfirmRegenManual] = useState(false);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [isMovingPlacedItem, setIsMovingPlacedItem] = useState(false);
  const [dropInsertTarget, setDropInsertTarget] = useState<{
    idx: number;
    kind: 'single-right' | 'spread';
  } | null>(null);
  const [dropSpreadIdx, setDropSpreadIdx] = useState<number | null>(null);
  const [crossMoveTarget, setCrossMoveTarget] = useState<CrossMoveTarget | null>(null);
  const [visibleSpreadIds, setVisibleSpreadIds] = useState<Record<string, boolean>>({});

  const stageScrollRef = useRef<HTMLDivElement>(null);
  const spreadCanvasRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const spreadBlockRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const sidebarSpreadRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const hasDoneInitialScrollRef = useRef(false);
  const lastHandledJumpNonceRef = useRef<number | null>(null);
  const betweenSlotRefs = useRef<
    Record<number, { page: HTMLDivElement | null; spread: HTMLDivElement | null }>
  >({});

  const dragItemRef = useRef<{
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'w' | 'n' | 's';
    sourceSpreadId: string;
    sourceSpreadIndex: number;
    itemId: string;
    startX: number;
    startY: number;
    orig: { xPct: number; yPct: number; wPct: number; hPct: number };
    aspectRatio: number;
    fullBleed: boolean;
    spreadWMm: number;
    spreadHMm: number;
  } | null>(null);

  const crossMoveTargetRef = useRef<CrossMoveTarget | null>(null);
  crossMoveTargetRef.current = crossMoveTarget;

  const spreads = project.spreads;
  const activeSpread = spreads[activeSpreadIndex] || spreads[0];
  const selectedItem = activeSpread?.items.find((i) => i.id === selectedItemId) || null;

  const projectRef = useRef(project);
  projectRef.current = project;

  const selectedBookPhotos = useMemo(() => {
    const ids =
      project.selectedPhotoIds.length > 0
        ? project.selectedPhotoIds
        : Object.keys(photosMap);
    return ids
      .map((id) => photosMap[id])
      .filter(
        (p): p is LibraryPhoto =>
          Boolean(p) && p.status === 'online' && !p.isBackgroundTexture
      );
  }, [project.selectedPhotoIds, photosMap]);

  const bgTexturePhotos = useMemo(
    () =>
      Object.values(photosMap)
        .filter((p) => p.status === 'online' && Boolean(p.isBackgroundTexture))
        .sort((a, b) => a.filename.localeCompare(b.filename)),
    [photosMap]
  );

  const photoOccurrences = useMemo(() => {
    const map: Record<string, Array<{ spreadId: string; spreadIdx: number; spreadTitle: string }>> = {};
    for (let i = 0; i < project.spreads.length; i++) {
      const sp = project.spreads[i];
      for (const it of sp.items) {
        if (!map[it.photoId]) map[it.photoId] = [];
        map[it.photoId].push({
          spreadId: sp.id,
          spreadIdx: i,
          spreadTitle: `${i + 1}. ${sp.title || 'Spread'}`,
        });
      }
    }
    return map;
  }, [project.spreads]);

  const duplicatePhotosInBook = useMemo(() => {
    return Object.entries(photoOccurrences)
      .filter(([, locs]) => locs.length > 1)
      .map(([photoId, locs]) => ({
        photoId,
        filename: photosMap[photoId]?.filename || photoId,
        locs,
      }));
  }, [photoOccurrences, photosMap]);

  const usageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [photoId, locs] of Object.entries(photoOccurrences)) {
      counts[photoId] = locs.length;
    }
    return counts;
  }, [photoOccurrences]);

  const scopedCss = useMemo(() => scopeBookCss(project.customCss), [project.customCss]);

  const updateSpread = useCallback(
    (spreadId: string, updater: (sp: BookSpread) => BookSpread) => {
      const curr = projectRef.current;
      const nextSpreads = curr.spreads.map((sp) =>
        sp.id === spreadId ? updater(sp) : sp
      );
      onUpdateProject({ ...curr, spreads: nextSpreads });
    },
    [onUpdateProject]
  );

  // Lazy-mount spread images near viewport so even 270+ spreads scroll smoothly
  useEffect(() => {
    const root = stageScrollRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleSpreadIds((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.spreadId;
            if (!id) continue;
            if (next[id] !== entry.isIntersecting) {
              next[id] = entry.isIntersecting;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root, rootMargin: '1100px 0px' }
    );

    Object.values(spreadBlockRefs.current).forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [spreads.length]);

  const scrollToSpread = useCallback((spreadId: string, idx: number) => {
    onChangeSpreadIndex(idx);
    const el = spreadBlockRefs.current[spreadId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [onChangeSpreadIndex]);

  const scrollStageToIndex = useCallback(
    (targetIndex: number, targetItemId?: string | null) => {
      const targetSpread = spreads[targetIndex];
      if (!targetSpread) return;
      const doScroll = () => {
        const blockEl = spreadBlockRefs.current[targetSpread.id];
        if (blockEl) {
          blockEl.scrollIntoView({ behavior: 'auto', block: 'center' });
        }
        const sideEl = sidebarSpreadRefs.current[targetSpread.id];
        if (sideEl) {
          sideEl.scrollIntoView({ behavior: 'auto', block: 'nearest' });
        }
      };
      requestAnimationFrame(() => {
        doScroll();
        window.setTimeout(doScroll, 60);
      });
      if (targetItemId) {
        const existsOnSpread = targetSpread.items.some((it) => it.id === targetItemId);
        if (existsOnSpread) {
          setSelectedItemId(targetItemId);
        }
      }
    },
    [spreads]
  );

  useEffect(() => {
    if (jumpRequest && lastHandledJumpNonceRef.current !== jumpRequest.nonce) {
      lastHandledJumpNonceRef.current = jumpRequest.nonce;
      hasDoneInitialScrollRef.current = true;
      scrollStageToIndex(jumpRequest.spreadIndex, jumpRequest.itemId || null);
      return;
    }
    if (!hasDoneInitialScrollRef.current) {
      hasDoneInitialScrollRef.current = true;
      if (activeSpreadIndex > 0) {
        scrollStageToIndex(activeSpreadIndex);
      }
    }
  }, [jumpRequest, activeSpreadIndex, scrollStageToIndex]);

  useEffect(() => {
    const onGlobalDragEnd = () => {
      setIsDraggingPhoto(false);
      setDropInsertTarget(null);
      setDropSpreadIdx(null);
    };
    window.addEventListener('dragend', onGlobalDragEnd);
    window.addEventListener('drop', onGlobalDragEnd);
    return () => {
      window.removeEventListener('dragend', onGlobalDragEnd);
      window.removeEventListener('drop', onGlobalDragEnd);
    };
  }, []);

  const moveItemToAnotherSpread = useCallback(
    (
      sourceSpreadId: string,
      itemId: string,
      targetSpreadId: string,
      dropXPct?: number,
      dropYPct?: number
    ) => {
      const curr = projectRef.current;
      const srcSpread = curr.spreads.find((s) => s.id === sourceSpreadId);
      const dstSpreadIdx = curr.spreads.findIndex((s) => s.id === targetSpreadId);
      if (!srcSpread || dstSpreadIdx < 0) return;
      const dstSpread = curr.spreads[dstSpreadIdx];
      const moved = srcSpread.items.find((it) => it.id === itemId);
      if (!moved) return;

      const photo = photosMap[moved.photoId];
      const dstWMm =
        dstSpread.kind === 'spread' ? curr.format.widthMm * 2 : curr.format.widthMm;
      const dstHMm = curr.format.heightMm;

      const boxW = dstSpread.kind === 'spread' ? 36 : 74;
      const boxH = 74;
      const boxX =
        dropXPct !== undefined
          ? Math.max(2, Math.min(98 - boxW, dropXPct - boxW / 2))
          : dstSpread.kind === 'spread'
          ? dstSpread.items.some((i) => i.xPct < 45)
            ? 56
            : 6
          : 13;
      const boxY =
        dropYPct !== undefined ? Math.max(2, Math.min(98 - boxH, dropYPct - boxH / 2)) : 13;

      const fitted = fitProportionalRect(
        photo,
        moved.crop,
        moved.rotationDeg,
        boxX,
        boxY,
        boxW,
        boxH,
        dstWMm,
        dstHMm,
        'center'
      );

      const transferred: SpreadPhotoItem = {
        ...moved,
        ...fitted,
        fullBleed: false,
        fullBleedScope: undefined,
        prevRect: undefined,
        zIndex: dstSpread.items.length + 1,
      };

      const nextSpreads = curr.spreads.map((sp) => {
        if (sp.id === sourceSpreadId) {
          return {
            ...sp,
            manuallyEdited: true,
            items: sp.items.filter((i) => i.id !== itemId),
          };
        }
        if (sp.id === targetSpreadId) {
          return {
            ...sp,
            manuallyEdited: true,
            items: [...sp.items, transferred],
          };
        }
        return sp;
      });

      onUpdateProject({ ...curr, spreads: nextSpreads });
      onChangeSpreadIndex(dstSpreadIdx);
      setSelectedItemId(transferred.id);
    },
    [onChangeSpreadIndex, onUpdateProject, photosMap]
  );

  const moveItemToNewSpreadAt = useCallback(
    (
      sourceSpreadId: string,
      itemId: string,
      insertIdx: number,
      kind: 'single-right' | 'spread'
    ) => {
      const curr = projectRef.current;
      const srcSpread = curr.spreads.find((s) => s.id === sourceSpreadId);
      const moved = srcSpread?.items.find((it) => it.id === itemId);
      if (!srcSpread || !moved) return;

      const photo = photosMap[moved.photoId];
      const dstWMm = kind === 'spread' ? curr.format.widthMm * 2 : curr.format.widthMm;
      const dstHMm = curr.format.heightMm;
      const fitted = fitProportionalRect(
        photo,
        moved.crop,
        moved.rotationDeg,
        kind === 'spread' ? 12 : 12,
        10,
        kind === 'spread' ? 76 : 76,
        80,
        dstWMm,
        dstHMm,
        'center'
      );

      const newItem: SpreadPhotoItem = {
        ...moved,
        ...fitted,
        fullBleed: false,
        fullBleedScope: undefined,
        prevRect: undefined,
        zIndex: 1,
      };

      const newSp: BookSpread = {
        id: `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        index: insertIdx,
        kind,
        title: kind === 'spread' ? `Spread ${insertIdx + 1}` : `Page ${insertIdx + 1}`,
        manuallyEdited: true,
        items: [newItem],
      };

      const stripped = curr.spreads.map((sp) =>
        sp.id === sourceSpreadId
          ? { ...sp, manuallyEdited: true, items: sp.items.filter((i) => i.id !== itemId) }
          : sp
      );
      const clampedIdx = Math.max(0, Math.min(stripped.length, insertIdx));
      const next = [
        ...stripped.slice(0, clampedIdx),
        newSp,
        ...stripped.slice(clampedIdx),
      ].map((s, idx) => ({ ...s, index: idx }));

      onUpdateProject({ ...curr, spreads: next });
      onChangeSpreadIndex(clampedIdx);
      setSelectedItemId(newItem.id);
    },
    [onChangeSpreadIndex, onUpdateProject, photosMap]
  );

  // Pointer drag: move/resize inside spread + drag across to ANY other spread or between-spread slot!
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const d = dragItemRef.current;
      if (!d) return;
      const srcEl = spreadCanvasRefs.current[d.sourceSpreadId];
      if (!srcEl) return;
      const srcRect = srcEl.getBoundingClientRect();

      if (d.mode === 'move') {
        // Gentle auto-scroll when dragging near top or bottom of scrollable canvas
        const stage = stageScrollRef.current;
        if (stage) {
          const stRect = stage.getBoundingClientRect();
          if (e.clientY < stRect.top + 65) stage.scrollTop -= 14;
          else if (e.clientY > stRect.bottom - 65) stage.scrollTop += 14;
        }

        // Check if pointer left the source spread vertically/horizontally to hover another spread or insert slot
        let foundTarget: CrossMoveTarget | null = null;

        // 1. Check all Single Page & 2-Page Spread insertion slots (between all spreads and at bottom)
        for (const [idxStr, slotPair] of Object.entries(betweenSlotRefs.current)) {
          if (!slotPair) continue;
          const insertIdx = Number(idxStr);
          if (slotPair.page) {
            const r = slotPair.page.getBoundingClientRect();
            if (
              e.clientX >= r.left &&
              e.clientX <= r.right &&
              e.clientY >= r.top - 4 &&
              e.clientY <= r.bottom + 4
            ) {
              foundTarget = { type: 'insert', insertIdx, kind: 'single-right' };
              break;
            }
          }
          if (slotPair.spread) {
            const r = slotPair.spread.getBoundingClientRect();
            if (
              e.clientX >= r.left &&
              e.clientX <= r.right &&
              e.clientY >= r.top - 4 &&
              e.clientY <= r.bottom + 4
            ) {
              foundTarget = { type: 'insert', insertIdx, kind: 'spread' };
              break;
            }
          }
        }

        // 3. Check all OTHER spreads on the scrollable canvas
        if (!foundTarget) {
          const currSpreads = projectRef.current.spreads;
          for (let i = 0; i < currSpreads.length; i++) {
            const sp = currSpreads[i];
            if (sp.id === d.sourceSpreadId) continue;
            const el = spreadCanvasRefs.current[sp.id];
            if (!el) continue;
            const r = el.getBoundingClientRect();
            if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
              foundTarget = {
                type: 'spread',
                spreadId: sp.id,
                spreadIndex: i,
                clientX: e.clientX,
                clientY: e.clientY,
              };
              break;
            }
          }
        }

        setCrossMoveTarget(foundTarget);
        if (foundTarget) return;
      }

      const dxPct = ((e.clientX - d.startX) / srcRect.width) * 100;
      const dyPct = ((e.clientY - d.startY) / srcRect.height) * 100;
      const { mode, itemId, orig, aspectRatio, fullBleed, spreadWMm, spreadHMm, sourceSpreadId } = d;
      const srcKind =
        projectRef.current.spreads.find((s) => s.id === sourceSpreadId)?.kind || 'spread';

      let nx = orig.xPct;
      let ny = orig.yPct;
      let nw = orig.wPct;
      let nh = orig.hPct;

      if (mode === 'move') {
        nx = Math.max(-5, Math.min(105 - nw, orig.xPct + dxPct));
        ny = Math.max(-5, Math.min(105 - nh, orig.yPct + dyPct));
        if (srcKind === 'spread' && Math.abs(nx - 50) < 1.2) nx = 50;
        if (srcKind === 'spread' && Math.abs(nx + nw - 50) < 1.2) nx = 50 - nw;
        if (Math.abs(nx) < 1) nx = 0;
        if (Math.abs(ny) < 1) ny = 0;
      } else if (fullBleed) {
        if (mode.includes('e')) nw = Math.max(5, Math.min(105 - orig.xPct, orig.wPct + dxPct));
        if (mode.includes('s')) nh = Math.max(5, Math.min(105 - orig.yPct, orig.hPct + dyPct));
        if (mode.includes('w')) {
          const right = orig.xPct + orig.wPct;
          nx = Math.max(-5, Math.min(right - 5, orig.xPct + dxPct));
          nw = right - nx;
        }
        if (mode.includes('n')) {
          const bottom = orig.yPct + orig.hPct;
          ny = Math.max(-5, Math.min(bottom - 5, orig.yPct + dyPct));
          nh = bottom - ny;
        }
      } else {
        // Framed photos ALWAYS scale proportionally
        const rightEdge = orig.xPct + orig.wPct;
        const bottomEdge = orig.yPct + orig.hPct;

        if (mode === 'n' || mode === 's') {
          if (mode === 's') {
            nh = Math.max(5, Math.min(100 - orig.yPct, orig.hPct + dyPct));
          } else {
            ny = Math.max(0, Math.min(bottomEdge - 5, orig.yPct + dyPct));
            nh = bottomEdge - ny;
          }
          const physH = (nh / 100) * spreadHMm;
          nw = ((physH * aspectRatio) / spreadWMm) * 100;
          nx = orig.xPct + (orig.wPct - nw) / 2;
        } else {
          if (mode.includes('w')) {
            nx = Math.max(0, Math.min(rightEdge - 5, orig.xPct + dxPct));
            nw = rightEdge - nx;
          } else {
            nw = Math.max(5, Math.min(100 - orig.xPct, orig.wPct + dxPct));
          }
          const physW = (nw / 100) * spreadWMm;
          nh = ((physW / Math.max(0.05, aspectRatio)) / spreadHMm) * 100;

          if (nh > 96) {
            nh = 96;
            const physH = (nh / 100) * spreadHMm;
            nw = ((physH * aspectRatio) / spreadWMm) * 100;
            if (mode.includes('w')) nx = rightEdge - nw;
          }
          if (mode.includes('n')) {
            ny = bottomEdge - nh;
          } else if (mode === 'e' || mode === 'w') {
            ny = orig.yPct + (orig.hPct - nh) / 2;
          } else {
            ny = orig.yPct;
          }
        }
      }

      updateSpread(sourceSpreadId, (sp) => ({
        ...sp,
        manuallyEdited: true,
        items: sp.items.map((it) =>
          it.id === itemId
            ? {
                ...it,
                xPct: Number(nx.toFixed(2)),
                yPct: Number(ny.toFixed(2)),
                wPct: Number(nw.toFixed(2)),
                hPct: Number(nh.toFixed(2)),
              }
            : it
        ),
      }));
    };

    const onPointerUp = () => {
      const d = dragItemRef.current;
      const target = crossMoveTargetRef.current;
      if (d && target) {
        if (target.type === 'spread') {
          const targetEl = spreadCanvasRefs.current[target.spreadId];
          let dropXPct: number | undefined;
          let dropYPct: number | undefined;
          if (targetEl) {
            const r = targetEl.getBoundingClientRect();
            dropXPct = ((target.clientX - r.left) / r.width) * 100;
            dropYPct = ((target.clientY - r.top) / r.height) * 100;
          }
          moveItemToAnotherSpread(
            d.sourceSpreadId,
            d.itemId,
            target.spreadId,
            dropXPct,
            dropYPct
          );
        } else {
          moveItemToNewSpreadAt(
            d.sourceSpreadId,
            d.itemId,
            target.insertIdx,
            target.kind
          );
        }
      }
      dragItemRef.current = null;
      setIsMovingPlacedItem(false);
      setCrossMoveTarget(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [moveItemToAnotherSpread, moveItemToNewSpreadAt, updateSpread]);

  if (!activeSpread) {
    return null;
  }

  const spreadWidthMm =
    activeSpread.kind === 'spread'
      ? project.format.widthMm * 2
      : project.format.widthMm;
  const spreadHeightMm = project.format.heightMm;

  const createSpreadItemForPhoto = (
    photoId: string,
    targetSpread: BookSpread,
    dropXPct?: number,
    dropYPct?: number
  ): SpreadPhotoItem | null => {
    const photo = photosMap[photoId];
    if (!photo) return null;
    const override = project.photoOverrides[photoId];
    const crop = override?.crop ? { ...override.crop } : { ...DEFAULT_ITEM_CROP };

    const targetWMm =
      targetSpread.kind === 'spread'
        ? project.format.widthMm * 2
        : project.format.widthMm;
    const targetHMm = project.format.heightMm;

    const isSpread = targetSpread.kind === 'spread';
    const boxW = isSpread ? 36 : 74;
    const boxH = 74;
    const boxX =
      dropXPct !== undefined
        ? Math.max(2, Math.min(98 - boxW, dropXPct - boxW / 2))
        : isSpread
        ? targetSpread.items.some((i) => i.xPct < 45)
          ? 56
          : 6
        : 13;
    const boxY =
      dropYPct !== undefined
        ? Math.max(2, Math.min(98 - boxH, dropYPct - boxH / 2))
        : 13;

    const rect = fitProportionalRect(
      photo,
      crop,
      0,
      boxX,
      boxY,
      boxW,
      boxH,
      targetWMm,
      targetHMm,
      'center'
    );

    return {
      id: `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      photoId,
      xPct: rect.xPct,
      yPct: rect.yPct,
      wPct: rect.wPct,
      hPct: rect.hPct,
      zIndex: targetSpread.items.length + 1,
      rotationDeg: 0,
      crop,
      fullBleed: false,
    };
  };

  const placePhotoOnSpread = (
    photoId: string,
    targetSpreadIndex = activeSpreadIndex,
    dropXPct?: number,
    dropYPct?: number
  ) => {
    const target = project.spreads[targetSpreadIndex];
    if (!target) return;
    const newItem = createSpreadItemForPhoto(photoId, target, dropXPct, dropYPct);
    if (!newItem) return;

    updateSpread(target.id, (sp) => ({
      ...sp,
      manuallyEdited: true,
      items: [...sp.items, newItem],
    }));
    onChangeSpreadIndex(targetSpreadIndex);
    setSelectedItemId(newItem.id);
  };

  const insertNewSpreadWithPhoto = (
    photoId: string,
    insertAtIndex: number,
    kind: 'single-right' | 'spread' = 'spread'
  ) => {
    const newSp: BookSpread = {
      id: `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      index: insertAtIndex,
      kind,
      title: kind === 'spread' ? `Spread ${insertAtIndex + 1}` : `Page ${insertAtIndex + 1}`,
      manuallyEdited: true,
      items: [],
    };
    const item = createSpreadItemForPhoto(photoId, newSp);
    if (item) {
      newSp.items = [item];
    }
    const next = [
      ...project.spreads.slice(0, insertAtIndex),
      newSp,
      ...project.spreads.slice(insertAtIndex),
    ].map((s, idx) => ({ ...s, index: idx }));
    onUpdateProject({ ...project, spreads: next });
    onChangeSpreadIndex(insertAtIndex);
    if (item) setSelectedItemId(item.id);
  };

  const addSpread = (kind: 'spread' | 'single-right') => {
    const newSp: BookSpread = {
      id: `sp_${Date.now().toString(36)}`,
      index: project.spreads.length,
      kind,
      title: kind === 'spread' ? `Spread ${project.spreads.length + 1}` : 'Single Plate',
      items: [],
    };
    const next = [...project.spreads, newSp].map((s, idx) => ({ ...s, index: idx }));
    onUpdateProject({ ...project, spreads: next });
    onChangeSpreadIndex(next.length - 1);
    window.setTimeout(() => {
      spreadBlockRefs.current[newSp.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  };

  const duplicateSpread = (idx: number) => {
    const target = project.spreads[idx];
    if (!target) return;
    const copy: BookSpread = {
      ...target,
      id: `sp_${Date.now().toString(36)}`,
      title: `${target.title || 'Spread'} Copy`,
      manuallyEdited: true,
      sourceSuggestionId: undefined,
      items: target.items.map((it, i) => ({
        ...it,
        id: `it_${Date.now().toString(36)}_${i}`,
      })),
    };
    const next = [
      ...project.spreads.slice(0, idx + 1),
      copy,
      ...project.spreads.slice(idx + 1),
    ].map((s, i) => ({ ...s, index: i }));
    onUpdateProject({ ...project, spreads: next });
    onChangeSpreadIndex(idx + 1);
  };

  const moveSpread = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= project.spreads.length) return;
    const copy = [...project.spreads];
    const [removed] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, removed);
    const reindexed = copy.map((s, i) => ({ ...s, index: i }));
    onUpdateProject({ ...project, spreads: reindexed });
    onChangeSpreadIndex(targetIdx);
  };

  const deleteSpread = (idx: number) => {
    if (project.spreads.length <= 1) return;
    const next = project.spreads
      .filter((_, i) => i !== idx)
      .map((s, i) => ({ ...s, index: i }));
    onUpdateProject({ ...project, spreads: next });
    onChangeSpreadIndex(Math.max(0, Math.min(idx, next.length - 1)));
  };

  const setItemFullBleedMode = (
    item: SpreadPhotoItem,
    scope: 'off' | 'left-page' | 'right-page' | 'single-page' | 'spread'
  ) => {
    const photo = photosMap[item.photoId];
    updateSpread(activeSpread.id, (sp) => ({
      ...sp,
      manuallyEdited: true,
      items: sp.items.map((it) => {
        if (it.id !== item.id) return it;
        if (scope === 'off') {
          if (it.prevRect) {
            return {
              ...it,
              ...it.prevRect,
              fullBleed: false,
              fullBleedScope: undefined,
              prevRect: undefined,
            };
          }
          const isSpread = sp.kind === 'spread';
          const boxX = isSpread
            ? it.fullBleedScope === 'right-page'
              ? 56
              : 6
            : 12;
          const boxW = isSpread ? 38 : 76;
          const restored = fitProportionalRect(
            photo,
            it.crop,
            it.rotationDeg,
            boxX,
            12,
            boxW,
            76,
            spreadWidthMm,
            spreadHeightMm,
            'center'
          );
          return {
            ...it,
            ...restored,
            fullBleed: false,
            fullBleedScope: undefined,
            prevRect: undefined,
          };
        }

        const savedPrev = it.fullBleed
          ? it.prevRect
          : { xPct: it.xPct, yPct: it.yPct, wPct: it.wPct, hPct: it.hPct };

        if (scope === 'left-page') {
          return {
            ...it,
            prevRect: savedPrev,
            xPct: 0,
            yPct: 0,
            wPct: 50,
            hPct: 100,
            fullBleed: true,
            fullBleedScope: 'left-page',
          };
        }
        if (scope === 'right-page') {
          return {
            ...it,
            prevRect: savedPrev,
            xPct: 50,
            yPct: 0,
            wPct: 50,
            hPct: 100,
            fullBleed: true,
            fullBleedScope: 'right-page',
          };
        }
        return {
          ...it,
          prevRect: savedPrev,
          xPct: 0,
          yPct: 0,
          wPct: 100,
          hPct: 100,
          fullBleed: true,
          fullBleedScope: sp.kind === 'spread' ? 'spread' : 'single-page',
        };
      }),
    }));
  };

  const applyQuickSpreadLayout = (
    preset: '1-center' | '1-asymmetric' | '2-dialogue' | 'full-spread' | 'cross-gutter' | 'collage'
  ) => {
    if (activeSpread.items.length === 0) return;
    const items = [...activeSpread.items];
    const isSpread = activeSpread.kind === 'spread';
    let nextItems = items;

    if (preset === '1-center') {
      nextItems = items.map((it, i) => {
        if (i !== 0) return it;
        const r = fitProportionalRect(
          photosMap[it.photoId],
          it.crop,
          it.rotationDeg,
          isSpread ? 56 : 12,
          12,
          isSpread ? 38 : 76,
          76,
          spreadWidthMm,
          spreadHeightMm,
          'center'
        );
        return { ...it, ...r, fullBleed: false, fullBleedScope: undefined, prevRect: undefined };
      });
    } else if (preset === '1-asymmetric') {
      nextItems = items.map((it, i) => {
        if (i !== 0) return it;
        const r = fitProportionalRect(
          photosMap[it.photoId],
          it.crop,
          it.rotationDeg,
          8,
          16,
          isSpread ? 34 : 64,
          64,
          spreadWidthMm,
          spreadHeightMm,
          'left'
        );
        return { ...it, ...r, fullBleed: false, fullBleedScope: undefined, prevRect: undefined };
      });
    } else if (preset === '2-dialogue' && isSpread) {
      nextItems = items.map((it, i) => {
        if (i === 0) {
          const r = fitProportionalRect(
            photosMap[it.photoId],
            it.crop,
            it.rotationDeg,
            5,
            10,
            40,
            80,
            spreadWidthMm,
            spreadHeightMm,
            'center'
          );
          return { ...it, ...r, fullBleed: false, fullBleedScope: undefined, prevRect: undefined };
        }
        if (i === 1) {
          const r = fitProportionalRect(
            photosMap[it.photoId],
            it.crop,
            it.rotationDeg,
            55,
            18,
            38,
            64,
            spreadWidthMm,
            spreadHeightMm,
            'center'
          );
          return { ...it, ...r, fullBleed: false, fullBleedScope: undefined, prevRect: undefined };
        }
        return it;
      });
    } else if (preset === 'full-spread') {
      nextItems = items.map((it, i) =>
        i === 0
          ? {
              ...it,
              prevRect: it.fullBleed
                ? it.prevRect
                : { xPct: it.xPct, yPct: it.yPct, wPct: it.wPct, hPct: it.hPct },
              xPct: 0,
              yPct: 0,
              wPct: 100,
              hPct: 100,
              fullBleed: true,
              fullBleedScope: isSpread ? 'spread' : 'single-page',
            }
          : it
      );
    } else if (preset === 'cross-gutter' && isSpread) {
      nextItems = items.map((it, i) => {
        if (i !== 0) return it;
        const r = fitProportionalRect(
          photosMap[it.photoId],
          it.crop,
          it.rotationDeg,
          16,
          12,
          68,
          76,
          spreadWidthMm,
          spreadHeightMm,
          'center'
        );
        return { ...it, ...r, fullBleed: false, fullBleedScope: undefined, prevRect: undefined };
      });
    } else if (preset === 'collage') {
      const collageGapMm = Math.max(1.0, Math.min(2.0, (project.globalDesign.gapMm ?? 8) * 0.2));
      const packGroup = (
        subItems: SpreadPhotoItem[],
        bounds: { xPct: number; yPct: number; wPct: number; hPct: number },
        seed: number
      ): SpreadPhotoItem[] => {
        if (subItems.length === 0) return [];
        const byId = new Map(subItems.map((it) => [it.id, it]));
        const placed = packBusynessCollage({
          items: subItems.map((it) => {
            const ph = photosMap[it.photoId];
            const ratio = getCroppedPhotoRatio(ph, it.crop, it.rotationDeg);
            const busy =
              typeof ph?.visualBusyness === 'number'
                ? ph.visualBusyness
                : 40 + Math.min(20, (ph?.dominantColors?.length || 1) * 4);
            return { id: it.id, aspectRatio: ratio, busyness: busy };
          }),
          bounds,
          spreadWMm: spreadWidthMm,
          spreadHMm: spreadHeightMm,
          gapMm: collageGapMm,
          variantSeed: seed,
        });
        const out: SpreadPhotoItem[] = [];
        placed.forEach((box, idx) => {
          const orig = byId.get(box.id);
          if (!orig) return;
          out.push({
            ...orig,
            xPct: box.xPct,
            yPct: box.yPct,
            wPct: box.wPct,
            hPct: box.hPct,
            zIndex: idx + 1,
            fullBleed: false,
            fullBleedScope: undefined,
            prevRect: undefined,
          });
        });
        return out;
      };

      if (isSpread && items.length >= 2) {
        const leftCount = Math.ceil(items.length / 2);
        const leftPlaced = packGroup(
          items.slice(0, leftCount),
          { xPct: 3.4, yPct: 5.5, wPct: 44.8, hPct: 89 },
          activeSpreadIndex
        );
        const rightPlaced = packGroup(
          items.slice(leftCount),
          { xPct: 51.8, yPct: 5.5, wPct: 44.8, hPct: 89 },
          activeSpreadIndex + 1
        ).map((it, idx) => ({ ...it, zIndex: leftPlaced.length + idx + 1 }));
        nextItems = [...leftPlaced, ...rightPlaced];
      } else {
        nextItems = packGroup(items, { xPct: 5.5, yPct: 5.5, wPct: 89, hPct: 89 }, activeSpreadIndex);
      }
    }

    updateSpread(activeSpread.id, (sp) => ({
      ...sp,
      manuallyEdited: true,
      items: nextItems,
    }));
  };

  const scaleFramedItemProportionally = (
    item: SpreadPhotoItem,
    nextWPct: number | null,
    nextHPct: number | null
  ) => {
    const photo = photosMap[item.photoId];
    const ratio = getCroppedPhotoRatio(photo, item.crop, item.rotationDeg);
    let wPct = item.wPct;
    let hPct = item.hPct;

    if (item.fullBleed) {
      wPct = nextWPct ?? wPct;
      hPct = nextHPct ?? hPct;
    } else if (nextWPct !== null) {
      wPct = Math.max(5, Math.min(100, nextWPct));
      const physW = (wPct / 100) * spreadWidthMm;
      hPct = ((physW / Math.max(0.05, ratio)) / spreadHeightMm) * 100;
      if (hPct > 100) {
        hPct = 100;
        const physH = (hPct / 100) * spreadHeightMm;
        wPct = ((physH * ratio) / spreadWidthMm) * 100;
      }
    } else if (nextHPct !== null) {
      hPct = Math.max(5, Math.min(100, nextHPct));
      const physH = (hPct / 100) * spreadHeightMm;
      wPct = ((physH * ratio) / spreadWidthMm) * 100;
      if (wPct > 100) {
        wPct = 100;
        const physW = (wPct / 100) * spreadWidthMm;
        hPct = ((physW / Math.max(0.05, ratio)) / spreadHeightMm) * 100;
      }
    }

    const cx = item.xPct + item.wPct / 2;
    const cy = item.yPct + item.hPct / 2;
    const xPct = Math.max(0, Math.min(100 - wPct, cx - wPct / 2));
    const yPct = Math.max(0, Math.min(100 - hPct, cy - hPct / 2));

    updateSpread(activeSpread.id, (sp) => ({
      ...sp,
      manuallyEdited: true,
      items: sp.items.map((it) =>
        it.id === item.id
          ? {
              ...it,
              xPct: Number(xPct.toFixed(2)),
              yPct: Number(yPct.toFixed(2)),
              wPct: Number(wPct.toFixed(2)),
              hPct: Number(hPct.toFixed(2)),
            }
          : it
      ),
    }));
  };

  const fitSelectedItemMaxNoBleed = (
    item: SpreadPhotoItem,
    scope: 'page-margin' | 'page-trim' | 'spread-trim'
  ) => {
    const photo = photosMap[item.photoId];
    const isSpread = activeSpread.kind === 'spread';
    const marginMm = Math.max(0, project.globalDesign.marginMm);
    const mPctX = (marginMm / spreadWidthMm) * 100;
    const mPctY = (marginMm / spreadHeightMm) * 100;
    const isLeftSide = item.xPct + item.wPct / 2 < 50;

    let boxX = 0;
    let boxY = 0;
    let boxW = 100;
    let boxH = 100;

    if (scope === 'page-margin') {
      if (isSpread) {
        boxX = isLeftSide ? mPctX : 50 + mPctX;
        boxW = Math.max(10, 50 - 2 * mPctX);
      } else {
        boxX = mPctX;
        boxW = Math.max(10, 100 - 2 * mPctX);
      }
      boxY = mPctY;
      boxH = Math.max(10, 100 - 2 * mPctY);
    } else if (scope === 'page-trim') {
      if (isSpread) {
        boxX = isLeftSide ? 0 : 50;
        boxW = 50;
      } else {
        boxX = 0;
        boxW = 100;
      }
      boxY = 0;
      boxH = 100;
    } else {
      boxX = 0;
      boxY = 0;
      boxW = 100;
      boxH = 100;
    }

    const rect = fitProportionalRect(
      photo,
      item.crop,
      item.rotationDeg,
      boxX,
      boxY,
      boxW,
      boxH,
      spreadWidthMm,
      spreadHeightMm,
      'center'
    );

    updateSpread(activeSpread.id, (sp) => ({
      ...sp,
      manuallyEdited: true,
      items: sp.items.map((it) =>
        it.id === item.id
          ? {
              ...it,
              ...rect,
              fullBleed: false,
              fullBleedScope: undefined,
              prevRect: undefined,
            }
          : it
      ),
    }));
  };

  const triggerRegenerateSpread = async () => {
    if (activeSpread.locked) return;
    if (activeSpread.manuallyEdited && !confirmRegenManual) {
      setConfirmRegenManual(true);
      return;
    }
    setConfirmRegenManual(false);
    setRegenerating(true);
    try {
      await onRegenerateSpread(activeSpreadIndex);
    } finally {
      setRegenerating(false);
    }
  };

  const spreadBg =
    activeSpread.spreadOverrides?.backgroundColor || project.globalDesign.backgroundColor;
  const leftPageBg = activeSpread.leftPageOverrides?.backgroundColor || spreadBg;
  const rightPageBg = activeSpread.rightPageOverrides?.backgroundColor || spreadBg;

  const selectedBleedScope = selectedItem
    ? getEffectiveBleedScope(selectedItem, activeSpread.kind)
    : 'off';

  return (
    <div className="flex h-full overflow-hidden bg-[#EFEFED]">
      <style>{scopedCss}</style>

      {/* Left Sidebar: Book Outline with Jump-to-Scroll & Between-Page Drop Targets */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-[#E4E4E7] bg-white">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-3.5 py-2.5">
          <span className="text-xs font-semibold text-[#111113]">
            Spreads ({spreads.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => addSpread('single-right')}
              className="rounded border border-[#E4E4E7] px-2 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
            >
              + Page
            </button>
            <button
              type="button"
              onClick={() => addSpread('spread')}
              className="rounded bg-[#111113] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#27272A]"
            >
              + Spread
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5">
          {spreads.map((sp, idx) => (
            <React.Fragment key={sp.id}>
              <div
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('text/photo-id')) {
                    e.preventDefault();
                    setDropInsertTarget({ idx, kind: 'spread' });
                  }
                }}
                onDragLeave={() => {
                  if (dropInsertTarget?.idx === idx && dropInsertTarget.kind === 'spread') {
                    setDropInsertTarget(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const photoId = e.dataTransfer.getData('text/photo-id');
                  setDropInsertTarget(null);
                  setIsDraggingPhoto(false);
                  if (photoId) {
                    insertNewSpreadWithPhoto(photoId, idx, 'spread');
                  }
                }}
                className={`transition-all ${
                  isDraggingPhoto
                    ? dropInsertTarget?.idx === idx && dropInsertTarget.kind === 'spread'
                      ? 'my-1 flex h-7 items-center justify-center rounded border border-dashed border-[#2563EB] bg-[#2563EB]/10 text-[10px] font-medium text-[#2563EB]'
                      : 'my-0.5 flex h-3 items-center justify-center rounded border border-dashed border-[#D4D4D8] text-[9px] text-[#71717A]'
                    : 'h-1'
                }`}
              >
                {dropInsertTarget?.idx === idx && dropInsertTarget.kind === 'spread'
                  ? '+ Insert new 2-page spread here'
                  : null}
              </div>

              <div
                ref={(el) => {
                  sidebarSpreadRefs.current[sp.id] = el;
                }}
                onClick={() => {
                  scrollToSpread(sp.id, idx);
                  setSelectedItemId(null);
                  setConfirmRegenManual(false);
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('text/photo-id')) {
                    e.preventDefault();
                    setDropSpreadIdx(idx);
                  }
                }}
                onDragLeave={() => {
                  if (dropSpreadIdx === idx) setDropSpreadIdx(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const photoId = e.dataTransfer.getData('text/photo-id');
                  setDropSpreadIdx(null);
                  setIsDraggingPhoto(false);
                  if (photoId) {
                    placePhotoOnSpread(photoId, idx);
                  }
                }}
                className={`group flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs transition-colors ${
                  dropSpreadIdx === idx
                    ? 'bg-[#2563EB]/15 ring-1 ring-[#2563EB]'
                    : idx === activeSpreadIndex
                    ? 'bg-[#F4F4F5] font-medium text-[#111113]'
                    : 'text-[#52525B] hover:bg-[#FAFAFA]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[#111113]">
                    <span className="tabular-nums">{idx + 1}.</span>
                    <span className="truncate">{sp.title || 'Spread'}</span>
                    {sp.locked && <Lock className="h-3 w-3 shrink-0 text-[#2563EB]" />}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#71717A] tabular-nums">
                    {sp.kind === 'spread' ? '2-page' : 'Single'} · {sp.items.length} photo(s)
                  </div>
                </div>
                <div
                  className="hidden items-center gap-0.5 group-hover:flex shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => moveSpread(idx, -1)}
                    className="rounded p-1 hover:bg-[#E4E4E7]"
                    title="Move earlier"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveSpread(idx, 1)}
                    className="rounded p-1 hover:bg-[#E4E4E7]"
                    title="Move later"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateSpread(idx)}
                    className="rounded p-1 hover:bg-[#E4E4E7]"
                    title="Duplicate spread"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  {spreads.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteSpread(idx)}
                      className="rounded p-1 text-red-600 hover:bg-red-50"
                      title="Delete spread"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </React.Fragment>
          ))}

          <div className="mt-2 grid grid-cols-2 gap-1.5 pt-1">
            <div
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('text/photo-id')) {
                  e.preventDefault();
                  setDropInsertTarget({ idx: spreads.length, kind: 'single-right' });
                }
              }}
              onDragLeave={() => {
                if (
                  dropInsertTarget?.idx === spreads.length &&
                  dropInsertTarget.kind === 'single-right'
                ) {
                  setDropInsertTarget(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const photoId = e.dataTransfer.getData('text/photo-id');
                setDropInsertTarget(null);
                setIsDraggingPhoto(false);
                if (photoId) {
                  insertNewSpreadWithPhoto(photoId, spreads.length, 'single-right');
                }
              }}
              className={`rounded border border-dashed px-2 py-2.5 text-center text-[10px] transition-colors ${
                dropInsertTarget?.idx === spreads.length &&
                dropInsertTarget.kind === 'single-right'
                  ? 'border-[#2563EB] bg-[#2563EB]/10 font-medium text-[#2563EB]'
                  : isDraggingPhoto
                  ? 'border-[#2563EB]/50 bg-[#2563EB]/5 text-[#2563EB]'
                  : 'border-[#E4E4E7] text-[#71717A]'
              }`}
            >
              Drop → New Page
            </div>
            <div
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('text/photo-id')) {
                  e.preventDefault();
                  setDropInsertTarget({ idx: spreads.length, kind: 'spread' });
                }
              }}
              onDragLeave={() => {
                if (
                  dropInsertTarget?.idx === spreads.length &&
                  dropInsertTarget.kind === 'spread'
                ) {
                  setDropInsertTarget(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const photoId = e.dataTransfer.getData('text/photo-id');
                setDropInsertTarget(null);
                setIsDraggingPhoto(false);
                if (photoId) {
                  insertNewSpreadWithPhoto(photoId, spreads.length, 'spread');
                }
              }}
              className={`rounded border border-dashed px-2 py-2.5 text-center text-[10px] transition-colors ${
                dropInsertTarget?.idx === spreads.length && dropInsertTarget.kind === 'spread'
                  ? 'border-[#2563EB] bg-[#2563EB]/10 font-medium text-[#2563EB]'
                  : isDraggingPhoto
                  ? 'border-[#2563EB]/50 bg-[#2563EB]/5 text-[#2563EB]'
                  : 'border-[#E4E4E7] text-[#71717A]'
              }`}
            >
              Drop → New Spread
            </div>
          </div>
        </div>
      </aside>

      {/* Center Scrollable Book Canvas + Bottom Photo Filmstrip */}
      <main className="relative flex flex-1 flex-col overflow-hidden">
        {/* Canvas Top Controls for Active Spread */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4D4D8] bg-white px-5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="font-serif text-base font-semibold text-[#111113]">
              {activeSpread.index + 1}. {activeSpread.title || 'Untitled Spread'}
            </span>
            <span className="text-xs text-[#71717A] tabular-nums">
              {spreadWidthMm}×{spreadHeightMm} mm
            </span>
            {activeSpread.manuallyEdited && (
              <span className="text-[11px] font-medium text-[#2563EB]">
                · Manually edited
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                updateSpread(activeSpread.id, (sp) => ({ ...sp, locked: !sp.locked }))
              }
              className={`flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium ${
                activeSpread.locked
                  ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]'
                  : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#111113]'
              }`}
              title="Lock spread against auto-layout changes"
            >
              {activeSpread.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
              {activeSpread.locked ? 'Locked' : 'Lock'}
            </button>

            <button
              type="button"
              onClick={() => setShowGuides((v) => !v)}
              className={`flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium ${
                showGuides
                  ? 'border-[#111113] bg-[#111113] text-white'
                  : 'border-[#E4E4E7] bg-white text-[#52525B]'
              }`}
            >
              <Eye className="h-3 w-3" />
              Guides
            </button>

            <div className="hidden items-center gap-1 border-l border-[#E4E4E7] pl-2 xl:flex">
              {(
                [
                  ['1-center', '1-Up'],
                  ['1-asymmetric', 'Asymmetric'],
                  ['2-dialogue', '2-Up'],
                  ['cross-gutter', 'Bridge'],
                  ['full-spread', 'Bleed Spread'],
                  ...(activeSpread.items.length >= 2 ? ([['collage', 'Collage']] as const) : []),
                ] as const
              ).map(([preset, lbl]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyQuickSpreadLayout(preset)}
                  className="rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap"
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={regenerating || activeSpread.locked}
              onClick={triggerRegenerateSpread}
              className="flex items-center gap-1 rounded border border-[#2563EB]/40 bg-[#2563EB]/8 px-2.5 py-1 text-xs font-medium text-[#2563EB] hover:bg-[#2563EB]/15 disabled:opacity-40 whitespace-nowrap"
            >
              <LayoutGrid className="h-3 w-3" />
              {regenerating ? 'Reworking...' : 'Auto-Layout Spread'}
            </button>

            {onGoToPrint && (
              <button
                type="button"
                onClick={onGoToPrint}
                className="flex items-center gap-1 rounded bg-[#111113] px-3 py-1 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
              >
                <span>Step 5: Print PDF</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {confirmRegenManual && (
          <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-900">
            <span>
              This spread has manual edits. Generating a new layout will replace its current arrangement.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmRegenManual(false)}
                className="rounded border border-amber-300 bg-white px-2.5 py-1 font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  setConfirmRegenManual(false);
                  setRegenerating(true);
                  try {
                    await onRegenerateSpread(activeSpreadIndex);
                  } finally {
                    setRegenerating(false);
                  }
                }}
                className="rounded bg-amber-800 px-2.5 py-1 font-medium text-white"
              >
                Confirm Replace Spread
              </button>
            </div>
          </div>
        )}

        {duplicatePhotosInBook.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b-2 border-amber-500 bg-amber-50 px-5 py-2 text-xs text-amber-950">
            <span className="flex items-center gap-1.5 font-semibold text-amber-900 shrink-0">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              {duplicatePhotosInBook.length}{' '}
              {duplicatePhotosInBook.length === 1 ? 'photo appears' : 'photos appear'} on more than
              one page:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {duplicatePhotosInBook.map((dup) => (
                <span
                  key={dup.photoId}
                  className="inline-flex items-center gap-1 rounded border-2 border-amber-500 bg-white px-2 py-0.5 text-[11px]"
                >
                  <span className="font-medium text-[#111113] max-w-[140px] truncate">
                    {dup.filename}
                  </span>
                  <span className="text-amber-700">({dup.locs.length}×:</span>
                  {dup.locs.map((loc, idx) => (
                    <button
                      key={`${dup.photoId}-${loc.spreadIdx}-${idx}`}
                      type="button"
                      onClick={() => scrollToSpread(loc.spreadId, loc.spreadIdx)}
                      className="font-semibold text-[#2563EB] hover:underline tabular-nums"
                      title={`Jump to ${loc.spreadTitle}`}
                    >
                      P{loc.spreadIdx + 1}
                      {idx < dup.locs.length - 1 ? ',' : ''}
                    </button>
                  ))}
                  <span className="text-amber-700">)</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Continuous Scrollable Book Canvas Showing ALL Pages/Spreads */}
        <div
          ref={stageScrollRef}
          onClick={() => setSelectedItemId(null)}
          className="relative flex-1 overflow-y-auto px-8 py-8"
        >
          <div className="mx-auto flex max-w-[920px] flex-col items-center">
            {spreads.map((sp, spIdx) => {
              const isSpActive = spIdx === activeSpreadIndex;
              const spWMm =
                sp.kind === 'spread'
                  ? project.format.widthMm * 2
                  : project.format.widthMm;
              const spHMm = project.format.heightMm;
              const spBg =
                sp.spreadOverrides?.backgroundColor || project.globalDesign.backgroundColor;
              const spLeftBg = sp.leftPageOverrides?.backgroundColor || spBg;
              const spRightBg = sp.rightPageOverrides?.backgroundColor || spBg;
              const mPctX = (project.globalDesign.marginMm / spWMm) * 100;
              const mPctY = (project.globalDesign.marginMm / spHMm) * 100;

              const isCrossHovered =
                crossMoveTarget?.type === 'spread' && crossMoveTarget.spreadId === sp.id;
              const isInsertPageHovered =
                (isDraggingPhoto &&
                  dropInsertTarget?.idx === spIdx &&
                  dropInsertTarget.kind === 'single-right') ||
                (crossMoveTarget?.type === 'insert' &&
                  crossMoveTarget.insertIdx === spIdx &&
                  crossMoveTarget.kind === 'single-right');
              const isInsertSpreadHovered =
                (isDraggingPhoto &&
                  dropInsertTarget?.idx === spIdx &&
                  dropInsertTarget.kind === 'spread') ||
                (crossMoveTarget?.type === 'insert' &&
                  crossMoveTarget.insertIdx === spIdx &&
                  crossMoveTarget.kind === 'spread');

              // Render images cleanly if active, adjacent, or near viewport
              const shouldMountImages =
                isSpActive ||
                Math.abs(spIdx - activeSpreadIndex) <= 3 ||
                Boolean(visibleSpreadIds[sp.id]);

              return (
                <React.Fragment key={sp.id}>
                  {/* Between-spread drop zones: New Single Page & New 2-Page Spread */}
                  <div className="my-4 grid w-full grid-cols-2 gap-3">
                    <div
                      ref={(el) => {
                        if (!betweenSlotRefs.current[spIdx]) {
                          betweenSlotRefs.current[spIdx] = { page: null, spread: null };
                        }
                        betweenSlotRefs.current[spIdx].page = el;
                      }}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('text/photo-id')) {
                          e.preventDefault();
                          setDropInsertTarget({ idx: spIdx, kind: 'single-right' });
                        }
                      }}
                      onDragLeave={() => {
                        if (
                          dropInsertTarget?.idx === spIdx &&
                          dropInsertTarget.kind === 'single-right'
                        ) {
                          setDropInsertTarget(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const photoId = e.dataTransfer.getData('text/photo-id');
                        setDropInsertTarget(null);
                        setIsDraggingPhoto(false);
                        if (photoId) {
                          insertNewSpreadWithPhoto(photoId, spIdx, 'single-right');
                        }
                      }}
                      className={`rounded-md border-2 border-dashed py-3 text-center text-xs transition-colors ${
                        isInsertPageHovered
                          ? 'border-[#2563EB] bg-[#2563EB]/12 font-medium text-[#2563EB]'
                          : 'border-[#D4D4D8] bg-white/70 text-[#52525B]'
                      }`}
                    >
                      Drop photo here → New Single Page
                    </div>
                    <div
                      ref={(el) => {
                        if (!betweenSlotRefs.current[spIdx]) {
                          betweenSlotRefs.current[spIdx] = { page: null, spread: null };
                        }
                        betweenSlotRefs.current[spIdx].spread = el;
                      }}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('text/photo-id')) {
                          e.preventDefault();
                          setDropInsertTarget({ idx: spIdx, kind: 'spread' });
                        }
                      }}
                      onDragLeave={() => {
                        if (
                          dropInsertTarget?.idx === spIdx &&
                          dropInsertTarget.kind === 'spread'
                        ) {
                          setDropInsertTarget(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const photoId = e.dataTransfer.getData('text/photo-id');
                        setDropInsertTarget(null);
                        setIsDraggingPhoto(false);
                        if (photoId) {
                          insertNewSpreadWithPhoto(photoId, spIdx, 'spread');
                        }
                      }}
                      className={`rounded-md border-2 border-dashed py-3 text-center text-xs transition-colors ${
                        isInsertSpreadHovered
                          ? 'border-[#2563EB] bg-[#2563EB]/12 font-medium text-[#2563EB]'
                          : 'border-[#D4D4D8] bg-white/70 text-[#52525B]'
                      }`}
                    >
                      Drop photo here → New 2-Page Spread
                    </div>
                  </div>

                  {/* Individual Spread Block */}
                  <div
                    ref={(el) => {
                      spreadBlockRefs.current[sp.id] = el;
                    }}
                    data-spread-id={sp.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isSpActive) {
                        onChangeSpreadIndex(spIdx);
                        setSelectedItemId(null);
                        setConfirmRegenManual(false);
                      }
                    }}
                    className="flex w-full flex-col items-center"
                  >
                    <div className="mb-2 flex w-full flex-wrap items-center justify-between gap-2 text-xs text-[#52525B]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-medium ${
                            isSpActive ? 'text-[#111113]' : 'text-[#52525B]'
                          }`}
                        >
                          {spIdx + 1}. {sp.title || 'Spread'}
                        </span>
                        <span className="text-[11px] text-[#71717A] tabular-nums">
                          ({sp.kind === 'spread' ? '2 pages' : '1 page'})
                        </span>
                        {sp.items.some((it) => (photoOccurrences[it.photoId]?.length || 0) > 1) && (
                          <span
                            className="inline-flex items-center gap-1 rounded border-2 border-amber-500 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-900"
                            title="One or more photos on this spread also appear on another page"
                          >
                            <AlertTriangle className="h-3 w-3 text-amber-600" />
                            Duplicate photo across pages
                          </span>
                        )}
                      </div>
                      {isCrossHovered && (
                        <span className="rounded bg-[#2563EB] px-2 py-0.5 text-[11px] font-medium text-white">
                          Release to move photo here
                        </span>
                      )}
                    </div>

                    <div
                      className={`vibebook-canvas-scope relative transition-shadow ${
                        isCrossHovered
                          ? 'ring-3 ring-[#2563EB] shadow-[0_18px_48px_rgba(37,99,235,0.28)]'
                          : isSpActive
                          ? 'ring-2 ring-[#111113]/25 shadow-[0_18px_48px_rgba(0,0,0,0.18)]'
                          : 'shadow-[0_10px_28px_rgba(0,0,0,0.11)] hover:shadow-[0_14px_36px_rgba(0,0,0,0.16)]'
                      }`}
                      style={
                        {
                          '--book-bg': project.globalDesign.backgroundColor,
                          '--book-text': project.globalDesign.textColor,
                          '--book-margin': `${project.globalDesign.marginMm}px`,
                          '--book-gap': `${project.globalDesign.gapMm}px`,
                          '--frame-color': project.globalDesign.frameColor,
                          '--frame-width': `${project.globalDesign.frameWidthPx}px`,
                          width: sp.kind === 'spread' ? 'min(100%, 880px)' : 'min(70%, 440px)',
                          aspectRatio: `${spWMm} / ${spHMm}`,
                        } as React.CSSProperties
                      }
                    >
                      <div
                        ref={(el) => {
                          spreadCanvasRefs.current[sp.id] = el;
                        }}
                        onDragOver={(e) => {
                          if (e.dataTransfer.types.includes('text/photo-id')) {
                            e.preventDefault();
                            setDropSpreadIdx(spIdx);
                          }
                        }}
                        onDragLeave={() => {
                          if (dropSpreadIdx === spIdx) setDropSpreadIdx(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const photoId = e.dataTransfer.getData('text/photo-id');
                          setIsDraggingPhoto(false);
                          setDropSpreadIdx(null);
                          const el = spreadCanvasRefs.current[sp.id];
                          if (!photoId || !el) return;
                          const rect = el.getBoundingClientRect();
                          const dropXPct = ((e.clientX - rect.left) / rect.width) * 100;
                          const dropYPct = ((e.clientY - rect.top) / rect.height) * 100;
                          placePhotoOnSpread(photoId, spIdx, dropXPct, dropYPct);
                        }}
                        className={`book-spread relative h-full w-full overflow-hidden ${
                          sp.spreadOverrides?.cssClass || ''
                        }`}
                        style={{ backgroundColor: spBg }}
                      >
                        {sp.kind === 'spread' ? (
                          <>
                            <div
                              className={`book-page absolute inset-y-0 left-0 w-1/2 ${
                                sp.leftPageOverrides?.cssClass || ''
                              }`}
                              style={{ backgroundColor: spLeftBg }}
                            />
                            <div
                              className={`book-page absolute inset-y-0 right-0 w-1/2 ${
                                sp.rightPageOverrides?.cssClass || ''
                              }`}
                              style={{ backgroundColor: spRightBg }}
                            />
                            <div
                              className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-6 -translate-x-1/2"
                              style={{
                                background:
                                  'linear-gradient(to right, rgba(0,0,0,0), rgba(0,0,0,0.09) 48%, rgba(0,0,0,0.14) 50%, rgba(0,0,0,0.06) 53%, rgba(0,0,0,0))',
                              }}
                            />
                          </>
                        ) : (
                          <div
                            className={`book-page absolute inset-0 ${
                              sp.rightPageOverrides?.cssClass || ''
                            }`}
                            style={{ backgroundColor: spRightBg }}
                          />
                        )}

                        {shouldMountImages &&
                          sp.blurredBackground?.enabled &&
                          photosMap[sp.blurredBackground.photoId] && (
                            <div className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
                              <img
                                src={
                                  isSpActive
                                    ? getOriginalUrl(
                                        photosMap[sp.blurredBackground.photoId],
                                        sp.blurredBackground.photoId
                                      )
                                    : getThumbUrl(
                                        photosMap[sp.blurredBackground.photoId],
                                        sp.blurredBackground.photoId
                                      )
                                }
                                alt=""
                                draggable={false}
                                style={getBlurredBgImgStyle(sp.blurredBackground, 1)}
                              />
                              {sp.blurredBackground.noiseAmount > 0 && (
                                <div
                                  className="absolute inset-0"
                                  style={getNoiseOverlayStyle(sp.blurredBackground, 1)}
                                />
                              )}
                            </div>
                          )}

                        {showGuides && (
                          <div className="pointer-events-none absolute inset-0 z-30">
                            <div
                              className="absolute border border-dashed border-[#2563EB]/30"
                              style={{
                                left: `${mPctX}%`,
                                right: `${mPctX}%`,
                                top: `${mPctY}%`,
                                bottom: `${mPctY}%`,
                              }}
                            />
                            {sp.kind === 'spread' && (
                              <div className="absolute inset-y-0 left-1/2 w-px bg-[#2563EB]/35" />
                            )}
                          </div>
                        )}

                        {sp.items.length === 0 && (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                            <div className="text-center text-xs text-[#71717A]">
                              Drag a photograph here from any page or the filmstrip below
                            </div>
                          </div>
                        )}

                        {shouldMountImages &&
                          [...sp.items]
                            .sort((a, b) => a.zIndex - b.zIndex)
                            .map((item) => {
                              const photo = photosMap[item.photoId];
                              const isSel = isSpActive && selectedItemId === item.id;
                              const pageOv = getItemPageOverride(sp, item);
                              const frameEnabled =
                                !item.fullBleed &&
                                (item.frameOverride?.enabled ??
                                  pageOv?.frameEnabled ??
                                  project.globalDesign.frameEnabled);
                              const frameWidth =
                                item.frameOverride?.widthPx ??
                                pageOv?.frameWidthPx ??
                                project.globalDesign.frameWidthPx;
                              const canvasRefWidthPx = sp.kind === 'spread' ? 880 : 440;
                              const borderPreviewScale = Math.min(
                                1,
                                canvasRefWidthPx / Math.max(1, spWMm * (96 / 25.4))
                              );
                              const renderedFrameWidth =
                                frameEnabled && frameWidth > 0
                                  ? Math.max(
                                      1,
                                      Number((frameWidth * borderPreviewScale).toFixed(2))
                                    )
                                  : 0;
                              const frameColor =
                                item.frameOverride?.color ??
                                pageOv?.frameColor ??
                                project.globalDesign.frameColor;
                              const radius = item.fullBleed
                                ? 0
                                : item.frameOverride?.radiusPx ??
                                  pageOv?.cornerRadiusPx ??
                                  project.globalDesign.cornerRadiusPx;
                              const innerRadius = Math.max(0, radius - renderedFrameWidth);
                              const crop = item.crop || DEFAULT_ITEM_CROP;
                              const itemRatio = getCroppedPhotoRatio(
                                photo,
                                crop,
                                item.rotationDeg
                              );
                              const imgSrc = isSpActive
                                ? getOriginalUrl(photo, item.photoId)
                                : getThumbUrl(photo, item.photoId);

                              return (
                                <div
                                  key={item.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onChangeSpreadIndex(spIdx);
                                    setSelectedItemId(item.id);
                                  }}
                                  onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    onChangeSpreadIndex(spIdx);
                                    onOpenCropForItem(sp.id, item);
                                  }}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    onChangeSpreadIndex(spIdx);
                                    setSelectedItemId(item.id);
                                    setIsMovingPlacedItem(true);
                                    dragItemRef.current = {
                                      mode: 'move',
                                      sourceSpreadId: sp.id,
                                      sourceSpreadIndex: spIdx,
                                      itemId: item.id,
                                      startX: e.clientX,
                                      startY: e.clientY,
                                      orig: {
                                        xPct: item.xPct,
                                        yPct: item.yPct,
                                        wPct: item.wPct,
                                        hPct: item.hPct,
                                      },
                                      aspectRatio: itemRatio,
                                      fullBleed: Boolean(item.fullBleed),
                                      spreadWMm: spWMm,
                                      spreadHMm: spHMm,
                                    };
                                  }}
                                  className={`book-photo-frame group absolute cursor-move select-none ${
                                    item.cssClass || ''
                                  } ${
                                    isSel
                                      ? 'ring-2 ring-[#2563EB]'
                                      : (photoOccurrences[item.photoId]?.length || 0) > 1
                                      ? 'ring-2 ring-amber-500'
                                      : ''
                                  }`}
                                  style={{
                                    left: `${item.xPct}%`,
                                    top: `${item.yPct}%`,
                                    width: `${item.wPct}%`,
                                    height: `${item.hPct}%`,
                                    zIndex: Math.max(2, item.zIndex),
                                    transform: item.rotationDeg
                                      ? `rotate(${item.rotationDeg}deg)`
                                      : undefined,
                                    borderStyle: renderedFrameWidth > 0 ? 'solid' : 'none',
                                    borderWidth:
                                      renderedFrameWidth > 0 ? `${renderedFrameWidth}px` : 0,
                                    borderColor: frameColor,
                                    borderRadius: `${radius}px`,
                                    boxSizing: 'border-box',
                                  }}
                                >
                                  <div
                                    className="relative h-full w-full overflow-hidden bg-[#E4E4E7]"
                                    style={{ borderRadius: `${innerRadius}px` }}
                                  >
                                    {photo ? (
                                      <img
                                        src={imgSrc}
                                        alt={photo.filename}
                                        loading="lazy"
                                        draggable={false}
                                        style={computeCroppedImgLayout(
                                          photo,
                                          crop,
                                          item.wPct,
                                          item.hPct,
                                          spWMm,
                                          spHMm
                                        )}
                                      />
                                    ) : (
                                      <div className="flex h-full w-full items-center justify-center text-xs text-red-600">
                                        Missing Photo
                                      </div>
                                    )}
                                    {(photoOccurrences[item.photoId]?.length || 0) > 1 && (
                                      <div
                                        title={`${photo?.filename || 'Photo'} is shown ${
                                          photoOccurrences[item.photoId].length
                                        } times in this book`}
                                        className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1 rounded border-2 border-amber-500 bg-amber-100/95 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950 shadow-xs"
                                      >
                                        <AlertTriangle className="h-2.5 w-2.5 text-amber-700" />
                                        {photoOccurrences[item.photoId].length}×
                                      </div>
                                    )}
                                  </div>

                                  {item.caption && (
                                    <div
                                      className={`book-caption pointer-events-none mt-1.5 ${
                                        item.captionPosition === 'overlay-bottom'
                                          ? 'absolute inset-x-3 bottom-2 text-white drop-shadow'
                                          : ''
                                      }`}
                                    >
                                      {item.caption}
                                    </div>
                                  )}

                                  {isSel &&
                                    (['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] as const).map(
                                      (h) => (
                                        <div
                                          key={h}
                                          onPointerDown={(e) => {
                                            e.stopPropagation();
                                            dragItemRef.current = {
                                              mode: h,
                                              sourceSpreadId: sp.id,
                                              sourceSpreadIndex: spIdx,
                                              itemId: item.id,
                                              startX: e.clientX,
                                              startY: e.clientY,
                                              orig: {
                                                xPct: item.xPct,
                                                yPct: item.yPct,
                                                wPct: item.wPct,
                                                hPct: item.hPct,
                                              },
                                              aspectRatio: itemRatio,
                                              fullBleed: Boolean(item.fullBleed),
                                              spreadWMm: spWMm,
                                              spreadHMm: spHMm,
                                            };
                                          }}
                                          className={`absolute z-40 h-2.5 w-2.5 rounded-xs border border-[#2563EB] bg-white ${
                                            h === 'nw'
                                              ? '-left-1.5 -top-1.5 cursor-nwse-resize'
                                              : h === 'ne'
                                              ? '-right-1.5 -top-1.5 cursor-nesw-resize'
                                              : h === 'sw'
                                              ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                              : h === 'se'
                                              ? '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                                              : h === 'n'
                                              ? 'left-1/2 -top-1.5 -translate-x-1/2 cursor-ns-resize'
                                              : h === 's'
                                              ? 'left-1/2 -bottom-1.5 -translate-x-1/2 cursor-ns-resize'
                                              : h === 'w'
                                              ? '-left-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize'
                                              : '-right-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize'
                                          }`}
                                        />
                                      )
                                    )}
                                </div>
                              );
                            })}

                        {(() => {
                          const dateCfg = resolvePageDateSettings(project.globalDesign);
                          if (!dateCfg.enabled) return null;
                          const spreadCanvasRefWidthPx = sp.kind === 'spread' ? 880 : 440;
                          const datePreviewScale = Math.min(
                            1,
                            spreadCanvasRefWidthPx / Math.max(1, spWMm * (96 / 25.4))
                          );
                          const sidesToShow: Array<'left' | 'right'> =
                            sp.kind === 'spread'
                              ? ['left', 'right']
                              : sp.kind === 'single-left'
                              ? ['left']
                              : ['right'];
                          return sidesToShow.map((side) => {
                            const spec = resolvePageDateRenderSpec(
                              sp,
                              side,
                              photosMap,
                              dateCfg
                            );
                            if (!spec) return null;
                            return (
                              <PageCornerDateOverlay
                                key={`corner-date-${sp.id}-${side}`}
                                side={side}
                                text={spec.text}
                                styleConfig={spec.style}
                                pageWidthMm={spWMm}
                                pageHeightMm={spHMm}
                                previewScale={datePreviewScale}
                              />
                            );
                          });
                        })()}
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}

            {/* Bottom Canvas Drop Zones: Create New Page or New Spread */}
            <div className="mt-6 grid w-full grid-cols-2 gap-3 pb-14">
              <div
                ref={(el) => {
                  if (!betweenSlotRefs.current[spreads.length]) {
                    betweenSlotRefs.current[spreads.length] = { page: null, spread: null };
                  }
                  betweenSlotRefs.current[spreads.length].page = el;
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('text/photo-id')) {
                    e.preventDefault();
                    setDropInsertTarget({ idx: spreads.length, kind: 'single-right' });
                  }
                }}
                onDragLeave={() => {
                  if (
                    dropInsertTarget?.idx === spreads.length &&
                    dropInsertTarget.kind === 'single-right'
                  ) {
                    setDropInsertTarget(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const photoId = e.dataTransfer.getData('text/photo-id');
                  setDropInsertTarget(null);
                  setIsDraggingPhoto(false);
                  if (photoId) {
                    insertNewSpreadWithPhoto(photoId, spreads.length, 'single-right');
                  }
                }}
                className={`rounded-md border-2 border-dashed py-5 text-center text-xs transition-colors ${
                  (dropInsertTarget?.idx === spreads.length &&
                    dropInsertTarget.kind === 'single-right') ||
                  (crossMoveTarget?.type === 'insert' &&
                    crossMoveTarget.insertIdx === spreads.length &&
                    crossMoveTarget.kind === 'single-right')
                    ? 'border-[#2563EB] bg-[#2563EB]/12 font-medium text-[#2563EB]'
                    : 'border-[#D4D4D8] bg-white/70 text-[#52525B]'
                }`}
              >
                Drop photo here → New Single Page
              </div>
              <div
                ref={(el) => {
                  if (!betweenSlotRefs.current[spreads.length]) {
                    betweenSlotRefs.current[spreads.length] = { page: null, spread: null };
                  }
                  betweenSlotRefs.current[spreads.length].spread = el;
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('text/photo-id')) {
                    e.preventDefault();
                    setDropInsertTarget({ idx: spreads.length, kind: 'spread' });
                  }
                }}
                onDragLeave={() => {
                  if (
                    dropInsertTarget?.idx === spreads.length &&
                    dropInsertTarget.kind === 'spread'
                  ) {
                    setDropInsertTarget(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const photoId = e.dataTransfer.getData('text/photo-id');
                  setDropInsertTarget(null);
                  setIsDraggingPhoto(false);
                  if (photoId) {
                    insertNewSpreadWithPhoto(photoId, spreads.length, 'spread');
                  }
                }}
                className={`rounded-md border-2 border-dashed py-5 text-center text-xs transition-colors ${
                  (dropInsertTarget?.idx === spreads.length &&
                    dropInsertTarget.kind === 'spread') ||
                  (crossMoveTarget?.type === 'insert' &&
                    crossMoveTarget.insertIdx === spreads.length &&
                    crossMoveTarget.kind === 'spread')
                    ? 'border-[#2563EB] bg-[#2563EB]/12 font-medium text-[#2563EB]'
                    : 'border-[#D4D4D8] bg-white/70 text-[#52525B]'
                }`}
              >
                Drop photo here → New 2-Page Spread
              </div>
            </div>
          </div>
        </div>

        {/* Floating Quick Action Bar for Selected Item */}
        {selectedItem && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-32 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 shadow-lg"
          >
            <button
              type="button"
              onClick={() => onOpenCropForItem(activeSpread.id, selectedItem)}
              className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap"
            >
              <Crop className="h-3.5 w-3.5" />
              Crop
            </button>

            {activeSpread.kind === 'spread' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const targetSide =
                      selectedItem.xPct + selectedItem.wPct / 2 < 50
                        ? 'left-page'
                        : 'right-page';
                    const isAlreadyOnePage =
                      selectedBleedScope === 'left-page' ||
                      selectedBleedScope === 'right-page';
                    setItemFullBleedMode(
                      selectedItem,
                      isAlreadyOnePage ? 'off' : targetSide
                    );
                  }}
                  className={`flex items-center gap-1 rounded px-2 py-1 text-xs font-medium whitespace-nowrap ${
                    selectedBleedScope === 'left-page' ||
                    selectedBleedScope === 'right-page'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#111113] hover:bg-[#F4F4F5]'
                  }`}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  Bleed 1 Page
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setItemFullBleedMode(
                      selectedItem,
                      selectedBleedScope === 'spread' ? 'off' : 'spread'
                    )
                  }
                  className={`flex items-center gap-1 rounded px-2 py-1 text-xs font-medium whitespace-nowrap ${
                    selectedBleedScope === 'spread'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#111113] hover:bg-[#F4F4F5]'
                  }`}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  Bleed Spread
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setItemFullBleedMode(
                    selectedItem,
                    selectedItem.fullBleed ? 'off' : 'single-page'
                  )
                }
                className={`flex items-center gap-1 rounded px-2 py-1 text-xs font-medium whitespace-nowrap ${
                  selectedItem.fullBleed
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#111113] hover:bg-[#F4F4F5]'
                }`}
              >
                <Maximize2 className="h-3.5 w-3.5" />
                {selectedItem.fullBleed ? 'Exit Full Bleed' : 'Full Bleed'}
              </button>
            )}

            {selectedItem.fullBleed && (
              <button
                type="button"
                onClick={() => setItemFullBleedMode(selectedItem, 'off')}
                className="flex items-center gap-1 rounded border border-[#E4E4E7] px-2 py-1 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                Framed
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                updateSpread(activeSpread.id, (sp) => ({
                  ...sp,
                  manuallyEdited: true,
                  items: sp.items.map((it) => {
                    if (it.id !== selectedItem.id) return it;
                    const nextRot = (it.rotationDeg + 90) % 360;
                    if (it.fullBleed) return { ...it, rotationDeg: nextRot };
                    const cx = it.xPct + it.wPct / 2;
                    const cy = it.yPct + it.hPct / 2;
                    const r = fitProportionalRect(
                      photosMap[it.photoId],
                      it.crop,
                      nextRot,
                      Math.max(0, cx - it.wPct / 2),
                      Math.max(0, cy - it.hPct / 2),
                      it.wPct,
                      it.hPct,
                      spreadWidthMm,
                      spreadHeightMm,
                      'center'
                    );
                    return { ...it, ...r, rotationDeg: nextRot };
                  }),
                }));
              }}
              className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Rotate
            </button>

            <select
              value=""
              onChange={(e) => {
                const targetId = e.target.value;
                if (targetId && targetId !== activeSpread.id) {
                  moveItemToAnotherSpread(activeSpread.id, selectedItem.id, targetId);
                }
              }}
              aria-label="Move photo to another spread"
              className="rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 text-[11px] font-medium text-[#111113]"
            >
              <option value="">Move to...</option>
              {spreads.map((sp, i) =>
                sp.id !== activeSpread.id ? (
                  <option key={sp.id} value={sp.id}>
                    {i + 1}. {sp.title || 'Spread'}
                  </option>
                ) : null
              )}
            </select>

            <button
              type="button"
              onClick={() => {
                const dup: SpreadPhotoItem = {
                  ...selectedItem,
                  id: `it_${Date.now().toString(36)}`,
                  xPct: Math.min(85, selectedItem.xPct + 4),
                  yPct: Math.min(85, selectedItem.yPct + 4),
                  zIndex: activeSpread.items.length + 1,
                };
                updateSpread(activeSpread.id, (sp) => ({
                  ...sp,
                  manuallyEdited: true,
                  items: [...sp.items, dup],
                }));
                setSelectedItemId(dup.id);
              }}
              className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              Duplicate
            </button>
            <button
              type="button"
              onClick={() => {
                updateSpread(activeSpread.id, (sp) => ({
                  ...sp,
                  manuallyEdited: true,
                  items: sp.items.filter((it) => it.id !== selectedItem.id),
                }));
                setSelectedItemId(null);
              }}
              className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          </div>
        )}

        {/* Bottom Horizontal Book Photos Filmstrip */}
        <div className="shrink-0 border-t border-[#D4D4D8] bg-white px-4 py-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#52525B]">
            <span>
              <span className="font-semibold text-[#111113]">
                Book Photos ({selectedBookPhotos.length})
              </span>
              <span className="ml-2">
                Scroll through spreads above; drag photos onto any page, between spreads for a new page, or drag placed photos directly across spreads.
              </span>
            </span>
          </div>
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {selectedBookPhotos.map((photo) => {
              const used = usageCounts[photo.id] || 0;
              return (
                <div
                  key={photo.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/photo-id', photo.id);
                    setIsDraggingPhoto(true);
                  }}
                  onDragEnd={() => {
                    setIsDraggingPhoto(false);
                    setDropInsertTarget(null);
                    setDropSpreadIdx(null);
                  }}
                  className={`group relative flex w-24 shrink-0 cursor-grab flex-col rounded p-1 ${
                    used > 1
                      ? 'border-[3px] border-amber-500 bg-amber-50/40'
                      : 'border border-[#E4E4E7] bg-[#FAFAFA] hover:border-[#111113]'
                  }`}
                >
                  <div className="relative h-14 w-full overflow-hidden rounded-xs bg-[#EFEFED]">
                    <img
                      src={getThumbUrl(photo)}
                      alt={photo.filename}
                      className="h-full w-full object-contain"
                    />
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`absolute right-1 top-1 flex items-center gap-0.5 transition-opacity ${
                        photo.priority !== 'standard'
                          ? 'opacity-100'
                          : 'opacity-85 sm:opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {onUpdatePhotoMeta && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePhotoMeta(photo.id, {
                                priority: photo.priority === 'hero' ? 'standard' : 'hero',
                              })
                            }
                            title={
                              photo.priority === 'hero'
                                ? '2-Page Spread active (click to reset)'
                                : 'Mark as 2-Page Spread'
                            }
                            className={`rounded p-0.5 shadow-xs transition-colors ${
                              photo.priority === 'hero'
                                ? 'bg-[#2563EB] text-white'
                                : 'bg-white/95 text-[#111113] hover:bg-[#2563EB] hover:text-white'
                            }`}
                          >
                            <BookOpen className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePhotoMeta(photo.id, {
                                priority:
                                  photo.priority === 'favourite' ? 'standard' : 'favourite',
                              })
                            }
                            title={
                              photo.priority === 'favourite'
                                ? 'Favourite active (solo page — click to reset)'
                                : 'Favourite (solo page)'
                            }
                            className={`rounded p-0.5 shadow-xs transition-colors ${
                              photo.priority === 'favourite'
                                ? 'bg-[#111113] text-amber-300'
                                : 'bg-white/95 text-[#111113] hover:bg-[#111113] hover:text-amber-300'
                            }`}
                          >
                            <Star
                              className="h-3 w-3"
                              fill={photo.priority === 'favourite' ? 'currentColor' : 'none'}
                            />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => placePhotoOnSpread(photo.id)}
                        title="Add to active spread"
                        className="rounded bg-white/95 p-0.5 text-[#111113] shadow-xs transition-colors hover:bg-[#111113] hover:text-white"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[#52525B] tabular-nums">
                    <span className="truncate">{photo.filename}</span>
                    {used > 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          const locs = photoOccurrences[photo.id] || [];
                          if (locs.length > 0) {
                            const nextLoc =
                              locs.find((l) => l.spreadIdx !== activeSpreadIndex) || locs[0];
                            scrollToSpread(nextLoc.spreadId, nextLoc.spreadIdx);
                          }
                        }}
                        title={`Warning: placed ${used}× across pages (click to jump)`}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-100 px-1 py-0.2 font-semibold text-amber-900 hover:bg-amber-200"
                      >
                        <AlertTriangle className="h-2.5 w-2.5 text-amber-700" />
                        {used}×
                      </button>
                    ) : (
                      <span className="shrink-0">{used > 0 ? `${used}×` : '0'}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </main>

      {/* Right Inspector — Clean Controls First, Technical Options Collapsed */}
      <aside className="flex w-80 shrink-0 flex-col border-l border-[#D4D4D8] bg-white">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-5 py-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111113]">
            <Palette className="h-3.5 w-3.5" />
            <span>Step 4 · Page &amp; Frame Style</span>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5 text-xs">
          {selectedItem && (
            <div className="space-y-3 border-b border-[#E4E4E7] pb-5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#111113]">Selected Photo</span>
                <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                  {Math.round(selectedItem.wPct)}% × {Math.round(selectedItem.hPct)}%
                </span>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] text-[#52525B]">
                  Framing &amp; Full Bleed
                </div>
                {activeSpread.kind === 'spread' ? (
                  <div className="grid grid-cols-4 gap-1 rounded bg-[#F4F4F5] p-1">
                    {(
                      [
                        ['off', 'Framed'],
                        ['left-page', '1 Pg (L)'],
                        ['right-page', '1 Pg (R)'],
                        ['spread', 'Spread'],
                      ] as const
                    ).map(([scope, label]) => (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => setItemFullBleedMode(selectedItem, scope)}
                        className={`rounded py-1 text-[10px] font-medium transition-colors ${
                          selectedBleedScope === scope
                            ? 'bg-white text-[#111113] shadow-xs'
                            : 'text-[#52525B] hover:text-[#111113]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1 rounded bg-[#F4F4F5] p-1">
                    {(
                      [
                        ['off', 'Framed'],
                        ['single-page', 'Full Bleed Page'],
                      ] as const
                    ).map(([scope, label]) => (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => setItemFullBleedMode(selectedItem, scope)}
                        className={`rounded py-1 text-[11px] font-medium transition-colors ${
                          selectedBleedScope === scope
                            ? 'bg-white text-[#111113] shadow-xs'
                            : 'text-[#52525B] hover:text-[#111113]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {!selectedItem.fullBleed && (
                <div>
                  <div className="flex justify-between text-[11px] text-[#52525B]">
                    <span>Photo Size</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(selectedItem.wPct)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={1}
                    value={Math.min(100, Math.round(selectedItem.wPct))}
                    onChange={(e) =>
                      scaleFramedItemProportionally(
                        selectedItem,
                        Number(e.target.value),
                        null
                      )
                    }
                    className="mt-1 w-full accent-[#2563EB]"
                  />
                </div>
              )}

              <div>
                <div className="mb-1.5 text-[11px] text-[#52525B]">
                  Max Size (Keep Aspect · No Bleed)
                </div>
                {activeSpread.kind === 'spread' ? (
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={() => fitSelectedItemMaxNoBleed(selectedItem, 'page-margin')}
                      title="Fill inside this page's margin guides without crossing into bleed"
                      className="rounded border border-[#E4E4E7] bg-[#FAFAFA] py-1.5 text-[10px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
                    >
                      Page Margin
                    </button>
                    <button
                      type="button"
                      onClick={() => fitSelectedItemMaxNoBleed(selectedItem, 'page-trim')}
                      title="Fill proportionally right up to this page's trim edge without going over the bleed"
                      className="rounded border border-[#E4E4E7] bg-[#FAFAFA] py-1.5 text-[10px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
                    >
                      Page Trim
                    </button>
                    <button
                      type="button"
                      onClick={() => fitSelectedItemMaxNoBleed(selectedItem, 'spread-trim')}
                      title="Fill proportionally across both pages up to the trim edge without going over the bleed"
                      className="rounded border border-[#E4E4E7] bg-[#FAFAFA] py-1.5 text-[10px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
                    >
                      Spread Trim
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => fitSelectedItemMaxNoBleed(selectedItem, 'page-margin')}
                      title="Fill inside the page margin guides without going over the bleed"
                      className="rounded border border-[#E4E4E7] bg-[#FAFAFA] py-1.5 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
                    >
                      Inside Margin
                    </button>
                    <button
                      type="button"
                      onClick={() => fitSelectedItemMaxNoBleed(selectedItem, 'page-trim')}
                      title="Maximize proportionally up to the trim edge without going over the bleed"
                      className="rounded border border-[#E4E4E7] bg-[#FAFAFA] py-1.5 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
                    >
                      Max to Trim
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="text-[11px] text-[#52525B]">Caption</label>
                <input
                  type="text"
                  value={selectedItem.caption || ''}
                  onChange={(e) =>
                    updateSpread(activeSpread.id, (sp) => ({
                      ...sp,
                      items: sp.items.map((it) =>
                        it.id === selectedItem.id ? { ...it, caption: e.target.value } : it
                      ),
                    }))
                  }
                  placeholder="Optional caption..."
                  className="mt-1 w-full rounded border border-[#E4E4E7] px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedItem((v) => !v)}
                  className="flex items-center gap-1 text-[11px] font-medium text-[#52525B] hover:text-[#111113]"
                >
                  {showAdvancedItem ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                  <span>Exact Coordinates &amp; CSS</span>
                </button>
                {showAdvancedItem && (
                  <div className="mt-2.5 space-y-2.5 rounded border border-[#E4E4E7] bg-[#FAFAFA] p-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-[#52525B]">X (%)</label>
                        <input
                          type="number"
                          value={selectedItem.xPct}
                          onChange={(e) =>
                            updateSpread(activeSpread.id, (sp) => ({
                              ...sp,
                              manuallyEdited: true,
                              items: sp.items.map((it) =>
                                it.id === selectedItem.id
                                  ? { ...it, xPct: Number(e.target.value) }
                                  : it
                              ),
                            }))
                          }
                          className="mt-1 w-full rounded border border-[#E4E4E7] bg-white px-2 py-1 font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[#52525B]">Y (%)</label>
                        <input
                          type="number"
                          value={selectedItem.yPct}
                          onChange={(e) =>
                            updateSpread(activeSpread.id, (sp) => ({
                              ...sp,
                              manuallyEdited: true,
                              items: sp.items.map((it) =>
                                it.id === selectedItem.id
                                  ? { ...it, yPct: Number(e.target.value) }
                                  : it
                              ),
                            }))
                          }
                          className="mt-1 w-full rounded border border-[#E4E4E7] bg-white px-2 py-1 font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[#52525B]">Width (%)</label>
                        <input
                          type="number"
                          value={selectedItem.wPct}
                          onChange={(e) =>
                            scaleFramedItemProportionally(
                              selectedItem,
                              Number(e.target.value) || 10,
                              null
                            )
                          }
                          className="mt-1 w-full rounded border border-[#E4E4E7] bg-white px-2 py-1 font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[#52525B]">Height (%)</label>
                        <input
                          type="number"
                          value={selectedItem.hPct}
                          onChange={(e) =>
                            scaleFramedItemProportionally(
                              selectedItem,
                              null,
                              Number(e.target.value) || 10
                            )
                          }
                          className="mt-1 w-full rounded border border-[#E4E4E7] bg-white px-2 py-1 font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] text-[#52525B]">CSS Class</label>
                      <input
                        type="text"
                        value={selectedItem.cssClass || ''}
                        onChange={(e) =>
                          updateSpread(activeSpread.id, (sp) => ({
                            ...sp,
                            items: sp.items.map((it) =>
                              it.id === selectedItem.id
                                ? { ...it, cssClass: e.target.value }
                                : it
                            ),
                          }))
                        }
                        placeholder="e.g. frame-gallery photo-monochrome"
                        className="mt-1 w-full rounded border border-[#E4E4E7] bg-white px-2 py-1 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="space-y-3 border-b border-[#E4E4E7] pb-5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#111113]">Current Spread / Page</span>
              <button
                type="button"
                onClick={() =>
                  updateSpread(activeSpread.id, (sp) => ({
                    ...sp,
                    kind: sp.kind === 'spread' ? 'single-right' : 'spread',
                  }))
                }
                className="text-[11px] font-medium text-[#2563EB] hover:underline"
              >
                Switch to {activeSpread.kind === 'spread' ? 'Single Page' : '2-Page Spread'}
              </button>
            </div>

            <div>
              <label className="text-[11px] text-[#52525B]">Spread Title</label>
              <input
                type="text"
                value={activeSpread.title || ''}
                onChange={(e) =>
                  updateSpread(activeSpread.id, (sp) => ({ ...sp, title: e.target.value }))
                }
                className="mt-1 w-full rounded border border-[#E4E4E7] px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-[#52525B]">
                  {activeSpread.kind === 'spread' ? 'Left Page Color' : 'Page Color'}
                </label>
                <div className="mt-1 flex items-center gap-1.5">
                  <input
                    type="color"
                    value={leftPageBg}
                    onChange={(e) =>
                      updateSpread(activeSpread.id, (sp) => ({
                        ...sp,
                        leftPageOverrides: {
                          ...sp.leftPageOverrides,
                          backgroundColor: e.target.value,
                        },
                        ...(sp.kind !== 'spread'
                          ? {
                              rightPageOverrides: {
                                ...sp.rightPageOverrides,
                                backgroundColor: e.target.value,
                              },
                            }
                          : {}),
                      }))
                    }
                    className="h-7 w-9 cursor-pointer rounded border border-[#E4E4E7]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateSpread(activeSpread.id, (sp) => ({
                        ...sp,
                        leftPageOverrides: undefined,
                      }))
                    }
                    className="text-[10px] text-[#52525B] hover:text-[#111113]"
                  >
                    Reset
                  </button>
                </div>
              </div>
              {activeSpread.kind === 'spread' && (
                <div>
                  <label className="text-[11px] text-[#52525B]">Right Page Color</label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      type="color"
                      value={rightPageBg}
                      onChange={(e) =>
                        updateSpread(activeSpread.id, (sp) => ({
                          ...sp,
                          rightPageOverrides: {
                            ...sp.rightPageOverrides,
                            backgroundColor: e.target.value,
                          },
                        }))
                      }
                      className="h-7 w-9 cursor-pointer rounded border border-[#E4E4E7]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateSpread(activeSpread.id, (sp) => ({
                          ...sp,
                          rightPageOverrides: undefined,
                        }))
                      }
                      className="text-[10px] text-[#52525B] hover:text-[#111113]"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              )}
            </div>

            {(activeSpread.blurredBackground?.enabled ||
              activeSpread.items.length > 0 ||
              bgTexturePhotos.length > 0) && (() => {
              const bg = activeSpread.blurredBackground;
              const fallbackPhotoId =
                bg?.photoId ||
                activeSpread.items[0]?.photoId ||
                bgTexturePhotos[0]?.id ||
                '';
              const fallbackIsTex = Boolean(photosMap[fallbackPhotoId]?.isBackgroundTexture);
              const currentBg: BlurredBackgroundEffect = bg ?? {
                enabled: false,
                photoId: fallbackPhotoId,
                blurEnabled: !fallbackIsTex,
                blurAmount: fallbackIsTex
                  ? DEFAULT_TEXTURE_BG_SETTINGS.blurAmount
                  : DEFAULT_BLUR_SETTINGS.blurAmount,
                noiseAmount: fallbackIsTex
                  ? DEFAULT_TEXTURE_BG_SETTINGS.noiseAmount
                  : DEFAULT_BLUR_SETTINGS.noiseAmount,
                noiseScale: DEFAULT_BLUR_SETTINGS.noiseScale,
                saturation: fallbackIsTex
                  ? DEFAULT_TEXTURE_BG_SETTINGS.saturation
                  : DEFAULT_BLUR_SETTINGS.saturation,
              };
              const isBlurChecked = currentBg.blurEnabled !== false;
              const updateBlurBg = (patch: Partial<BlurredBackgroundEffect>) => {
                updateSpread(activeSpread.id, (sp) => ({
                  ...sp,
                  manuallyEdited: true,
                  blurredBackground: {
                    ...currentBg,
                    photoId: currentBg.photoId || fallbackPhotoId,
                    ...patch,
                  },
                }));
              };

              return (
                <div className="space-y-2.5 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-3">
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-[#111113]">
                    <span>
                      {bgTexturePhotos.length > 0
                        ? 'Image / Texture Background'
                        : 'Blurred Photo Background'}
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(currentBg.enabled)}
                      onChange={(e) => {
                        const targetId = currentBg.photoId || fallbackPhotoId;
                        const targetTex = Boolean(photosMap[targetId]?.isBackgroundTexture);
                        updateBlurBg({
                          enabled: e.target.checked,
                          photoId: targetId,
                          blurEnabled:
                            bg?.blurEnabled !== undefined ? bg.blurEnabled : !targetTex,
                        });
                      }}
                      className="h-3.5 w-3.5 accent-[#2563EB]"
                    />
                  </label>

                  {currentBg.enabled && (
                    <div className="space-y-2.5 border-t border-[#E4E4E7] pt-2.5">
                      {(activeSpread.items.length > 0 || bgTexturePhotos.length > 0) && (
                        <div>
                          <label className="text-[11px] text-[#52525B]">
                            Source Image / Texture
                          </label>
                          <select
                            value={currentBg.photoId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              const isTex = Boolean(photosMap[nextId]?.isBackgroundTexture);
                              updateBlurBg({
                                photoId: nextId,
                                blurEnabled: !isTex,
                                noiseAmount: isTex ? 0 : DEFAULT_BLUR_SETTINGS.noiseAmount,
                                saturation: isTex ? 100 : DEFAULT_BLUR_SETTINGS.saturation,
                              });
                            }}
                            className="mt-1 w-full rounded border border-[#E4E4E7] bg-white px-2 py-1 text-[11px] text-[#111113]"
                          >
                            {bgTexturePhotos.length > 0 && (
                              <optgroup label="BG Folder Textures (Unblurred)">
                                {bgTexturePhotos.map((tex) => (
                                  <option key={tex.id} value={tex.id}>
                                    {tex.filename}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {activeSpread.items.length > 0 && (
                              <optgroup label="Photos on This Spread">
                                {activeSpread.items.map((it, idx) => (
                                  <option key={it.id} value={it.photoId}>
                                    {idx + 1}. {photosMap[it.photoId]?.filename || it.photoId}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </div>
                      )}

                      {bgTexturePhotos.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {bgTexturePhotos.slice(0, 12).map((tex) => {
                            const selectedTex = currentBg.photoId === tex.id;
                            return (
                              <button
                                key={tex.id}
                                type="button"
                                title={`Use BG texture: ${tex.filename} (blur unchecked)`}
                                onClick={() =>
                                  updateBlurBg({
                                    enabled: true,
                                    photoId: tex.id,
                                    blurEnabled: false,
                                    noiseAmount: 0,
                                    saturation: 100,
                                  })
                                }
                                className={`h-7 w-7 overflow-hidden rounded border transition-all ${
                                  selectedTex
                                    ? 'border-[#2563EB] ring-2 ring-[#2563EB]/40'
                                    : 'border-[#D4D4D8] hover:border-[#111113]'
                                }`}
                              >
                                <img
                                  src={getThumbUrl(tex, tex.id)}
                                  alt={tex.filename}
                                  className="h-full w-full object-cover"
                                />
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <label className="flex cursor-pointer items-center justify-between gap-2 rounded border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111113]">
                        <span>Blur Background</span>
                        <input
                          type="checkbox"
                          checked={isBlurChecked}
                          onChange={(e) =>
                            updateBlurBg({
                              blurEnabled: e.target.checked,
                              blurAmount:
                                e.target.checked && currentBg.blurAmount <= 0
                                  ? DEFAULT_BLUR_SETTINGS.blurAmount
                                  : currentBg.blurAmount,
                            })
                          }
                          className="h-3.5 w-3.5 accent-[#2563EB]"
                        />
                      </label>

                      {isBlurChecked && (
                        <div>
                          <div className="flex justify-between text-[11px] text-[#52525B]">
                            <span>Blur Amount</span>
                            <span className="font-mono tabular-nums">{currentBg.blurAmount}px</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={150}
                            step={1}
                            value={currentBg.blurAmount}
                            onChange={(e) => updateBlurBg({ blurAmount: Number(e.target.value) })}
                            className="mt-1 w-full accent-[#2563EB]"
                          />
                        </div>
                      )}

                      <div>
                        <div className="flex justify-between text-[11px] text-[#52525B]">
                          <span>Noise Amount</span>
                          <span className="font-mono tabular-nums">{currentBg.noiseAmount}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={currentBg.noiseAmount}
                          onChange={(e) => updateBlurBg({ noiseAmount: Number(e.target.value) })}
                          className="mt-1 w-full accent-[#2563EB]"
                        />
                      </div>

                      {currentBg.noiseAmount > 0 && (
                        <div>
                          <div className="flex justify-between text-[11px] text-[#52525B]">
                            <span>Noise Scale</span>
                            <span className="font-mono tabular-nums">
                              {currentBg.noiseScale.toFixed(1)}×
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.5}
                            max={4}
                            step={0.1}
                            value={currentBg.noiseScale}
                            onChange={(e) => updateBlurBg({ noiseScale: Number(e.target.value) })}
                            className="mt-1 w-full accent-[#2563EB]"
                          />
                        </div>
                      )}

                      <div>
                        <div className="flex justify-between text-[11px] text-[#52525B]">
                          <span>Saturation</span>
                          <span className="font-mono tabular-nums">{currentBg.saturation}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={200}
                          step={1}
                          value={currentBg.saturation}
                          onChange={(e) => updateBlurBg({ saturation: Number(e.target.value) })}
                          className="mt-1 w-full accent-[#2563EB]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {(() => {
              const isSpreadKind = activeSpread.kind === 'spread';
              const effectiveScope: 'both' | 'left' | 'right' = isSpreadKind
                ? pageBorderScope
                : 'both';
              const itemMatchesScope = (it: SpreadPhotoItem) => {
                if (!isSpreadKind || effectiveScope === 'both') return true;
                const cx = it.xPct + it.wPct / 2;
                return effectiveScope === 'left' ? cx < 50 : cx >= 50;
              };
              const targetFramedItems = activeSpread.items.filter(
                (it) => !it.fullBleed && itemMatchesScope(it)
              );
              const sampleItem = targetFramedItems[0];
              const targetOv =
                !isSpreadKind
                  ? activeSpread.rightPageOverrides ||
                    activeSpread.leftPageOverrides ||
                    activeSpread.spreadOverrides
                  : effectiveScope === 'left'
                  ? activeSpread.leftPageOverrides || activeSpread.spreadOverrides
                  : effectiveScope === 'right'
                  ? activeSpread.rightPageOverrides || activeSpread.spreadOverrides
                  : activeSpread.spreadOverrides ||
                    activeSpread.leftPageOverrides ||
                    activeSpread.rightPageOverrides;
              const targetBg =
                effectiveScope === 'right'
                  ? rightPageBg
                  : effectiveScope === 'left'
                  ? leftPageBg
                  : leftPageBg;

              const currentEnabled =
                targetOv?.frameEnabled ??
                sampleItem?.frameOverride?.enabled ??
                project.globalDesign.frameEnabled;
              const currentWidth = currentEnabled
                ? targetOv?.frameWidthPx ??
                  sampleItem?.frameOverride?.widthPx ??
                  project.globalDesign.frameWidthPx
                : 0;
              const currentRadius =
                targetOv?.cornerRadiusPx ??
                sampleItem?.frameOverride?.radiusPx ??
                project.globalDesign.cornerRadiusPx;
              const currentColor = resolveContrastFrameColor(
                targetBg,
                targetOv?.frameColor ??
                  sampleItem?.frameOverride?.color ??
                  project.globalDesign.frameColor
              );

              const hasPageBorderOverride =
                targetOv?.frameEnabled !== undefined ||
                targetOv?.frameWidthPx !== undefined ||
                targetOv?.cornerRadiusPx !== undefined ||
                targetOv?.frameColor !== undefined ||
                targetFramedItems.some((it) => it.frameOverride !== undefined);

              const applyPageBorderPatch = (patch: {
                frameEnabled?: boolean;
                frameWidthPx?: number;
                cornerRadiusPx?: number;
                frameColor?: string;
              }) => {
                updateSpread(activeSpread.id, (sp) => {
                  const spIsSpread = sp.kind === 'spread';
                  const matches = (it: SpreadPhotoItem) => {
                    if (!spIsSpread || effectiveScope === 'both') return true;
                    const cx = it.xPct + it.wPct / 2;
                    return effectiveScope === 'left' ? cx < 50 : cx >= 50;
                  };
                  const nextSp: BookSpread = {
                    ...sp,
                    manuallyEdited: true,
                    items: sp.items.map((it) => {
                      if (it.fullBleed || !matches(it)) return it;
                      const prevOv = it.frameOverride || {};
                      return {
                        ...it,
                        frameOverride: {
                          ...prevOv,
                          ...(patch.frameEnabled !== undefined
                            ? { enabled: patch.frameEnabled }
                            : {}),
                          ...(patch.frameWidthPx !== undefined
                            ? { widthPx: patch.frameWidthPx }
                            : {}),
                          ...(patch.cornerRadiusPx !== undefined
                            ? { radiusPx: patch.cornerRadiusPx }
                            : {}),
                          ...(patch.frameColor !== undefined
                            ? { color: patch.frameColor }
                            : !prevOv.color
                            ? { color: currentColor }
                            : {}),
                        },
                      };
                    }),
                  };
                  if (!spIsSpread || effectiveScope === 'both') {
                    nextSp.spreadOverrides = { ...sp.spreadOverrides, ...patch };
                    nextSp.leftPageOverrides = { ...sp.leftPageOverrides, ...patch };
                    nextSp.rightPageOverrides = { ...sp.rightPageOverrides, ...patch };
                  } else if (effectiveScope === 'left') {
                    nextSp.leftPageOverrides = { ...sp.leftPageOverrides, ...patch };
                  } else {
                    nextSp.rightPageOverrides = { ...sp.rightPageOverrides, ...patch };
                  }
                  return nextSp;
                });
              };

              const resetPageBorders = () => {
                const stripBorderFields = (ov: BookSpread['leftPageOverrides']) => {
                  if (!ov) return undefined;
                  const next = { ...ov };
                  delete next.frameEnabled;
                  delete next.frameWidthPx;
                  delete next.frameColor;
                  delete next.cornerRadiusPx;
                  return Object.keys(next).length > 0 ? next : undefined;
                };
                updateSpread(activeSpread.id, (sp) => {
                  const spIsSpread = sp.kind === 'spread';
                  const matches = (it: SpreadPhotoItem) => {
                    if (!spIsSpread || effectiveScope === 'both') return true;
                    const cx = it.xPct + it.wPct / 2;
                    return effectiveScope === 'left' ? cx < 50 : cx >= 50;
                  };
                  return {
                    ...sp,
                    items: sp.items.map((it) =>
                      !matches(it) ? it : { ...it, frameOverride: undefined }
                    ),
                    ...(!spIsSpread || effectiveScope === 'both'
                      ? {
                          spreadOverrides: stripBorderFields(sp.spreadOverrides),
                          leftPageOverrides: stripBorderFields(sp.leftPageOverrides),
                          rightPageOverrides: stripBorderFields(sp.rightPageOverrides),
                        }
                      : effectiveScope === 'left'
                      ? { leftPageOverrides: stripBorderFields(sp.leftPageOverrides) }
                      : { rightPageOverrides: stripBorderFields(sp.rightPageOverrides) }),
                  };
                });
              };

              return (
                <div className="space-y-2.5 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#111113]">
                      {isSpreadKind
                        ? 'Borders & Corners (This Page)'
                        : 'Borders & Corners (Single Page)'}
                    </span>
                    {hasPageBorderOverride && (
                      <button
                        type="button"
                        onClick={resetPageBorders}
                        className="text-[10px] font-medium text-[#52525B] hover:text-[#111113]"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {isSpreadKind && (
                    <div className="grid grid-cols-3 gap-1 rounded bg-[#E4E4E7]/70 p-0.5">
                      {(
                        [
                          ['both', 'Both'],
                          ['left', 'Left Pg'],
                          ['right', 'Right Pg'],
                        ] as const
                      ).map(([sc, label]) => (
                        <button
                          key={sc}
                          type="button"
                          onClick={() => setPageBorderScope(sc)}
                          className={`rounded py-1 text-[10px] font-medium transition-colors ${
                            effectiveScope === sc
                              ? 'bg-white text-[#111113] shadow-xs'
                              : 'text-[#52525B] hover:text-[#111113]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-[11px] text-[#52525B]">
                      <span>Page Border Width</span>
                      <span className="font-mono tabular-nums">
                        {currentWidth === 0 ? 'Off' : `${currentWidth}px`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={12}
                      step={0.5}
                      value={currentWidth}
                      onChange={(e) => {
                        const w = Number(e.target.value);
                        applyPageBorderPatch({
                          frameEnabled: w > 0,
                          frameWidthPx: w,
                          cornerRadiusPx: currentRadius,
                          frameColor: currentColor,
                        });
                      }}
                      className="mt-1 w-full accent-[#2563EB]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[#52525B]">
                      <span>Page Rounded Corners</span>
                      <span className="font-mono tabular-nums">{currentRadius}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={32}
                      step={1}
                      value={currentRadius}
                      onChange={(e) =>
                        applyPageBorderPatch({ cornerRadiusPx: Number(e.target.value) })
                      }
                      className="mt-1 w-full accent-[#2563EB]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#52525B]">Page Border Color</span>
                    <input
                      type="color"
                      value={currentColor}
                      onChange={(e) =>
                        applyPageBorderPatch({
                          frameColor: e.target.value,
                          frameEnabled: currentWidth > 0 ? true : undefined,
                        })
                      }
                      className="h-6 w-10 cursor-pointer rounded border border-[#E4E4E7]"
                    />
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="space-y-3 border-b border-[#E4E4E7] pb-5">
            <div className="flex items-center gap-1.5 font-semibold text-[#111113]">
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>All-Pages Settings</span>
            </div>
            <div className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-3 text-[11px] text-[#52525B] space-y-1.5">
              {(() => {
                const dateCfg = resolvePageDateSettings(project.globalDesign);
                return (
                  <>
                    <div className="flex items-center justify-between">
                      <span>Book page color</span>
                      <span className="flex items-center gap-1.5 font-mono text-[#111113]">
                        <span
                          className="inline-block h-3 w-3 rounded-xs border border-[#D4D4D8]"
                          style={{ backgroundColor: project.globalDesign.backgroundColor }}
                        />
                        {project.globalDesign.backgroundColor}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Borders &amp; corners</span>
                      <span className="font-mono text-[#111113]">
                        {project.globalDesign.frameEnabled
                          ? `${project.globalDesign.frameWidthPx}px`
                          : 'Off'}{' '}
                        · {project.globalDesign.cornerRadiusPx}px radius
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Corner dates</span>
                      <span className="font-medium text-[#111113]">
                        {!dateCfg.enabled
                          ? 'Hidden'
                          : dateCfg.fullBleedMode === 'hide'
                          ? `${dateCfg.standardStyle.verticalPosition === 'bottom' ? 'Bottom' : 'Top'} (hidden on bleed)`
                          : dateCfg.fullBleedMode === 'custom'
                          ? `${dateCfg.standardStyle.verticalPosition === 'bottom' ? 'Bottom' : 'Top'} (custom bleed)`
                          : `${dateCfg.standardStyle.verticalPosition === 'bottom' ? 'Bottom' : 'Top'} (all pages)`}
                      </span>
                    </div>
                  </>
                );
              })()}
            </div>
            {onGoToGlobalSettings && (
              <button
                type="button"
                onClick={onGoToGlobalSettings}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-[#E4E4E7] bg-white py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5]"
              >
                <span>Open Step 3: All Pages Settings</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Collapsible Advanced Custom CSS */}
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setShowCustomCss((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-medium text-[#52525B] hover:text-[#111113]"
            >
              <span className="flex items-center gap-1.5">
                <Code2 className="h-3.5 w-3.5" />
                <span>Advanced &amp; Custom CSS</span>
              </span>
              {showCustomCss ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {showCustomCss && (
              <div className="space-y-3 pt-1">
                <div>
                  <label className="text-[11px] text-[#52525B]">Spread CSS Class</label>
                  <input
                    type="text"
                    value={activeSpread.spreadOverrides?.cssClass || ''}
                    onChange={(e) =>
                      updateSpread(activeSpread.id, (sp) => ({
                        ...sp,
                        spreadOverrides: { ...sp.spreadOverrides, cssClass: e.target.value },
                      }))
                    }
                    placeholder="e.g. page-dark or page-linen"
                    className="mt-1 w-full rounded border border-[#E4E4E7] px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#111113]">
                    Book Stylesheet
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateProject({ ...project, customCss: defaultCss })}
                    className="flex items-center gap-1 text-[11px] text-[#52525B] hover:text-[#111113]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>

                <textarea
                  spellCheck={false}
                  rows={8}
                  value={project.customCss}
                  onChange={(e) => onUpdateProject({ ...project, customCss: e.target.value })}
                  className="w-full rounded-md border border-[#E4E4E7] bg-[#141416] p-2.5 font-mono text-[11px] leading-relaxed text-[#E4E4E7] focus:border-[#2563EB] focus:outline-none"
                />

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {[
                    'page-dark',
                    'page-linen',
                    'frame-gallery',
                    'frame-hairline',
                    'photo-monochrome',
                  ].map((cls) => (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => {
                        if (selectedItem) {
                          const existing = selectedItem.cssClass || '';
                          const next = existing.includes(cls)
                            ? existing.replace(cls, '').trim()
                            : `${existing} ${cls}`.trim();
                          updateSpread(activeSpread.id, (sp) => ({
                            ...sp,
                            items: sp.items.map((it) =>
                              it.id === selectedItem.id ? { ...it, cssClass: next } : it
                            ),
                          }));
                        } else {
                          const existing = activeSpread.spreadOverrides?.cssClass || '';
                          const next = existing.includes(cls)
                            ? existing.replace(cls, '').trim()
                            : `${existing} ${cls}`.trim();
                          updateSpread(activeSpread.id, (sp) => ({
                            ...sp,
                            spreadOverrides: { ...sp.spreadOverrides, cssClass: next },
                          }));
                        }
                      }}
                      className="rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 font-mono text-[10px] text-[#111113] hover:bg-[#F4F4F5]"
                    >
                      .{cls}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
