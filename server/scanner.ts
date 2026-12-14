import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import exifr from 'exifr';
import type {
  CandidateMatch,
  ColorTemperature,
  DuplicateGroup,
  ExifMetadata,
  LibraryDatabase,
  LibraryPhoto,
  PhotoOrientation,
} from '../src/types/studio.ts';
import { THUMBS_DIR, loadLibrary, saveLibrary } from './storage.ts';

const SUPPORTED_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.tif',
  '.tiff',
  '.avif',
]);

const SKIP_DIRS = new Set(['node_modules', '.git', '.cache', '__MACOSX', '@eaDir']);

async function walkImageFiles(dir: string): Promise<string[]> {
  const results: string[] = [];
  async function recurse(current: string): Promise<void> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await recurse(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SUPPORTED_EXTS.has(ext)) {
          results.push(fullPath);
        }
      }
    }
  }
  await recurse(dir);
  return results.sort();
}

async function computeSha256Prefix(filePath: string, fileSize: number): Promise<string> {
  const chunkSize = 65536;
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const hash = crypto.createHash('sha256');
    hash.update(String(fileSize));
    if (fileSize <= chunkSize * 2) {
      const buf = Buffer.alloc(fileSize);
      await fh.read(buf, 0, fileSize, 0);
      hash.update(buf);
    } else {
      const head = Buffer.alloc(chunkSize);
      const tail = Buffer.alloc(chunkSize);
      await fh.read(head, 0, chunkSize, 0);
      await fh.read(tail, 0, chunkSize, fileSize - chunkSize);
      hash.update(head);
      hash.update(tail);
    }
    return hash.digest('hex').slice(0, 32);
  } finally {
    await fh.close();
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

async function analyzeImagePixels(
  filePath: string,
  thumbPath: string,
  generateThumb: boolean
): Promise<{
  width: number;
  height: number;
  orientation: PhotoOrientation;
  dhash: string;
  dominantColors: string[];
  colorTemperature: ColorTemperature;
  avgLuminance: number;
}> {
  const img = sharp(filePath, { failOn: 'none' }).rotate();
  const meta = await img.metadata();
  const isRotated90 = Boolean(meta.orientation && meta.orientation >= 5 && meta.orientation <= 8);
  const rawW = meta.width || 1000;
  const rawH = meta.height || 1000;
  const width = isRotated90 ? rawH : rawW;
  const height = isRotated90 ? rawW : rawH;

  let orientation: PhotoOrientation = 'square';
  if (width > height * 1.06) orientation = 'landscape';
  else if (height > width * 1.06) orientation = 'portrait';

  if (generateThumb) {
    await img
      .clone()
      .resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toFile(thumbPath);
  }

  // Compute 9x8 grayscale dHash
  const dhashBuf = await img
    .clone()
    .resize(9, 8, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer();

  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = dhashBuf[y * 9 + x];
      const right = dhashBuf[y * 9 + x + 1];
      bits += left > right ? '1' : '0';
    }
  }
  let dhash = '';
  for (let i = 0; i < 64; i += 4) {
    dhash += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }

  // Extract dominant color buckets via 16x16 RGB downsample
  const smallBuf = await img
    .clone()
    .resize(16, 16, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer();

  const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();
  let totalR = 0;
  let totalG = 0;
  let totalB = 0;
  let totalLum = 0;
  const pixelCount = smallBuf.length / 3;

  for (let i = 0; i < smallBuf.length; i += 3) {
    const r = smallBuf[i];
    const g = smallBuf[i + 1];
    const b = smallBuf[i + 2];
    totalR += r;
    totalG += g;
    totalB += b;
    totalLum += 0.2126 * r + 0.7152 * g + 0.0722 * b;

    const qr = Math.floor(r / 42) * 42 + 21;
    const qg = Math.floor(g / 42) * 42 + 21;
    const qb = Math.floor(b / 42) * 42 + 21;
    const key = `${qr},${qg},${qb}`;
    const prev = buckets.get(key);
    if (prev) {
      prev.r += r;
      prev.g += g;
      prev.b += b;
      prev.count += 1;
    } else {
      buckets.set(key, { r, g, b, count: 1 });
    }
  }

  const dominantColors = Array.from(buckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((b) => rgbToHex(b.r / b.count, b.g / b.count, b.b / b.count));

  const avgR = totalR / Math.max(1, pixelCount);
  const avgB = totalB / Math.max(1, pixelCount);
  const warmthDelta = avgR - avgB;
  let colorTemperature: ColorTemperature = 'neutral';
  if (warmthDelta > 12) colorTemperature = 'warm';
  else if (warmthDelta < -12) colorTemperature = 'cool';

  const avgLuminance = Math.round(((totalLum / Math.max(1, pixelCount)) / 255) * 100);

  return {
    width,
    height,
    orientation,
    dhash,
    dominantColors,
    colorTemperature,
    avgLuminance,
  };
}

async function readExif(filePath: string): Promise<ExifMetadata> {
  try {
    const parsed = await exifr.parse(filePath, {
      pick: [
        'DateTimeOriginal',
        'CreateDate',
        'Make',
        'Model',
        'LensModel',
        'FocalLength',
        'FNumber',
        'ISO',
        'ExposureTime',
        'Orientation',
        'latitude',
        'longitude',
      ],
    });
    if (!parsed) return {};
    const dt = parsed.DateTimeOriginal || parsed.CreateDate;
    let shutterSpeed: string | undefined;
    if (typeof parsed.ExposureTime === 'number' && parsed.ExposureTime > 0) {
      shutterSpeed =
        parsed.ExposureTime >= 1
          ? `${parsed.ExposureTime.toFixed(1)}s`
          : `1/${Math.round(1 / parsed.ExposureTime)}s`;
    }
    return {
      dateTaken: dt instanceof Date ? dt.toISOString() : undefined,
      cameraMake: parsed.Make ? String(parsed.Make).trim() : undefined,
      cameraModel: parsed.Model ? String(parsed.Model).trim() : undefined,
      lensModel: parsed.LensModel ? String(parsed.LensModel).trim() : undefined,
      focalLength: typeof parsed.FocalLength === 'number' ? Math.round(parsed.FocalLength) : undefined,
      aperture: typeof parsed.FNumber === 'number' ? Number(parsed.FNumber.toFixed(1)) : undefined,
      iso: typeof parsed.ISO === 'number' ? parsed.ISO : undefined,
      shutterSpeed,
      orientationCode: typeof parsed.Orientation === 'number' ? parsed.Orientation : undefined,
      gps:
        typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number'
          ? { lat: parsed.latitude, lon: parsed.longitude }
          : undefined,
    };
  } catch {
    return {};
  }
}

export function hammingDistanceHex(hexA: string, hexB: string): number {
  if (!hexA || !hexB || hexA.length !== hexB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hexA.length; i++) {
    const xor = parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16);
    dist += ((xor >> 3) & 1) + ((xor >> 2) & 1) + ((xor >> 1) & 1) + (xor & 1);
  }
  return dist;
}

export interface ScanSummary {
  rootFolderId: string;
  scannedFiles: number;
  addedCount: number;
  reconnectedCount: number;
  missingCount: number;
  ambiguousCount: number;
  library: LibraryDatabase;
}

interface UnmatchedDiskFile {
  absolutePath: string;
  relativePath: string;
  folderPath: string;
  filename: string;
  fileSize: number;
  mtimeMs: number;
  sha256Prefix: string;
  dhash: string;
  width: number;
  height: number;
  orientation: PhotoOrientation;
  dominantColors: string[];
  colorTemperature: ColorTemperature;
  avgLuminance: number;
  exif: ExifMetadata;
  sortTimestamp: string;
}

export async function scanRootFolder(rootId: string): Promise<ScanSummary> {
  const db = loadLibrary();
  const root = db.rootFolders.find((r) => r.id === rootId);
  if (!root) {
    throw new Error('Root folder not found');
  }
  const resolvedRoot = path.resolve(root.path);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    throw new Error(`Folder does not exist on disk: ${resolvedRoot}`);
  }

  const diskPaths = await walkImageFiles(resolvedRoot);
  const diskSet = new Set(diskPaths.map((p) => path.resolve(p)));

  // Index existing photos belonging to this root by absolutePath
  const rootPhotos = Object.values(db.photos).filter((p) => p.rootFolderId === rootId);
  const byPath = new Map<string, LibraryPhoto>();
  for (const photo of rootPhotos) {
    byPath.set(path.resolve(photo.absolutePath), photo);
  }

  let addedCount = 0;
  let reconnectedCount = 0;
  let missingCount = 0;
  let ambiguousCount = 0;

  const unmatchedFiles: UnmatchedDiskFile[] = [];

  for (const filePath of diskPaths) {
    const abs = path.resolve(filePath);
    const stat = await fs.promises.stat(abs);
    const rel = path.relative(resolvedRoot, abs).split(path.sep).join('/');
    const folderRel = path.dirname(rel) === '.' ? '' : path.dirname(rel);
    const existing = byPath.get(abs);

    if (existing) {
      const thumbPath = path.join(THUMBS_DIR, `${existing.id}.jpg`);
      let orientationMismatch = false;
      if (existing.exif?.orientationCode && existing.exif.orientationCode >= 5 && existing.exif.orientationCode <= 8) {
        try {
          const rawMeta = await sharp(abs, { failOn: 'none' }).metadata();
          if (rawMeta.width && rawMeta.height && existing.width === rawMeta.width && rawMeta.width !== rawMeta.height) {
            orientationMismatch = true;
          }
        } catch {
          // ignore
        }
      }
      const needsReprocess =
        existing.fileSize !== stat.size ||
        Math.abs(existing.mtimeMs - stat.mtimeMs) > 2 ||
        !fs.existsSync(thumbPath) ||
        orientationMismatch;

      if (needsReprocess) {
        const sha256Prefix = await computeSha256Prefix(abs, stat.size);
        const exif = await readExif(abs);
        const pixels = await analyzeImagePixels(abs, thumbPath, true);
        existing.fileSize = stat.size;
        existing.mtimeMs = stat.mtimeMs;
        existing.sha256Prefix = sha256Prefix;
        existing.dhash = pixels.dhash;
        existing.width = pixels.width;
        existing.height = pixels.height;
        existing.aspectRatio = Number((pixels.width / Math.max(1, pixels.height)).toFixed(4));
        existing.orientation = pixels.orientation;
        existing.dominantColors = pixels.dominantColors;
        existing.colorTemperature = pixels.colorTemperature;
        existing.avgLuminance = pixels.avgLuminance;
        existing.exif = exif;
        existing.sortTimestamp = exif.dateTaken || new Date(stat.mtimeMs).toISOString();
      }
      existing.relativePath = rel;
      existing.folderPath = folderRel;
      existing.filename = path.basename(abs);
      existing.status = 'online';
      existing.candidateMatches = undefined;
    } else {
      // Inspect newly seen disk path (could be brand new OR a moved/renamed existing photo)
      const sha256Prefix = await computeSha256Prefix(abs, stat.size);
      const exif = await readExif(abs);
      const tempThumb = path.join(THUMBS_DIR, `tmp_${crypto.randomBytes(6).toString('hex')}.jpg`);
      const pixels = await analyzeImagePixels(abs, tempThumb, false);
      unmatchedFiles.push({
        absolutePath: abs,
        relativePath: rel,
        folderPath: folderRel,
        filename: path.basename(abs),
        fileSize: stat.size,
        mtimeMs: stat.mtimeMs,
        sha256Prefix,
        dhash: pixels.dhash,
        width: pixels.width,
        height: pixels.height,
        orientation: pixels.orientation,
        dominantColors: pixels.dominantColors,
        colorTemperature: pixels.colorTemperature,
        avgLuminance: pixels.avgLuminance,
        exif,
        sortTimestamp: exif.dateTaken || new Date(stat.mtimeMs).toISOString(),
      });
    }
  }

  // Check existing photos whose original path disappeared from disk
  const disappearedPhotos = rootPhotos.filter((p) => !diskSet.has(path.resolve(p.absolutePath)));
  const consumedUnmatchedPaths = new Set<string>();

  for (const missingPhoto of disappearedPhotos) {
    const available = unmatchedFiles.filter((u) => !consumedUnmatchedPaths.has(u.absolutePath));

    // 1) Exact byte fingerprint + size match
    const exactMatches = available.filter(
      (u) => u.sha256Prefix === missingPhoto.sha256Prefix && u.fileSize === missingPhoto.fileSize
    );

    if (exactMatches.length === 1) {
      const target = exactMatches[0];
      consumedUnmatchedPaths.add(target.absolutePath);
      missingPhoto.absolutePath = target.absolutePath;
      missingPhoto.relativePath = target.relativePath;
      missingPhoto.folderPath = target.folderPath;
      missingPhoto.filename = target.filename;
      missingPhoto.mtimeMs = target.mtimeMs;
      missingPhoto.status = 'online';
      missingPhoto.candidateMatches = undefined;
      const thumbPath = path.join(THUMBS_DIR, `${missingPhoto.id}.jpg`);
      if (!fs.existsSync(thumbPath)) {
        await analyzeImagePixels(target.absolutePath, thumbPath, true);
      }
      reconnectedCount++;
      continue;
    }

    // 2) Perceptual or ambiguous matches -> require user resolution rather than guessing silently
    const candidates: CandidateMatch[] = [];
    for (const u of available) {
      if (u.sha256Prefix === missingPhoto.sha256Prefix && u.fileSize === missingPhoto.fileSize) {
        candidates.push({
          absolutePath: u.absolutePath,
          relativePath: u.relativePath,
          folderPath: u.folderPath,
          filename: u.filename,
          fileSize: u.fileSize,
          confidence: 98,
          reason: 'Identical file fingerprint (multiple copies detected)',
        });
        continue;
      }
      const dist = hammingDistanceHex(missingPhoto.dhash, u.dhash);
      const sameName = u.filename.toLowerCase() === missingPhoto.filename.toLowerCase();
      if (dist <= 6 || (sameName && Math.abs(u.width / Math.max(1, u.height) - missingPhoto.aspectRatio) < 0.05)) {
        const conf = Math.max(40, Math.min(94, 92 - dist * 7 + (sameName ? 8 : 0)));
        candidates.push({
          absolutePath: u.absolutePath,
          relativePath: u.relativePath,
          folderPath: u.folderPath,
          filename: u.filename,
          fileSize: u.fileSize,
          confidence: conf,
          reason:
            dist <= 6 && sameName
              ? `Matching filename & visual similarity (${dist} bit delta)`
              : dist <= 6
              ? `Visual perceptual match (${dist} bit delta)`
              : 'Matching filename & aspect ratio',
        });
      }
    }

    candidates.sort((a, b) => b.confidence - a.confidence);
    if (candidates.length > 0) {
      missingPhoto.status = 'ambiguous';
      missingPhoto.candidateMatches = candidates.slice(0, 5);
      ambiguousCount++;
    } else {
      missingPhoto.status = 'missing';
      missingPhoto.candidateMatches = undefined;
      missingCount++;
    }
  }

  // Remaining unmatched disk files are genuinely new photographs
  for (const newFile of unmatchedFiles) {
    if (consumedUnmatchedPaths.has(newFile.absolutePath)) continue;
    const id = `ph_${crypto.randomUUID().slice(0, 12)}`;
    const thumbPath = path.join(THUMBS_DIR, `${id}.jpg`);
    await analyzeImagePixels(newFile.absolutePath, thumbPath, true);

    db.photos[id] = {
      id,
      rootFolderId: rootId,
      absolutePath: newFile.absolutePath,
      relativePath: newFile.relativePath,
      folderPath: newFile.folderPath,
      filename: newFile.filename,
      fileSize: newFile.fileSize,
      mtimeMs: newFile.mtimeMs,
      sha256Prefix: newFile.sha256Prefix,
      dhash: newFile.dhash,
      width: newFile.width,
      height: newFile.height,
      aspectRatio: Number((newFile.width / Math.max(1, newFile.height)).toFixed(4)),
      orientation: newFile.orientation,
      dominantColors: newFile.dominantColors,
      colorTemperature: newFile.colorTemperature,
      avgLuminance: newFile.avgLuminance,
      exif: newFile.exif,
      sortTimestamp: newFile.sortTimestamp,
      favourite: false,
      priority: 'standard',
      userNotes: '',
      status: 'online',
    };
    addedCount++;
  }

  root.lastScannedAt = new Date().toISOString();
  root.photoCount = Object.values(db.photos).filter(
    (p) => p.rootFolderId === rootId && p.status === 'online'
  ).length;

  saveLibrary(db);

  return {
    rootFolderId: rootId,
    scannedFiles: diskPaths.length,
    addedCount,
    reconnectedCount,
    missingCount,
    ambiguousCount,
    library: db,
  };
}

