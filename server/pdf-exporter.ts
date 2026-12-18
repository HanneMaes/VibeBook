import fs from 'node:fs';
import sharp from 'sharp';
import { PDFDocument, PDFPage, PDFFont, rgb, StandardFonts } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type {
  BlurredBackgroundEffect,
  BookProject,
  BookSpread,
  LibraryPhoto,
  PdfExportOptions,
  PrintValidationIssue,
  PrintValidationReport,
  SpreadPhotoItem,
} from '../src/types/studio.ts';
import {
  findLibraryDuplicates,
  normalizeUserRotationDeg,
  readOrientedImageBuffer,
} from './scanner.ts';
import {
  resolvePageDateRenderSpec,
  resolvePageDateSettings,
} from '../src/lib/pageDates.ts';
import { resolveFontBufferForPdf } from './fonts.ts';

const MM_TO_PT = 72 / 25.4;

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16) / 255;
    const g = parseInt(cleaned[1] + cleaned[1], 16) / 255;
    const b = parseInt(cleaned[2] + cleaned[2], 16) / 255;
    return { r, g, b };
  }
  if (cleaned.length >= 6) {
    const r = parseInt(cleaned.slice(0, 2), 16) / 255;
    const g = parseInt(cleaned.slice(2, 4), 16) / 255;
    const b = parseInt(cleaned.slice(4, 6), 16) / 255;
    return {
      r: Number.isFinite(r) ? r : 1,
      g: Number.isFinite(g) ? g : 1,
      b: Number.isFinite(b) ? b : 1,
    };
  }
  return { r: 1, g: 1, b: 1 };
}

