import type React from 'react';
import type { BlurredBackgroundEffect, BookProject, CropState, LibraryPhoto } from '../types/studio';

export const DEFAULT_BLUR_SETTINGS = {
  blurAmount: 70,
  noiseAmount: 22,
  noiseScale: 1.4,
  saturation: 110,
};

export const DEFAULT_TEXTURE_BG_SETTINGS = {
  blurEnabled: false,
  blurAmount: 70,
  noiseAmount: 0,
  noiseScale: 1.4,
  saturation: 100,
};

const SVG_GRAIN_TILE =
  `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">` +
  `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="2" stitchTiles="stitch"/>` +
  `<feColorMatrix type="saturate" values="0"/></filter>` +
  `<rect width="160" height="160" filter="url(#g)" opacity="1"/></svg>`;

export const GRAIN_DATA_URI = `url("data:image/svg+xml,${encodeURIComponent(SVG_GRAIN_TILE)}")`;

export function getBlurredBgImgStyle(
  bg: BlurredBackgroundEffect,
  previewScale = 1
): React.CSSProperties {
  const blurOn = bg.blurEnabled !== false && bg.blurAmount > 0;
  const satPct = Math.max(0, Math.min(250, bg.saturation));
  if (!blurOn) {
    return {
      position: 'absolute',
      left: '0%',
      top: '0%',
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      filter: satPct !== 100 ? `saturate(${satPct}%)` : undefined,
      transform: 'translateZ(0)',
    };
  }
  const blurPx = Math.max(0, bg.blurAmount * previewScale);
  return {
    position: 'absolute',
    left: '-22%',
    top: '-22%',
    width: '144%',
    height: '144%',
    objectFit: 'cover',
    filter: `blur(${blurPx.toFixed(1)}px) saturate(${satPct}%)`,
    transform: 'translateZ(0)',
  };
}

export function getNoiseOverlayStyle(bg: BlurredBackgroundEffect, previewScale = 1): React.CSSProperties {
  const tilePx = Math.max(28, Math.round(140 * Math.max(0.3, bg.noiseScale) * previewScale));
  const opacity = Math.max(0, Math.min(0.85, (bg.noiseAmount / 100) * 0.72));
  return {
    backgroundImage: GRAIN_DATA_URI,
    backgroundRepeat: 'repeat',
    backgroundSize: `${tilePx}px ${tilePx}px`,
    opacity,
    mixBlendMode: 'overlay',
  };
}

export function fitCenteredItemRect(
  photo: LibraryPhoto,
  crop: CropState | undefined,
  boxXPct: number,
  boxYPct: number,
  boxWPct: number,
  boxHPct: number,
  spreadWMm: number,
  spreadHMm: number
): { xPct: number; yPct: number; wPct: number; hPct: number } {
  const cw = crop?.width ?? 1;
  const ch = crop?.height ?? 1;
  const photoRatio = (photo.width * cw) / Math.max(1, photo.height * ch);
  const boxPhysW = (boxWPct / 100) * spreadWMm;
  const boxPhysH = (boxHPct / 100) * spreadHMm;
  const boxRatio = boxPhysW / Math.max(1, boxPhysH);

  let wPct = boxWPct;
  let hPct = boxHPct;
  if (photoRatio > boxRatio) {
    const actualPhysH = boxPhysW / Math.max(0.1, photoRatio);
    hPct = (actualPhysH / spreadHMm) * 100;
  } else {
    const actualPhysW = boxPhysH * photoRatio;
    wPct = (actualPhysW / spreadWMm) * 100;
  }

  return {
    xPct: Number((boxXPct + (boxWPct - wPct) / 2).toFixed(2)),
    yPct: Number((boxYPct + (boxHPct - hPct) / 2).toFixed(2)),
    wPct: Number(wPct.toFixed(2)),
    hPct: Number(hPct.toFixed(2)),
  };
}

export function getDefaultItemCrop(project: BookProject, photoId: string): CropState {
  const saved = project.photoOverrides[photoId]?.crop;
  return saved
    ? { ...saved }
    : {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        aspectRatioPreset: 'free',
        rotation: 0,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
      };
}