export function findLibraryDuplicates(db: LibraryDatabase): {
  groups: DuplicateGroup[];
  totalDuplicatePhotos: number;
} {
  const photos = Object.values(db.photos).filter((p) => p.status === 'online');
  const n = photos.length;
  if (n < 2) return { groups: [], totalDuplicatePhotos: 0 };

  const parent = Array.from({ length: n }, (_, i) => i);
  const edgeKind = new Map<string, 'exact' | 'visual'>();

  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number, kind: 'exact' | 'visual') => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent[rb] = ra;
    }
    const key = ra < rb ? `${ra}:${rb}` : `${rb}:${ra}`;
    if (kind === 'exact' || !edgeKind.has(key)) {
      edgeKind.set(key, kind);
    }
  };

  // 1. Exact duplicate grouping via sha256Prefix + fileSize
  const byExact = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const p = photos[i];
    if (!p.sha256Prefix) continue;
    const key = `${p.fileSize}:${p.sha256Prefix}`;
    const bucket = byExact.get(key) || [];
    bucket.push(i);
    byExact.set(key, bucket);
  }
  for (const bucket of byExact.values()) {
    if (bucket.length > 1) {
      for (let k = 1; k < bucket.length; k++) {
        union(bucket[0], bucket[k], 'exact');
      }
    }
  }

  // 2. Visual duplicate grouping via dHash + compatible aspect ratio
  for (let i = 0; i < n; i++) {
    const a = photos[i];
    if (!a.dhash || a.dhash.length < 8) continue;
    for (let j = i + 1; j < n; j++) {
      const b = photos[j];
      if (!b.dhash || b.dhash.length < 8) continue;
      if (Math.abs(a.aspectRatio - b.aspectRatio) > 0.08) continue;
      const dist = hammingDistanceHex(a.dhash, b.dhash);
      if (dist <= 5) {
        union(i, j, 'visual');
      }
    }
  }

  // Collect clusters with > 1 member
  const clusters = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const arr = clusters.get(r) || [];
    arr.push(i);
    clusters.set(r, arr);
  }

  const scorePhotoKeep = (p: LibraryPhoto): number => {
    let s = 0;
    if (p.priority === 'hero') s += 1e13;
    else if (p.favourite || p.priority === 'favourite') s += 5e12;
    s += p.width * p.height * 100;
    s += Math.min(1e9, p.fileSize / 1024);
    return s;
  };

  const groups: DuplicateGroup[] = [];
  let totalDuplicatePhotos = 0;

  for (const indices of clusters.values()) {
    if (indices.length < 2) continue;

    // Determine if all members share an exact file hash or are visually similar
    const first = photos[indices[0]];
    const allExact = indices.every(
      (idx) =>
        photos[idx].fileSize === first.fileSize &&
        photos[idx].sha256Prefix === first.sha256Prefix
    );
    const kind: 'exact' | 'visual' = allExact ? 'exact' : 'visual';

    const sortedPhotos = indices
      .map((idx) => photos[idx])
      .sort((a, b) => {
        const diff = scorePhotoKeep(b) - scorePhotoKeep(a);
        if (diff !== 0) return diff;
        return a.relativePath.localeCompare(b.relativePath);
      });

    totalDuplicatePhotos += sortedPhotos.length - 1;
    groups.push({
      id: `dup_${sortedPhotos[0].id}`,
      kind,
      reason:
        kind === 'exact'
          ? `${sortedPhotos.length} identical file copies (${(sortedPhotos[0].fileSize / (1024 * 1024)).toFixed(1)} MB each)`
          : `${sortedPhotos.length} visually identical / re-saved copies`,
      photoIds: sortedPhotos.map((p) => p.id),
      keepPhotoId: sortedPhotos[0].id,
    });
  }

  groups.sort((a, b) => (a.kind === b.kind ? b.photoIds.length - a.photoIds.length : a.kind === 'exact' ? -1 : 1));
  return { groups, totalDuplicatePhotos };
}

