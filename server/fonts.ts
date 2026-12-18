import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './storage.ts';

export const FONTS_DIR = path.join(DATA_DIR, 'fonts');
const FONTS_INDEX_FILE = path.join(FONTS_DIR, 'index.json');

export interface SystemFontRecord {
  id: string;
  family: string;
  fullName: string;
  style: string;
  ext: 'ttf' | 'otf';
  source: 'uploaded' | 'system';
  filePath: string;
}

export interface SystemFontClientSummary {
  id: string;
  family: string;
  fullName: string;
  style: string;
  ext: 'ttf' | 'otf';
  source: 'uploaded' | 'system';
}

function ensureFontsDir(): void {
  if (!fs.existsSync(FONTS_DIR)) {
    fs.mkdirSync(FONTS_DIR, { recursive: true });
  }
}

function readUploadedIndex(): Record<string, SystemFontRecord> {
  ensureFontsDir();
  if (!fs.existsSync(FONTS_INDEX_FILE)) return {};
  try {
    const raw = fs.readFileSync(FONTS_INDEX_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, SystemFontRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeUploadedIndex(index: Record<string, SystemFontRecord>): void {
  ensureFontsDir();
  fs.writeFileSync(FONTS_INDEX_FILE, JSON.stringify(index, null, 2), 'utf-8');
}

function parseFontNameFromFilename(filePath: string): {
  family: string;
  fullName: string;
  style: string;
} {
  const base = path.basename(filePath, path.extname(filePath));
  const cleaned = base.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  const parts = cleaned.split(/\s+/);
  const last = parts[parts.length - 1] || '';
  const styleWords = new Set([
    'Regular',
    'Bold',
    'Italic',
    'BoldItalic',
    'Light',
    'Medium',
    'SemiBold',
    'ExtraBold',
    'ExtraLight',
    'Thin',
    'Black',
    'Oblique',
  ]);
  if (parts.length > 1 && styleWords.has(last)) {
    return {
      family: parts.slice(0, -1).join(' '),
      fullName: cleaned,
      style: last,
    };
  }
  return {
    family: cleaned,
    fullName: cleaned,
    style: 'Regular',
  };
}

let cachedSystemFonts: SystemFontRecord[] | null = null;

function walkFontDir(dir: string, out: SystemFontRecord[], limit = 2500): void {
  if (out.length >= limit || !fs.existsSync(dir)) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= limit) break;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFontDir(fullPath, out, limit);
    } else if (entry.isFile()) {
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith('.ttf') && !lower.endsWith('.otf')) continue;
      const ext = lower.endsWith('.otf') ? 'otf' : 'ttf';
      const parsed = parseFontNameFromFilename(fullPath);
      const id = `sys_${crypto.createHash('sha1').update(fullPath).digest('hex').slice(0, 14)}`;
      out.push({
        id,
        family: parsed.family,
        fullName: parsed.fullName,
        style: parsed.style,
        ext,
        source: 'system',
        filePath: fullPath,
      });
    }
  }
}

export function scanSystemFonts(forceRefresh = false): SystemFontRecord[] {
  if (cachedSystemFonts && !forceRefresh) {
    return cachedSystemFonts;
  }
  const home = os.homedir();
  const candidateDirs = [
    '/usr/share/fonts',
    '/usr/local/share/fonts',
    path.join(home, '.local/share/fonts'),
    path.join(home, '.fonts'),
    '/System/Library/Fonts',
    '/Library/Fonts',
    path.join(home, 'Library/Fonts'),
    'C:\\Windows\\Fonts',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')
      : '',
  ].filter(Boolean);

  const list: SystemFontRecord[] = [];
  for (const dir of candidateDirs) {
    walkFontDir(dir, list);
  }
  cachedSystemFonts = list;
  return list;
}

