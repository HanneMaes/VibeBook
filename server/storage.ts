import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  BookProject,
  CropState,
  LibraryDatabase,
} from '../src/types/studio.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
export const THUMBS_DIR = path.join(DATA_DIR, 'cache', 'thumbs');
export const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');

export function getDownloadsAutosavePath(title: string): string {
  const downloadsDir = path.join(os.homedir(), 'Downloads');
  const slug =
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'vibebook';
  return path.join(downloadsDir, `${slug}-autosave.json`);
}

export const DEFAULT_CROP: CropState = {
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

export const DEFAULT_BOOK_CSS = `/* VibeBook Stylesheet
 * Scoped automatically to the active book canvas & print renderer.
 * Use these variables or define custom classes for pages and photographs.
 */

.book-spread {
  font-family: Georgia, "Times New Roman", serif;
  transition: background-color 180ms ease;
}

.book-page {
  background-color: var(--book-bg, #ffffff);
  color: var(--book-text, #111113);
}

.book-photo-frame {
  box-shadow: 0 1px 4px rgba(17, 17, 19, 0.06);
}

/* Reusable editorial classes you can assign to pages or photos */
.page-dark {
  background-color: #121214 !important;
  color: #f4f4f2 !important;
}

.page-linen {
  background-color: #f4f1ea !important;
  color: #1c1b18 !important;
}

.frame-gallery {
  border: 10px solid #ffffff !important;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.14) !important;
}

.frame-hairline {
  border: 1px solid rgba(17, 17, 19, 0.28) !important;
  padding: 6px;
  background-color: #ffffff;
}

.photo-monochrome img {
  filter: grayscale(100%) contrast(1.08);
}

.book-caption {
  font-family: Georgia, "Times New Roman", serif;
  font-style: italic;
  font-size: 11px;
  letter-spacing: 0.02em;
  opacity: 0.78;
}
`;

export function ensureDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(PROJECTS_DIR, { recursive: true });
  fs.mkdirSync(THUMBS_DIR, { recursive: true });
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpFile = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, filePath);
}

export function loadLibrary(): LibraryDatabase {
  ensureDirectories();
  if (!fs.existsSync(LIBRARY_FILE)) {
    const initial: LibraryDatabase = {
      version: 1,
      rootFolders: [],
      photos: {},
    };
    writeJsonAtomic(LIBRARY_FILE, initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(LIBRARY_FILE, 'utf8');
    const parsed = JSON.parse(raw) as LibraryDatabase;
    const rawRoots = Array.isArray(parsed.rootFolders) ? parsed.rootFolders : [];
    const removedRootIds = new Set(
      rawRoots
        .filter((r) => path.basename(r.path) === 'sample-photography')
        .map((r) => r.id)
    );
    const rootFolders = rawRoots.filter((r) => !removedRootIds.has(r.id));
    const photos: LibraryDatabase['photos'] = {};
    for (const [id, ph] of Object.entries(parsed.photos ?? {})) {
      if (!removedRootIds.has(ph.rootFolderId)) {
        photos[id] = ph;
      }
    }
    const db: LibraryDatabase = {
      version: parsed.version ?? 1,
      rootFolders,
      photos,
    };
    if (removedRootIds.size > 0) {
      writeJsonAtomic(LIBRARY_FILE, db);
    }
    return db;
  } catch {
    return { version: 1, rootFolders: [], photos: {} };
  }
}

export function saveLibrary(db: LibraryDatabase): void {
  ensureDirectories();
  writeJsonAtomic(LIBRARY_FILE, db);
}

function normalizeLoadedProject(project: BookProject): BookProject {
  if (
    project.designGuidance?.editorialStyle === 'editorial' &&
    project.designGuidance?.preferSinglePhotoPages === true
  ) {
    return {
      ...project,
      designGuidance: {
        ...project.designGuidance,
        editorialStyle: 'chronological',
        preferSinglePhotoPages: false,
      },
    };
  }
  return project;
}

export function listProjects(): BookProject[] {
  ensureDirectories();
  const entries = fs.readdirSync(PROJECTS_DIR).filter((f) => f.endsWith('.json'));
  const projects: BookProject[] = [];
  for (const file of entries) {
    try {
      const raw = fs.readFileSync(path.join(PROJECTS_DIR, file), 'utf8');
      projects.push(normalizeLoadedProject(JSON.parse(raw) as BookProject));
    } catch {
      // skip corrupt file
    }
  }
  projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return projects;
}

export function loadProject(projectId: string): BookProject | null {
  if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) return null;
  const target = path.join(PROJECTS_DIR, `${projectId}.json`);
  if (!fs.existsSync(target)) return null;
  try {
    return normalizeLoadedProject(JSON.parse(fs.readFileSync(target, 'utf8')) as BookProject);
  } catch {
    return null;
  }
}