export function validateProjectForPrint(
  project: BookProject,
  photosMap: Record<string, LibraryPhoto>,
  targetDpi = 300
): PrintValidationReport {
  const issues: PrintValidationIssue[] = [];
  let minDpi = 9999;
  let totalPages = 0;

  const { widthMm, heightMm, bleedMm, safeMarginMm } = project.format;

  if (widthMm < 80 || heightMm < 80 || widthMm > 600 || heightMm > 600) {
    issues.push({
      id: 'dim-range',
      severity: 'error',
      code: 'PAGE_DIMENSIONS',
      message: 'Page dimensions outside printable range (80mm–600mm).',
      detail: `Current format is ${widthMm}mm × ${heightMm}mm.`,
    });
  }

  if (bleedMm < 2) {
    issues.push({
      id: 'bleed-low',
      severity: 'warning',
      code: 'LOW_BLEED',
      message: 'Bleed margin is under 2mm.',
      detail: 'Most commercial photobook printers require 3mm bleed on trim edges.',
    });
  }

  const photoUsageMap = new Map<string, Array<{ spreadIndex: number; pageNumber: number }>>();

  project.spreads.forEach((spread, sIdx) => {
    const isDouble = spread.kind === 'spread';
    const spreadWidthMm = isDouble ? widthMm * 2 : widthMm;
    const pagesInSpread = isDouble ? 2 : 1;
    const startPageNum = totalPages + 1;
    totalPages += pagesInSpread;

    spread.items.forEach((item) => {
      const itemPageNum =
        isDouble && item.xPct + item.wPct / 2 >= 50 ? startPageNum + 1 : startPageNum;
      const locs = photoUsageMap.get(item.photoId) || [];
      locs.push({ spreadIndex: sIdx, pageNumber: itemPageNum });
      photoUsageMap.set(item.photoId, locs);
      const photo = photosMap[item.photoId];
      if (!photo) {
        issues.push({
          id: `missing-rec-${item.id}`,
          severity: 'error',
          spreadIndex: sIdx,
          pageNumber: itemPageNum,
          itemId: item.id,
          photoId: item.photoId,
          code: 'MISSING_RECORD',
          message: 'Referenced photograph no longer exists in library.',
          detail: `Spread ${sIdx + 1} references missing ID ${item.photoId}.`,
        });
        return;
      }

      if (photo.status !== 'online' || !fs.existsSync(photo.absolutePath)) {
        issues.push({
          id: `offline-${item.id}`,
          severity: 'error',
          spreadIndex: sIdx,
          pageNumber: itemPageNum,
          itemId: item.id,
          photoId: photo.id,
          code: 'UNAVAILABLE_SOURCE',
          message: `Source file unavailable: ${photo.filename}`,
          detail: `Status is "${photo.status}". Reconnect or resolve file reference before exporting.`,
        });
      }

      // Compute physical printed size in mm
      const printedWMm = Math.max(1, (item.wPct / 100) * spreadWidthMm);
      const printedHMm = Math.max(1, (item.hPct / 100) * heightMm);
      const rotSwap = Math.abs(item.rotationDeg || 0) % 180 === 90;
      const rawCroppedW = photo.width * (item.crop?.width ?? 1);
      const rawCroppedH = photo.height * (item.crop?.height ?? 1);
      const croppedPixelsW = rotSwap ? rawCroppedH : rawCroppedW;
      const croppedPixelsH = rotSwap ? rawCroppedW : rawCroppedH;

      const dpiW = croppedPixelsW / (printedWMm / 25.4);
      const dpiH = croppedPixelsH / (printedHMm / 25.4);
      const effectiveDpi = Math.round(Math.min(dpiW, dpiH));
      minDpi = Math.min(minDpi, effectiveDpi);

      const lowDpiThreshold = Math.min(120, Math.round(targetDpi * 0.4));
      if (effectiveDpi < lowDpiThreshold) {
        issues.push({
          id: `dpi-low-${item.id}`,
          severity: 'info',
          spreadIndex: sIdx,
          pageNumber: itemPageNum,
          itemId: item.id,
          photoId: photo.id,
          code: 'LOW_RESOLUTION',
          message: `${photo.filename} is ${effectiveDpi} DPI at print size.`,
          detail: `Printed at ${printedWMm.toFixed(0)}×${printedHMm.toFixed(0)}mm with ${Math.round(croppedPixelsW)}×${Math.round(croppedPixelsH)}px. Scaling the frame slightly smaller improves sharpness.`,
        });
      }

      // Safe margin & boundary checks
      const leftMm = (item.xPct / 100) * spreadWidthMm;
      const rightMm = ((100 - (item.xPct + item.wPct)) / 100) * spreadWidthMm;
      const topMm = (item.yPct / 100) * heightMm;
      const bottomMm = ((100 - (item.yPct + item.hPct)) / 100) * heightMm;

      if (!item.fullBleed) {
        if (leftMm < safeMarginMm || rightMm < safeMarginMm || topMm < safeMarginMm || bottomMm < safeMarginMm) {
          if (leftMm <= 0.5 || rightMm <= 0.5 || topMm <= 0.5 || bottomMm <= 0.5) {
            issues.push({
              id: `bleed-flag-${item.id}`,
              severity: 'warning',
              spreadIndex: sIdx,
              pageNumber: itemPageNum,
              itemId: item.id,
              photoId: photo.id,
              code: 'EDGE_WITHOUT_BLEED',
              message: `${photo.filename} touches page trim without Full Bleed enabled.`,
              detail: 'Enable Full Bleed so the image extends into the trim bleed area and prevents white slivers.',
            });
          } else {
            issues.push({
              id: `safe-${item.id}`,
              severity: 'warning',
              spreadIndex: sIdx,
              pageNumber: itemPageNum,
              itemId: item.id,
              photoId: photo.id,
              code: 'SAFE_MARGIN',
              message: `${photo.filename} sits inside the ${safeMarginMm}mm safe margin.`,
              detail: 'Move inward slightly or convert to full-bleed to protect against guillotine trim variance.',
            });
          }
        }
      }

      // Gutter crossing warning for non-full-bleed or delicate aspect ratios
      if (isDouble && item.xPct < 49 && item.xPct + item.wPct > 51) {
        const gutterLeftPct = 50 - item.xPct;
        const gutterRightPct = item.xPct + item.wPct - 50;
        if (Math.min(gutterLeftPct, gutterRightPct) < 5) {
          issues.push({
            id: `gutter-${item.id}`,
            severity: 'warning',
            spreadIndex: sIdx,
            pageNumber: itemPageNum,
            itemId: item.id,
            photoId: photo.id,
            code: 'GUTTER_SLIVER',
            message: `${photo.filename} barely crosses the center binding gutter.`,
            detail: 'Photos crossing the spine should span significantly into both pages or stop cleanly before the gutter.',
          });
        }
      }

      // Out of bounds check
      if (item.xPct < -5 || item.yPct < -5 || item.xPct + item.wPct > 105 || item.yPct + item.hPct > 105) {
        issues.push({
          id: `oob-${item.id}`,
          severity: 'warning',
          spreadIndex: sIdx,
          pageNumber: itemPageNum,
          itemId: item.id,
          photoId: photo.id,
          code: 'OUT_OF_BOUNDS',
          message: `${photo.filename} extends beyond expected canvas boundaries.`,
          detail: 'Verify framing on spread preview before sending to press.',
        });
      }
    });
  });

  for (const [photoId, locs] of photoUsageMap.entries()) {
    if (locs.length > 1) {
      const photo = photosMap[photoId];
      const targetLoc = locs[1];
      issues.push({
        id: `dup-photo-${photoId}`,
        severity: 'warning',
        spreadIndex: targetLoc.spreadIndex,
        pageNumber: targetLoc.pageNumber,
        photoId,
        code: 'DUPLICATE_PHOTO_IN_BOOK',
        message: `${photo?.filename || photoId} appears ${locs.length} times in the book (${locs
          .map((l) => `Spread ${l.spreadIndex + 1}`)
          .join(', ')}).`,
        detail:
          'This photograph is shown on more than one page/spread. Remove any unintended duplicate placement in 3. Edit Pages.',
      });
    }
  }

  const { groups: dupGroups } = findLibraryDuplicates({
    version: 1,
    rootFolders: [],
    photos: photosMap,
  });
  for (const grp of dupGroups) {
    const usedCopies = grp.photoIds.filter((pid) => (photoUsageMap.get(pid)?.length || 0) > 0);
    if (usedCopies.length > 1) {
      const firstLoc = photoUsageMap.get(usedCopies[1])?.[0];
      issues.push({
        id: `dup-copy-${grp.id}`,
        severity: 'warning',
        spreadIndex: firstLoc?.spreadIndex,
        pageNumber: firstLoc?.pageNumber,
        photoId: usedCopies[1],
        code: 'DUPLICATE_COPY_IN_BOOK',
        message: `Duplicate copies of the same photo appear in the book (${usedCopies
          .map((pid) => photosMap[pid]?.filename || pid)
          .join(', ')}).`,
        detail:
          'Separate duplicate file copies are placed on different pages. Keep only one copy in 1. Photos or remove the extra copy in 3. Edit Pages.',
      });
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  return {
    validForPrint: !hasError,
    totalPages,
    totalSpreads: project.spreads.length,
    effectiveDpiMin: minDpi === 9999 ? targetDpi : minDpi,
    issues,
  };
}

async function renderCroppedPrintJpeg(
  photo: LibraryPhoto,
  item: SpreadPhotoItem,
  targetWidthPx: number,
  targetHeightPx: number,
  quality: number
): Promise<Buffer> {
  const crop = item.crop || { x: 0, y: 0, width: 1, height: 1, rotation: 0, scale: 1, offsetX: 0, offsetY: 0 };

  // Stage 1: Materialize EXIF auto-orientation + user manual 90° rotation so subsequent extract/rotate see true upright pixel bounds.
  // Chaining .rotate() and .rotate(angle) on a single sharp instance causes sharp to overwrite EXIF orientation
  // and execute rotation BEFORE extract(), triggering "extract_area: bad extract area".
  const oriented = await readOrientedImageBuffer(
    photo.absolutePath,
    normalizeUserRotationDeg(photo.userRotationDeg)
  );

  let stageBuf = oriented.buffer;
  let stageW = Math.max(2, oriented.width);
  let stageH = Math.max(2, oriented.height);

  // Stage 2: Normalized crop extraction with strict pixel bounds clamping
  const cx = Math.max(0, Math.min(0.99, Number.isFinite(crop.x) ? crop.x : 0));
  const cy = Math.max(0, Math.min(0.99, Number.isFinite(crop.y) ? crop.y : 0));
  const cw = Math.max(0.01, Math.min(1 - cx, Number.isFinite(crop.width) ? crop.width : 1));
  const ch = Math.max(0.01, Math.min(1 - cy, Number.isFinite(crop.height) ? crop.height : 1));

  if (cx > 0.002 || cy > 0.002 || cw < 0.996 || ch < 0.996) {
    const left = Math.max(0, Math.min(stageW - 1, Math.floor(cx * stageW)));
    const top = Math.max(0, Math.min(stageH - 1, Math.floor(cy * stageH)));
    const width = Math.max(1, Math.min(stageW - left, Math.round(cw * stageW)));
    const height = Math.max(1, Math.min(stageH - top, Math.round(ch * stageH)));
    if (left > 0 || top > 0 || width < stageW || height < stageH) {
      const extracted = await sharp(stageBuf)
        .extract({ left, top, width, height })
        .toBuffer({ resolveWithObject: true });
      stageBuf = extracted.data;
      stageW = Math.max(2, extracted.info.width);
      stageH = Math.max(2, extracted.info.height);
    }
  }

  // Stage 3: User crop/frame rotation (now safely applied AFTER crop extraction)
  const totalRotation = (crop.rotation || 0) + (item.rotationDeg || 0);
  if (Math.abs(totalRotation) > 0.1) {
    const rotated = await sharp(stageBuf)
      .rotate(totalRotation, { background: '#ffffff' })
      .toBuffer({ resolveWithObject: true });
    stageBuf = rotated.data;
    stageW = Math.max(2, rotated.info.width);
    stageH = Math.max(2, rotated.info.height);
  }

  // Stage 4: Resize to exact target aspect ratio without upscaling beyond available source pixels
  let outW = Math.max(16, Math.round(targetWidthPx));
  let outH = Math.max(16, Math.round(targetHeightPx));
  if (outW > stageW || outH > stageH) {
    const k = Math.min(stageW / outW, stageH / outH);
    outW = Math.max(16, Math.round(outW * k));
    outH = Math.max(16, Math.round(outH * k));
  }

  return sharp(stageBuf)
    .resize({
      width: outW,
      height: outH,
      fit: 'cover',
      position: 'centre',
    })
    .jpeg({ quality: Math.max(70, Math.min(98, quality)), mozjpeg: true })
    .toBuffer();
}

async function renderBlurredBackgroundJpeg(
  photo: LibraryPhoto,
  effect: BlurredBackgroundEffect,
  targetWidthPx: number,
  targetHeightPx: number,
  sliceSide: 'left' | 'right' | 'full',
  quality: number
): Promise<Buffer> {
  const blurOn = effect.blurEnabled !== false && effect.blurAmount > 0;
  const maxAllowedW = blurOn ? 1800 : 4200;
  const maxW = Math.min(maxAllowedW, Math.max(240, Math.round(targetWidthPx)));
  const ratio = targetHeightPx / Math.max(1, targetWidthPx);
  const outW = maxW;
  const outH = Math.max(120, Math.round(outW * ratio));

  const oriented = await readOrientedImageBuffer(
    photo.absolutePath,
    normalizeUserRotationDeg(photo.userRotationDeg)
  );

  let pipeline = sharp(oriented.buffer, { failOn: 'none' }).resize({
    width: outW,
    height: outH,
    fit: 'cover',
    position: 'centre',
  });

  if (Math.abs((effect.saturation ?? 100) - 100) > 1) {
    pipeline = pipeline.modulate({
      saturation: Math.max(0, Math.min(2.5, effect.saturation / 100)),
    });
  }

  // Scale CSS blur radius to match output resolution cleanly when blur is enabled
  const sigma = blurOn ? Math.max(0, effect.blurAmount * (outW / 900) * 0.65) : 0;
  if (sigma >= 0.35) {
    pipeline = pipeline.blur(Math.min(200, sigma));
  }

  let baseBuf = await pipeline.png().toBuffer();

  if (effect.noiseAmount > 0) {
    const scale = Math.max(0.5, Math.min(4, effect.noiseScale || 1));
    const grainW = Math.max(24, Math.round(outW / (scale * 1.4)));
    const grainH = Math.max(24, Math.round(outH / (scale * 1.4)));
    const raw = Buffer.allocUnsafe(grainW * grainH * 4);
    const alphaVal = Math.max(0, Math.min(190, Math.round((effect.noiseAmount / 100) * 165)));
    let seed = 0x9e3779b9;
    for (let i = 0; i < grainW * grainH; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const g = (seed >>> 24) & 0xff;
      const off = i * 4;
      raw[off] = g;
      raw[off + 1] = g;
      raw[off + 2] = g;
      raw[off + 3] = alphaVal;
    }
    const noiseLayer = await sharp(raw, {
      raw: { width: grainW, height: grainH, channels: 4 },
    })
      .resize({ width: outW, height: outH, kernel: sharp.kernel.cubic })
      .png()
      .toBuffer();

    baseBuf = await sharp(baseBuf)
      .composite([{ input: noiseLayer, blend: 'overlay' }])
      .png()
      .toBuffer();
  }

  if (sliceSide !== 'full') {
    const halfW = Math.floor(outW / 2);
    const extractLeft = sliceSide === 'left' ? 0 : halfW;
    const extractW = sliceSide === 'left' ? halfW : outW - halfW;
    baseBuf = await sharp(baseBuf)
      .extract({ left: extractLeft, top: 0, width: extractW, height: outH })
      .toBuffer();
  }

  return sharp(baseBuf)
    .jpeg({ quality: Math.max(70, Math.min(95, quality)), mozjpeg: true })
    .toBuffer();
}

function drawCropMarks(
  page: PDFPage,
  trimX: number,
  trimY: number,
  trimW: number,
  trimH: number
): void {
  const markLen = 4 * MM_TO_PT;
  const offset = 1.5 * MM_TO_PT;
  const c = rgb(0.15, 0.15, 0.15);
  const t = 0.4;

  // Bottom-left
  page.drawLine({ start: { x: trimX - offset - markLen, y: trimY }, end: { x: trimX - offset, y: trimY }, thickness: t, color: c });
  page.drawLine({ start: { x: trimX, y: trimY - offset - markLen }, end: { x: trimX, y: trimY - offset }, thickness: t, color: c });
  // Bottom-right
  page.drawLine({ start: { x: trimX + trimW + offset, y: trimY }, end: { x: trimX + trimW + offset + markLen, y: trimY }, thickness: t, color: c });
  page.drawLine({ start: { x: trimX + trimW, y: trimY - offset - markLen }, end: { x: trimX + trimW, y: trimY - offset }, thickness: t, color: c });
  // Top-left
  page.drawLine({ start: { x: trimX - offset - markLen, y: trimY + trimH }, end: { x: trimX - offset, y: trimY + trimH }, thickness: t, color: c });
  page.drawLine({ start: { x: trimX, y: trimY + trimH + offset }, end: { x: trimX, y: trimY + trimH + offset + markLen }, thickness: t, color: c });
  // Top-right
  page.drawLine({ start: { x: trimX + trimW + offset, y: trimY + trimH }, end: { x: trimX + trimW + offset + markLen, y: trimY + trimH }, thickness: t, color: c });
  page.drawLine({ start: { x: trimX + trimW, y: trimY + trimH + offset }, end: { x: trimX + trimW, y: trimH + trimY + offset + markLen }, thickness: t, color: c });
}

interface LogicalPageSpec {
  spread: BookSpread;
  side: 'left' | 'right' | 'full-spread';
  bgColor: string;
  pageNumberLabel: number;
}

function buildSequentialPages(project: BookProject): LogicalPageSpec[] {
  const pages: LogicalPageSpec[] = [];
  let pageNum = 1;
  for (const spread of project.spreads) {
    const baseBg = spread.spreadOverrides?.backgroundColor || project.globalDesign.backgroundColor;
    if (spread.kind === 'spread') {
      pages.push({
        spread,
        side: 'left',
        bgColor: spread.leftPageOverrides?.backgroundColor || baseBg,
        pageNumberLabel: pageNum++,
      });
      pages.push({
        spread,
        side: 'right',
        bgColor: spread.rightPageOverrides?.backgroundColor || baseBg,
        pageNumberLabel: pageNum++,
      });
    } else if (spread.kind === 'single-right') {
      pages.push({
        spread,
        side: 'right',
        bgColor: spread.rightPageOverrides?.backgroundColor || baseBg,
        pageNumberLabel: pageNum++,
      });
    } else {
      pages.push({
        spread,
        side: 'left',
        bgColor: spread.leftPageOverrides?.backgroundColor || baseBg,
        pageNumberLabel: pageNum++,
      });
    }
  }
  return pages;
}

export async function generateProjectPdf(
  project: BookProject,
  photosMap: Record<string, LibraryPhoto>,
  options: PdfExportOptions
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit as unknown as Parameters<typeof pdfDoc.registerFontkit>[0]);
  pdfDoc.setTitle(project.title);
  pdfDoc.setAuthor(project.author || 'VibeBook Studio');
  pdfDoc.setSubject(project.subtitle || 'Photographic Book');
  pdfDoc.setCreator('VibeBook Photobook Studio');

  const fontTimes = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const serifFont = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
  const fontHelvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontCourier = await pdfDoc.embedFont(StandardFonts.Courier);
  const dateSettings = resolvePageDateSettings(project.globalDesign);
  const customFontCache = new Map<string, PDFFont | null>();

  async function resolvePdfFont(style: {
    fontFamily: string;
    customFontFamily?: string;
    customFontFileId?: string;
  }): Promise<PDFFont> {
    const key = `${style.customFontFileId || ''}::${style.customFontFamily || ''}`;
    if (style.customFontFileId || style.customFontFamily) {
      if (customFontCache.has(key)) {
        const hit = customFontCache.get(key);
        if (hit) return hit;
      } else {
        const buf = resolveFontBufferForPdf(
          style.customFontFileId,
          style.customFontFamily
        );
        if (buf) {
          try {
            const embedded = await pdfDoc.embedFont(buf, { subset: true });
            customFontCache.set(key, embedded);
            return embedded;
          } catch {
            try {
              const embeddedNoSubset = await pdfDoc.embedFont(buf, { subset: false });
              customFontCache.set(key, embeddedNoSubset);
              return embeddedNoSubset;
            } catch {
              customFontCache.set(key, null);
            }
          }
        } else {
          customFontCache.set(key, null);
        }
      }
    }

    return style.fontFamily === 'serif'
      ? fontTimes
      : style.fontFamily === 'serif-italic'
      ? serifFont
      : style.fontFamily === 'mono'
      ? fontCourier
      : fontHelvetica;
  }

  async function drawPageCornerDateOnPdf(
    pdfPage: PDFPage,
    spread: BookSpread,
    side: 'left' | 'right',
    pageOriginXPt: number,
    pageOriginYPt: number,
    pageTrimWPt: number,
    pageTrimHPt: number
  ): Promise<void> {
    const dateSpec = resolvePageDateRenderSpec(
      spread,
      side,
      photosMap,
      dateSettings
    );
    if (!dateSpec) return;

    const { text, style } = dateSpec;
    const activeFont = await resolvePdfFont(style);

    const fontSize = Math.max(2, style.fontSizePt);
    const textWidth = activeFont.widthOfTextAtSize(text, fontSize);
    const textHeight = activeFont.heightAtSize(fontSize, { descender: false });
    const hasBackdrop = style.backdropMode !== 'none';
    const padX = hasBackdrop ? Math.max(3, fontSize * 0.55) : 0;
    const padY = hasBackdrop ? Math.max(2, fontSize * 0.3) : 0;
    const boxW = textWidth + padX * 2;
    const boxH = textHeight + padY * 2;

    const verticalInsetPt = style.offsetVerticalMm * MM_TO_PT;
    const sideInsetPt = style.offsetSideMm * MM_TO_PT;

    const boxY =
      style.verticalPosition === 'bottom'
        ? pageOriginYPt + verticalInsetPt
        : pageOriginYPt + pageTrimHPt - verticalInsetPt - boxH;
    const boxX =
      side === 'left'
        ? pageOriginXPt + sideInsetPt
        : pageOriginXPt + pageTrimWPt - sideInsetPt - boxW;

    if (style.shadowEnabled) {
      const shCol = hexToRgb(style.shadowColor);
      const baseAlpha = Math.max(0.05, Math.min(1, style.shadowOpacity));
      const blurSpread = Math.max(0.6, style.shadowBlurPx * 0.25);

      if (hasBackdrop) {
        // Soft layered rectangle shadow beneath tag/box
        pdfPage.drawRectangle({
          x: boxX - blurSpread * 0.6,
          y: boxY - blurSpread * 0.9 - 0.8,
          width: boxW + blurSpread * 1.2,
          height: boxH + blurSpread * 1.2,
          color: rgb(shCol.r, shCol.g, shCol.b),
          opacity: baseAlpha * 0.22,
        });
        pdfPage.drawRectangle({
          x: boxX - blurSpread * 0.2,
          y: boxY - blurSpread * 0.4 - 0.6,
          width: boxW + blurSpread * 0.4,
          height: boxH + blurSpread * 0.4,
          color: rgb(shCol.r, shCol.g, shCol.b),
          opacity: baseAlpha * 0.35,
        });
      } else {
        // Soft halo + drop shadow behind plain text
        const rPt = Math.max(0.35, blurSpread * 0.45);
        const offsets: Array<[number, number, number]> = [
          [0, -1.1, 0.48],
          [0.4, -0.9, 0.3],
          [-rPt, -rPt, 0.22],
          [rPt, -rPt, 0.22],
          [0, rPt * 0.5, 0.16],
        ];
        for (const [dx, dy, factor] of offsets) {
          pdfPage.drawText(text, {
            x: boxX + padX + dx,
            y: boxY + padY + dy,
            size: fontSize,
            font: activeFont,
            color: rgb(shCol.r, shCol.g, shCol.b),
            opacity: baseAlpha * factor,
          });
        }
      }
    }

    if (hasBackdrop) {
      const bgCol = hexToRgb(style.backgroundColor);
      pdfPage.drawRectangle({
        x: boxX,
        y: boxY,
        width: boxW,
        height: boxH,
        color: rgb(bgCol.r, bgCol.g, bgCol.b),
        opacity: Math.max(0, Math.min(1, style.backgroundOpacity)),
      });
    }

    const txtCol = hexToRgb(style.textColor);
    pdfPage.drawText(text, {
      x: boxX + padX,
      y: boxY + padY,
      size: fontSize,
      font: activeFont,
      color: rgb(txtCol.r, txtCol.g, txtCol.b),
    });
  }

  const { widthMm, heightMm, bleedMm } = project.format;
  const activeBleedMm = options.includeBleed ? bleedMm : 0;
  const markPadMm = options.includeCropMarks ? 7 : 0;

  async function renderLogicalPageOntoPdfPage(
    pdfPage: PDFPage,
    spec: LogicalPageSpec,
    offsetXPt: number,
    offsetYPt: number,
    trimWPt: number,
    trimHPt: number,
    bleedPt: number
  ): Promise<void> {
    const bg = hexToRgb(spec.bgColor);
    // Paint background covering trim + bleed
    pdfPage.drawRectangle({
      x: offsetXPt - bleedPt,
      y: offsetYPt - bleedPt,
      width: trimWPt + bleedPt * 2,
      height: trimHPt + bleedPt * 2,
      color: rgb(bg.r, bg.g, bg.b),
    });

    const isSpread = spec.spread.kind === 'spread';
    const spreadTotalWMm = isSpread ? widthMm * 2 : widthMm;

    if (spec.spread.blurredBackground?.enabled) {
      const bgEff = spec.spread.blurredBackground;
      const bgPhoto = photosMap[bgEff.photoId];
      if (bgPhoto && bgPhoto.status === 'online' && fs.existsSync(bgPhoto.absolutePath)) {
        const bgDpi =
          bgEff.blurEnabled === false
            ? options.targetDpi
            : Math.min(180, options.targetDpi);
        const bgTargetW = ((spreadTotalWMm + activeBleedMm * 2) / 25.4) * bgDpi;
        const bgTargetH = ((heightMm + activeBleedMm * 2) / 25.4) * bgDpi;
        const sliceSide: 'left' | 'right' | 'full' =
          isSpread && spec.side !== 'full-spread' ? spec.side : 'full';
        const bgJpg = await renderBlurredBackgroundJpeg(
          bgPhoto,
          bgEff,
          bgTargetW,
          bgTargetH,
          sliceSide,
          options.jpegQuality
        );
        const embeddedBg = await pdfDoc.embedJpg(bgJpg);
        pdfPage.drawImage(embeddedBg, {
          x: offsetXPt - bleedPt,
          y: offsetYPt - bleedPt,
          width: trimWPt + bleedPt * 2,
          height: trimHPt + bleedPt * 2,
        });
      }
    }

    const sortedItems = [...spec.spread.items].sort((a, b) => a.zIndex - b.zIndex);

    for (const item of sortedItems) {
      const photo = photosMap[item.photoId];
      if (!photo || photo.status !== 'online' || !fs.existsSync(photo.absolutePath)) continue;

      // Determine visible range in spread percentages
      let pageMinX = 0;
      let pageMaxX = 100;
      if (isSpread && spec.side === 'left') {
        pageMinX = 0;
        pageMaxX = 50;
      } else if (isSpread && spec.side === 'right') {
        pageMinX = 50;
        pageMaxX = 100;
      }

      const itemStartX = item.xPct;
      const itemEndX = item.xPct + item.wPct;

      // Skip if item doesn't intersect this page
      if (spec.side !== 'full-spread' && (itemEndX <= pageMinX || itemStartX >= pageMaxX)) {
        continue;
      }

      // Compute full item physical dimensions
      const fullItemWMm = (item.wPct / 100) * spreadTotalWMm;
      const fullItemHMm = (item.hPct / 100) * heightMm;
      const targetPxW = (fullItemWMm / 25.4) * options.targetDpi;
      const targetPxH = (fullItemHMm / 25.4) * options.targetDpi;

      // Coordinates relative to current page (0..1 of trim width)
      const relXStart =
        spec.side === 'full-spread'
          ? itemStartX / 100
          : (itemStartX - pageMinX) / (pageMaxX - pageMinX);
      const relW =
        spec.side === 'full-spread' ? item.wPct / 100 : item.wPct / (pageMaxX - pageMinX);
      const relYStart = item.yPct / 100;
      const relH = item.hPct / 100;

      let drawXPt = offsetXPt + relXStart * trimWPt;
      let drawWPt = relW * trimWPt;
      let drawHPt = relH * trimHPt;
      // PDF Y is bottom-up
      let drawYPt = offsetYPt + trimHPt - (relYStart + relH) * trimHPt;

      // Extend full-bleed edges into bleed margin
      if (item.fullBleed && activeBleedMm > 0) {
        if (relXStart <= 0.005) {
          drawXPt -= bleedPt;
          drawWPt += bleedPt;
        }
        if (relXStart + relW >= 0.995) {
          drawWPt += bleedPt;
        }
        if (relYStart <= 0.005) {
          drawHPt += bleedPt;
        }
        if (relYStart + relH >= 0.995) {
          drawYPt -= bleedPt;
          drawHPt += bleedPt;
        }
      }

      const pageOv = !isSpread
        ? spec.spread.rightPageOverrides ||
          spec.spread.leftPageOverrides ||
          spec.spread.spreadOverrides
        : item.xPct + item.wPct / 2 < 50
        ? spec.spread.leftPageOverrides || spec.spread.spreadOverrides
        : spec.spread.rightPageOverrides || spec.spread.spreadOverrides;

      const frameEnabled =
        !item.fullBleed &&
        (item.frameOverride?.enabled ??
          pageOv?.frameEnabled ??
          project.globalDesign.frameEnabled);
      const frameWidthPx =
        item.frameOverride?.widthPx ??
        pageOv?.frameWidthPx ??
        project.globalDesign.frameWidthPx;
      const frameColor = hexToRgb(
        item.frameOverride?.color ??
          pageOv?.frameColor ??
          project.globalDesign.frameColor
      );

      if (frameEnabled && frameWidthPx > 0) {
        const bwPt = frameWidthPx * 0.75;
        pdfPage.drawRectangle({
          x: drawXPt - bwPt,
          y: drawYPt - bwPt,
          width: drawWPt + bwPt * 2,
          height: drawHPt + bwPt * 2,
          color: rgb(frameColor.r, frameColor.g, frameColor.b),
        });
      }

      // If cross-gutter image on single-page split, extract only the portion belonging to this page
      const jpegBuffer = await renderCroppedPrintJpeg(
        photo,
        item,
        targetPxW,
        targetPxH,
        options.jpegQuality
      );

      let finalBuffer = jpegBuffer;
      if (spec.side !== 'full-spread' && isSpread && (itemStartX < 50 && itemEndX > 50)) {
        // Slice left or right half accurately using sharp with strict boundary clamping
        const meta = await sharp(jpegBuffer).metadata();
        const jW = Math.max(2, meta.width || 100);
        const jH = Math.max(2, meta.height || 100);
        const visStartFrac = Math.max(0, Math.min(0.99, (pageMinX - itemStartX) / Math.max(0.1, item.wPct)));
        const visEndFrac = Math.max(visStartFrac + 0.01, Math.min(1, (pageMaxX - itemStartX) / Math.max(0.1, item.wPct)));
        const sliceLeft = Math.max(0, Math.min(jW - 1, Math.floor(visStartFrac * jW)));
        const sliceWidth = Math.max(1, Math.min(jW - sliceLeft, Math.round((visEndFrac - visStartFrac) * jW)));
        if (sliceWidth < jW || sliceLeft > 0) {
          finalBuffer = await sharp(jpegBuffer)
            .extract({ left: sliceLeft, top: 0, width: sliceWidth, height: jH })
            .jpeg({ quality: options.jpegQuality })
            .toBuffer();
        }

        drawXPt = offsetXPt + Math.max(0, relXStart) * trimWPt;
        drawWPt = Math.min(1, relXStart + relW) * trimWPt - Math.max(0, relXStart) * trimWPt;
        if (item.fullBleed && activeBleedMm > 0) {
          if (relXStart <= 0.005) {
            drawXPt -= bleedPt;
            drawWPt += bleedPt;
          }
          if (relXStart + relW >= 0.995) {
            drawWPt += bleedPt;
          }
        }
      }

      if (drawWPt > 0.5 && drawHPt > 0.5) {
        const embedded = await pdfDoc.embedJpg(finalBuffer);
        pdfPage.drawImage(embedded, {
          x: drawXPt,
          y: drawYPt,
          width: drawWPt,
          height: drawHPt,
        });
      }

      if (item.caption) {
        const textCol = hexToRgb(project.globalDesign.textColor);
        pdfPage.drawText(item.caption, {
          x: drawXPt,
          y: Math.max(offsetYPt + 4, drawYPt - 12),
          size: 8.5,
          font: serifFont,
          color: rgb(textCol.r, textCol.g, textCol.b),
        });
      }
    }

    if (dateSettings.enabled) {
      if (spec.side === 'full-spread') {
        if (spec.spread.kind === 'spread') {
          await drawPageCornerDateOnPdf(
            pdfPage,
            spec.spread,
            'left',
            offsetXPt,
            offsetYPt,
            trimWPt / 2,
            trimHPt
          );
          await drawPageCornerDateOnPdf(
            pdfPage,
            spec.spread,
            'right',
            offsetXPt + trimWPt / 2,
            offsetYPt,
            trimWPt / 2,
            trimHPt
          );
        } else if (spec.spread.kind === 'single-left') {
          await drawPageCornerDateOnPdf(
            pdfPage,
            spec.spread,
            'left',
            offsetXPt,
            offsetYPt,
            trimWPt,
            trimHPt
          );
        } else {
          await drawPageCornerDateOnPdf(
            pdfPage,
            spec.spread,
            'right',
            offsetXPt,
            offsetYPt,
            trimWPt,
            trimHPt
          );
        }
      } else {
        await drawPageCornerDateOnPdf(
          pdfPage,
          spec.spread,
          spec.side,
          offsetXPt,
          offsetYPt,
          trimWPt,
          trimHPt
        );
      }
    }
  }

  const trimWPt = widthMm * MM_TO_PT;
  const trimHPt = heightMm * MM_TO_PT;
  const bleedPt = activeBleedMm * MM_TO_PT;
  const padPt = markPadMm * MM_TO_PT;

  if (options.mode === 'facing-spreads') {
    for (const spread of project.spreads) {
      const isDouble = spread.kind === 'spread';
      const activeTrimW = isDouble ? trimWPt * 2 : trimWPt;
      const mediaW = activeTrimW + (bleedPt + padPt) * 2;
      const mediaH = trimHPt + (bleedPt + padPt) * 2;
      const page = pdfDoc.addPage([mediaW, mediaH]);
      const originX = bleedPt + padPt;
      const originY = bleedPt + padPt;

      page.setTrimBox(originX, originY, activeTrimW, trimHPt);
      if (bleedPt > 0) {
        page.setBleedBox(originX - bleedPt, originY - bleedPt, activeTrimW + bleedPt * 2, trimHPt + bleedPt * 2);
      }

      const bg = spread.spreadOverrides?.backgroundColor || project.globalDesign.backgroundColor;
      await renderLogicalPageOntoPdfPage(
        page,
        { spread, side: 'full-spread', bgColor: bg, pageNumberLabel: spread.index + 1 },
        originX,
        originY,
        activeTrimW,
        trimHPt,
        bleedPt
      );

      if (options.includeCropMarks) {
        drawCropMarks(page, originX, originY, activeTrimW, trimHPt);
      }
    }
  } else if (options.mode === 'booklet-imposition') {
    const seq = buildSequentialPages(project);
    const padded = [...seq];
    while (padded.length % 4 !== 0) {
      padded.push({
        spread: { id: 'blank', index: -1, kind: 'single-left', items: [] },
        side: 'left',
        bgColor: project.globalDesign.backgroundColor,
        pageNumberLabel: padded.length + 1,
      });
    }
    const total = padded.length;
    for (let sheet = 0; sheet < total / 2; sheet++) {
      const leftIdx = sheet % 2 === 0 ? total - 1 - sheet : sheet;
      const rightIdx = sheet % 2 === 0 ? sheet : total - 1 - sheet;

      const sheetTrimW = trimWPt * 2;
      const mediaW = sheetTrimW + (bleedPt + padPt) * 2;
      const mediaH = trimHPt + (bleedPt + padPt) * 2;
      const page = pdfDoc.addPage([mediaW, mediaH]);
      const originX = bleedPt + padPt;
      const originY = bleedPt + padPt;

      await renderLogicalPageOntoPdfPage(page, padded[leftIdx], originX, originY, trimWPt, trimHPt, bleedPt);
      await renderLogicalPageOntoPdfPage(page, padded[rightIdx], originX + trimWPt, originY, trimWPt, trimHPt, bleedPt);

      if (options.includeCropMarks) {
        drawCropMarks(page, originX, originY, sheetTrimW, trimHPt);
      }
    }
  } else {
    // Single pages sequential (standard print-ready PDF)
    const seq = buildSequentialPages(project);
    for (const spec of seq) {
      const mediaW = trimWPt + (bleedPt + padPt) * 2;
      const mediaH = trimHPt + (bleedPt + padPt) * 2;
      const page = pdfDoc.addPage([mediaW, mediaH]);
      const originX = bleedPt + padPt;
      const originY = bleedPt + padPt;

      page.setTrimBox(originX, originY, trimWPt, trimHPt);
      if (bleedPt > 0) {
        page.setBleedBox(originX - bleedPt, originY - bleedPt, trimWPt + bleedPt * 2, trimHPt + bleedPt * 2);
      }

      await renderLogicalPageOntoPdfPage(page, spec, originX, originY, trimWPt, trimHPt, bleedPt);

      if (options.includeCropMarks) {
        drawCropMarks(page, originX, originY, trimWPt, trimHPt);
      }
    }
  }

  return pdfDoc.save();
}