export function listAllKnownFonts(): SystemFontClientSummary[] {
  const uploaded = Object.values(readUploadedIndex()).filter((rec) =>
    fs.existsSync(rec.filePath)
  );
  const system = scanSystemFonts();
  const combined = [...uploaded, ...system];
  combined.sort((a, b) => a.fullName.localeCompare(b.fullName));
  return combined.map(({ id, family, fullName, style, ext, source }) => ({
    id,
    family,
    fullName,
    style,
    ext,
    source,
  }));
}

export function saveUploadedFont(params: {
  family: string;
  fullName?: string;
  style?: string;
  ext?: string;
  buffer: Buffer;
}): SystemFontClientSummary {
  ensureFontsDir();
  if (!params.buffer || params.buffer.length < 32) {
    throw new Error('Font file is empty or invalid.');
  }
  if (params.buffer.length > 22 * 1024 * 1024) {
    throw new Error('Font file exceeds 22MB limit.');
  }

  // Detect TrueType / OpenType signatures (00 01 00 00, 'OTTO', 'true')
  const tag = params.buffer.subarray(0, 4).toString('ascii');
  const isTtfSig =
    (params.buffer[0] === 0 && params.buffer[1] === 1 && params.buffer[2] === 0 && params.buffer[3] === 0) ||
    tag === 'true';
  const isOtfSig = tag === 'OTTO';

  let ext: 'ttf' | 'otf' = params.ext?.toLowerCase() === 'otf' || isOtfSig ? 'otf' : 'ttf';
  if (!isTtfSig && !isOtfSig && tag === 'ttcf') {
    throw new Error('TrueType Collection (.ttc) files must be converted to .ttf or .otf for PDF embedding.');
  }
  if (!isTtfSig && !isOtfSig && params.ext !== 'ttf' && params.ext !== 'otf') {
    throw new Error('Unsupported font binary format. Please provide a .ttf or .otf font.');
  }

  const family = (params.family || 'Custom Font').trim();
  const fullName = (params.fullName || family).trim();
  const style = (params.style || 'Regular').trim();

  const hash = crypto.createHash('sha1').update(params.buffer).digest('hex').slice(0, 10);
  const slug =
    fullName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'font';
  const id = `usr_${slug}_${hash}`;
  const filePath = path.join(FONTS_DIR, `${id}.${ext}`);

  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, params.buffer);
  }

  const index = readUploadedIndex();
  index[id] = {
    id,
    family,
    fullName,
    style,
    ext,
    source: 'uploaded',
    filePath,
  };
  writeUploadedIndex(index);

  return {
    id,
    family,
    fullName,
    style,
    ext,
    source: 'uploaded',
  };
}

export function getFontRecordById(fontId: string): SystemFontRecord | null {
  const index = readUploadedIndex();
  if (index[fontId] && fs.existsSync(index[fontId].filePath)) {
    return index[fontId];
  }
  const sys = scanSystemFonts().find((f) => f.id === fontId);
  return sys || null;
}

export function resolveFontBufferForPdf(
  customFontFileId?: string,
  customFontFamily?: string
): Buffer | null {
  if (customFontFileId) {
    const rec = getFontRecordById(customFontFileId);
    if (rec && fs.existsSync(rec.filePath)) {
      try {
        return fs.readFileSync(rec.filePath);
      } catch {
        // continue
      }
    }
  }

  if (customFontFamily && customFontFamily.trim()) {
    const target = customFontFamily.trim().toLowerCase();
    const uploaded = Object.values(readUploadedIndex());
    const all = [...uploaded, ...scanSystemFonts()];
    const exact =
      all.find((f) => f.fullName.toLowerCase() === target && fs.existsSync(f.filePath)) ||
      all.find((f) => f.family.toLowerCase() === target && fs.existsSync(f.filePath)) ||
      all.find((f) => f.family.toLowerCase().includes(target) && fs.existsSync(f.filePath));
    if (exact) {
      try {
        return fs.readFileSync(exact.filePath);
      } catch {
        return null;
      }
    }
  }

  return null;
}