export function saveProject(project: BookProject): BookProject {
  if (!/^[a-zA-Z0-9_-]+$/.test(project.id)) {
    throw new Error('Invalid project ID');
  }
  ensureDirectories();
  const previous = loadProject(project.id);
  const downloadsAutosavePath = getDownloadsAutosavePath(project.title);

  const updated: BookProject = {
    ...project,
    autosavePath: downloadsAutosavePath,
    updatedAt: new Date().toISOString(),
  };

  writeJsonAtomic(path.join(PROJECTS_DIR, `${updated.id}.json`), updated);

  try {
    const downloadsDir = path.dirname(downloadsAutosavePath);
    fs.mkdirSync(downloadsDir, { recursive: true });
    if (
      previous?.autosavePath &&
      previous.autosavePath !== downloadsAutosavePath &&
      fs.existsSync(previous.autosavePath)
    ) {
      try {
        fs.unlinkSync(previous.autosavePath);
      } catch {
        // ignore old autosave cleanup errors
      }
    }
    writeJsonAtomic(downloadsAutosavePath, updated);
  } catch {
    // Non-fatal if home Downloads directory is unavailable
  }

  return updated;
}

export function deleteProject(projectId: string): boolean {
  if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) return false;
  const existing = loadProject(projectId);
  const target = path.join(PROJECTS_DIR, `${projectId}.json`);
  if (!fs.existsSync(target)) return false;
  fs.unlinkSync(target);
  if (existing?.autosavePath && fs.existsSync(existing.autosavePath)) {
    try {
      fs.unlinkSync(existing.autosavePath);
    } catch {
      // ignore cleanup error
    }
  }
  return true;
}

export function createDefaultProject(title = 'Untitled VibeBook', selectedPhotoIds: string[] = []): BookProject {
  const now = new Date().toISOString();
  const id = `proj_${crypto.randomUUID().slice(0, 8)}`;
  return {
    id,
    title,
    subtitle: 'Personal Photographic Book',
    author: '',
    createdAt: now,
    updatedAt: now,
    selectedPhotoIds,
    photoOverrides: {},
    format: {
      presetName: 'Editorial Portrait (210 × 270 mm)',
      widthMm: 210,
      heightMm: 270,
      orientation: 'portrait',
      bleedMm: 3,
      safeMarginMm: 12,
      defaultMarginMm: 18,
    },
    designGuidance: {
      prompt:
        'Keep folders separate and ordered chronologically. Mix varied multi-photo spreads (2–4 photos) with solo Favourite pages and dramatic full-bleed 2-page spreads.',
      editorialStyle: 'chronological',
      maxPhotosPerPage: 4,
      preferSinglePhotoPages: false,
      allowDoublePageSpreads: true,
      allowFullBleed: true,
      allowAsymmetry: true,
      chronologyWeight: 85,
      folderGroupingWeight: 95,
    },
    globalDesign: {
      backgroundColor: '#FFFFFF',
      textColor: '#111113',
      frameEnabled: false,
      frameWidthPx: 8,
      frameColor: '#FFFFFF',
      gapMm: 8,
      marginMm: 18,
      cornerRadiusPx: 0,
      visualStylePreset: 'archival-white',
    },
    customCss: DEFAULT_BOOK_CSS,
    spreads: [
      {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 0,
        kind: 'single-right',
        title: 'Opening Plate',
        items: [],
      },
      {
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        index: 1,
        kind: 'spread',
        title: 'Opening Spread',
        items: [],
      },
    ],
    proposals: [],
  };
}
