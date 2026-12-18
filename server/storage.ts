import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  BookProject,
  CropState,
  LibraryDatabase,
} from '../src/types/studio.ts';
import { getDefaultPageDateSettings } from '../src/lib/pageDates.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
export const THUMBS_DIR = path.join(DATA_DIR, 'cache', 'thumbs');
export const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');

const IGNORED_ROOT_JSON_FILES = new Set([
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'metadata.json',
  'components.json',
  'firebase-blueprint.json',
  'firebase-applet-config.json',
]);

export function getProjectSaveDir(): string {
  if (process.env.VIBEBOOK_SAVE_DIR?.trim()) {
    return path.resolve(process.env.VIBEBOOK_SAVE_DIR.trim());
  }
  return path.resolve(process.cwd());
}

function slugifyTitle(title: string): string {
  return (
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'vibebook'
  );
}

export function getProjectAutosavePath(title: string): string {
  return path.join(getProjectSaveDir(), `${slugifyTitle(title)}-vibebook.json`);
}

export interface SavedBookBundle extends BookProject {
  vibebookFileVersion?: number;
  librarySnapshot?: LibraryDatabase;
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

function ensureProjectSaveDirectory(): string | null {
  try {
    const dir = getProjectSaveDir();
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  } catch {
    return null;
  }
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
    const rootById = new Map(rootFolders.map((r) => [r.id, r]));
    const photos: LibraryDatabase['photos'] = {};
    for (const [id, ph] of Object.entries(parsed.photos ?? {})) {
      if (!removedRootIds.has(ph.rootFolderId)) {
        const rootPath = rootById.get(ph.rootFolderId)?.path;
        const folderParts = (ph.relativePath || '')
          .split(/[\\/]/)
          .filter(Boolean)
          .slice(0, -1);
        const inBgDir =
          folderParts.some((seg) => seg.toUpperCase() === 'BG') ||
          Boolean(rootPath && path.basename(path.resolve(rootPath)).toUpperCase() === 'BG');
        photos[id] = inBgDir
          ? { ...ph, isBackgroundTexture: true }
          : ph.isBackgroundTexture
          ? { ...ph, isBackgroundTexture: undefined }
          : ph;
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

function stripBundleToProject(bundle: SavedBookBundle, sourcePath?: string): BookProject {
  const copy = { ...bundle } as Record<string, unknown>;
  delete copy.librarySnapshot;
  delete copy.vibebookFileVersion;
  const proj = normalizeLoadedProject(copy as unknown as BookProject);
  if (sourcePath) {
    proj.autosavePath = sourcePath;
  }
  return proj;
}

function tryReadVibeBookFile(filePath: string): { bundle: SavedBookBundle; filePath: string } | null {
  try {
    if (IGNORED_ROOT_JSON_FILES.has(path.basename(filePath))) return null;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > 80 * 1024 * 1024) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as SavedBookBundle;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.id !== 'string' ||
      !/^[a-zA-Z0-9_-]+$/.test(parsed.id) ||
      typeof parsed.title !== 'string' ||
      !Array.isArray(parsed.spreads) ||
      !parsed.format ||
      typeof parsed.format.widthMm !== 'number'
    ) {
      return null;
    }
    return { bundle: parsed, filePath };
  } catch {
    return null;
  }
}

function scanAllSavedBundles(): Array<{ bundle: SavedBookBundle; filePath: string }> {
  const byId = new Map<string, { bundle: SavedBookBundle; filePath: string }>();

  const consider = (entry: { bundle: SavedBookBundle; filePath: string }) => {
    const existing = byId.get(entry.bundle.id);
    if (!existing || (entry.bundle.updatedAt || '') > (existing.bundle.updatedAt || '')) {
      byId.set(entry.bundle.id, entry);
    }
  };

  // Primary source: ALL VibeBook save files in the project root folder
  const saveDir = ensureProjectSaveDirectory();
  if (saveDir && fs.existsSync(saveDir)) {
    try {
      const files = fs
        .readdirSync(saveDir)
        .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp') && !IGNORED_ROOT_JSON_FILES.has(f));
      for (const f of files) {
        const parsed = tryReadVibeBookFile(path.join(saveDir, f));
        if (parsed) consider(parsed);
      }
    } catch {
      // ignore project root read issues
    }
  }

  // 3. Migrate any legacy projects from data/projects/ into the project root folder cleanly
  ensureDirectories();
  try {
    const legacyFiles = fs.readdirSync(PROJECTS_DIR).filter((f) => f.endsWith('.json'));
    for (const f of legacyFiles) {
      const full = path.join(PROJECTS_DIR, f);
      const parsed = tryReadVibeBookFile(full);
      if (!parsed) continue;
      if (!byId.has(parsed.bundle.id)) {
        if (saveDir) {
          const targetPath = resolveProjectSaveTargetPath(parsed.bundle.title, parsed.bundle.id, saveDir);
          const db = loadLibrary();
          const hydrated: SavedBookBundle = {
            ...stripBundleToProject(parsed.bundle, targetPath),
            vibebookFileVersion: 2,
            librarySnapshot: parsed.bundle.librarySnapshot ?? db,
          };
          writeJsonAtomic(targetPath, hydrated);
          try {
            fs.unlinkSync(full);
          } catch {
            // ignore cleanup
          }
          consider({ bundle: hydrated, filePath: targetPath });
        } else {
          consider(parsed);
        }
      } else if (saveDir) {
        // Already loaded from primary/legacy save folder; remove duplicate copy in data/projects/
        try {
          fs.unlinkSync(full);
        } catch {
          // ignore cleanup
        }
      }
    }
  } catch {
    // ignore legacy dir errors
  }

  return Array.from(byId.values()).sort((a, b) =>
    (b.bundle.updatedAt || '').localeCompare(a.bundle.updatedAt || '')
  );
}

function resolveProjectSaveTargetPath(title: string, projectId: string, saveDir: string): string {
  const baseSlug = slugifyTitle(title);
  const candidate = path.join(saveDir, `${baseSlug}-vibebook.json`);
  if (fs.existsSync(candidate)) {
    const existing = tryReadVibeBookFile(candidate);
    if (existing && existing.bundle.id !== projectId) {
      return path.join(saveDir, `${baseSlug}-${projectId.slice(-4)}-vibebook.json`);
    }
  }
  return candidate;
}

function cleanupOtherFilesForProject(projectId: string, keepFilePath: string, saveDir: string): void {
  try {
    const files = fs
      .readdirSync(saveDir)
      .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp') && !IGNORED_ROOT_JSON_FILES.has(f));
    for (const f of files) {
      const full = path.join(saveDir, f);
      if (path.resolve(full) === path.resolve(keepFilePath)) continue;
      const parsed = tryReadVibeBookFile(full);
      if (parsed && parsed.bundle.id === projectId) {
        try {
          fs.unlinkSync(full);
        } catch {
          // ignore cleanup
        }
      }
    }
  } catch {
    // ignore cleanup
  }
  const legacyPath = path.join(PROJECTS_DIR, `${projectId}.json`);
  if (path.resolve(legacyPath) !== path.resolve(keepFilePath) && fs.existsSync(legacyPath)) {
    try {
      fs.unlinkSync(legacyPath);
    } catch {
      // ignore cleanup
    }
  }
}

export function listProjects(): BookProject[] {
  return scanAllSavedBundles().map(({ bundle, filePath }) => stripBundleToProject(bundle, filePath));
}

export function loadProjectBundle(projectId: string): { project: BookProject; librarySnapshot?: LibraryDatabase; filePath: string } | null {
  if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) return null;
  const hit = scanAllSavedBundles().find((x) => x.bundle.id === projectId);
  if (!hit) return null;
  return {
    project: stripBundleToProject(hit.bundle, hit.filePath),
    librarySnapshot: hit.bundle.librarySnapshot,
    filePath: hit.filePath,
  };
}

export function loadProject(projectId: string): BookProject | null {
  const loaded = loadProjectBundle(projectId);
  return loaded ? loaded.project : null;
}

export function saveProject(
  project: BookProject,
  overrideLibrary?: LibraryDatabase,
  options?: { preserveUpdatedAt?: string }
): BookProject {
  if (!/^[a-zA-Z0-9_-]+$/.test(project.id)) {
    throw new Error('Invalid project ID');
  }
  ensureDirectories();
  const saveDir = ensureProjectSaveDirectory();
  const targetPath = saveDir
    ? resolveProjectSaveTargetPath(project.title, project.id, saveDir)
    : path.join(PROJECTS_DIR, `${project.id}.json`);

  const currentDb = overrideLibrary ?? loadLibrary();
  const isCurrentDbEmpty =
    currentDb.rootFolders.length === 0 && Object.keys(currentDb.photos).length === 0;
  const hasTestRoot = currentDb.rootFolders.some((r) => r.id === 'root_test_project');
  const needExistingSnapshot =
    !overrideLibrary &&
    (isCurrentDbEmpty || (project.id === 'proj_test_project' && !hasTestRoot));
  const existingSnapshot = needExistingSnapshot
    ? loadProjectBundle(project.id)?.librarySnapshot
    : undefined;
  let librarySnapshot = existingSnapshot ?? currentDb;

  if (project.id === 'proj_test_project' && !overrideLibrary && hasTestRoot) {
    // Keep TEST PROJECT bundle self-contained with only its own sample photos unless user selected others
    const sampleRoot = currentDb.rootFolders.find((r) => r.id === 'root_test_project');
    const selectedSet = new Set(project.selectedPhotoIds);
    const scopedPhotos: LibraryDatabase['photos'] = {};
    for (const [id, ph] of Object.entries(currentDb.photos)) {
      if (ph.rootFolderId === 'root_test_project' || selectedSet.has(id)) {
        scopedPhotos[id] = ph;
      }
    }
    librarySnapshot = {
      version: currentDb.version,
      rootFolders: sampleRoot ? [sampleRoot] : currentDb.rootFolders,
      photos: scopedPhotos,
    };
  }

  const cleanProject = stripBundleToProject(project);
  const updated: BookProject = {
    ...cleanProject,
    autosavePath: targetPath,
    updatedAt: options?.preserveUpdatedAt || new Date().toISOString(),
  };

  const singleFileBundle: SavedBookBundle = {
    ...updated,
    vibebookFileVersion: 2,
    librarySnapshot,
  };

  writeJsonAtomic(targetPath, singleFileBundle);

  if (saveDir) {
    cleanupOtherFilesForProject(updated.id, targetPath, saveDir);
  }

  return updated;
}

export function syncLibrarySnapshotToSavedProjects(db: LibraryDatabase): void {
  const saveDir = ensureProjectSaveDirectory();
  if (!saveDir) return;
  const hasTestRoot = db.rootFolders.some((r) => r.id === 'root_test_project');
  for (const { bundle, filePath } of scanAllSavedBundles()) {
    if (path.resolve(path.dirname(filePath)) !== path.resolve(saveDir)) continue;
    try {
      if (bundle.id === 'proj_test_project') {
        if (!hasTestRoot) continue;
        const sampleRoot = db.rootFolders.find((r) => r.id === 'root_test_project');
        const scopedPhotos: LibraryDatabase['photos'] = {};
        for (const [id, ph] of Object.entries(db.photos)) {
          if (ph.rootFolderId === 'root_test_project') {
            scopedPhotos[id] = ph;
          }
        }
        const testBundle: SavedBookBundle = {
          ...bundle,
          vibebookFileVersion: 2,
          librarySnapshot: {
            version: db.version,
            rootFolders: sampleRoot ? [sampleRoot] : [],
            photos: scopedPhotos,
          },
        };
        writeJsonAtomic(filePath, testBundle);
        continue;
      }

      // Keep real user project snapshots free of temporary TEST PROJECT sample photos
      const realDb: LibraryDatabase = hasTestRoot
        ? {
            version: db.version,
            rootFolders: db.rootFolders.filter((r) => r.id !== 'root_test_project'),
            photos: Object.fromEntries(
              Object.entries(db.photos).filter(([, ph]) => ph.rootFolderId !== 'root_test_project')
            ),
          }
        : db;

      const updatedBundle: SavedBookBundle = {
        ...bundle,
        vibebookFileVersion: 2,
        librarySnapshot: realDb,
      };
      writeJsonAtomic(filePath, updatedBundle);
    } catch {
      // ignore non-fatal background sync failures
    }
  }
}

export function activateProjectFromSaveDir(projectId: string): {
  project: BookProject;
  library: LibraryDatabase;
} | null {
  const loaded = loadProjectBundle(projectId);
  if (!loaded) return null;

  const db = loadLibrary();
  const snap = loaded.librarySnapshot;
  let dbChanged = false;
  const sampleDir = path.resolve(process.cwd(), 'sample-test-project');

  if (snap) {
    const existingRootIds = new Set(db.rootFolders.map((r) => r.id));
    const existingRootPaths = new Set(db.rootFolders.map((r) => path.resolve(r.path)));
    for (const root of snap.rootFolders || []) {
      const resolvedRootPath =
        root.id === 'root_test_project' && fs.existsSync(sampleDir)
          ? sampleDir
          : path.resolve(root.path);
      if (root.id === 'root_test_project') {
        const existingTestRoot = db.rootFolders.find((r) => r.id === 'root_test_project');
        if (!existingTestRoot) {
          db.rootFolders.push({ ...root, path: resolvedRootPath });
          existingRootIds.add(root.id);
          existingRootPaths.add(resolvedRootPath);
          dbChanged = true;
        } else {
          if (path.resolve(existingTestRoot.path) !== resolvedRootPath) {
            existingTestRoot.path = resolvedRootPath;
            dbChanged = true;
          }
          if (existingTestRoot.photoCount !== root.photoCount) {
            existingTestRoot.photoCount = root.photoCount;
            existingTestRoot.lastScannedAt = root.lastScannedAt;
            dbChanged = true;
          }
        }
        continue;
      }
      if (!existingRootIds.has(root.id) && !existingRootPaths.has(resolvedRootPath)) {
        db.rootFolders.push(root);
        existingRootIds.add(root.id);
        existingRootPaths.add(resolvedRootPath);
        dbChanged = true;
      }
    }

    const dbWasEmpty = Object.keys(db.photos).length === 0;
    for (const [photoId, rawSnapPhoto] of Object.entries(snap.photos || {})) {
      let snapPhoto = rawSnapPhoto;
      if (snapPhoto.rootFolderId === 'root_test_project' && fs.existsSync(sampleDir)) {
        const rehydratedAbs = snapPhoto.relativePath
          ? path.join(sampleDir, snapPhoto.relativePath)
          : snapPhoto.absolutePath;
        if (fs.existsSync(rehydratedAbs)) {
          snapPhoto = {
            ...snapPhoto,
            absolutePath: rehydratedAbs,
            status: 'online',
          };
        }
      }
      if (!db.photos[photoId] || dbWasEmpty || snapPhoto.rootFolderId === 'root_test_project') {
        db.photos[photoId] = snapPhoto;
        dbChanged = true;
      }
    }
  }

  // If switching away from TEST PROJECT to a real project that doesn't use sample photos,
  // remove root_test_project from the active library so real books stay spotless.
  if (projectId !== 'proj_test_project') {
    const usesSample = loaded.project.selectedPhotoIds.some((id) => id.startsWith('ph_test_'));
    if (!usesSample) {
      const beforeRoots = db.rootFolders.length;
      db.rootFolders = db.rootFolders.filter((r) => r.id !== 'root_test_project');
      if (db.rootFolders.length !== beforeRoots) dbChanged = true;
      for (const [id, ph] of Object.entries(db.photos)) {
        if (ph.rootFolderId === 'root_test_project') {
          delete db.photos[id];
          dbChanged = true;
        }
      }
    }
  }

  if (dbChanged) {
    saveLibrary(db);
  }

  return { project: loaded.project, library: db };
}

export function deleteProject(projectId: string): boolean {
  if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) return false;
  let removed = false;
  const saveDir = ensureProjectSaveDirectory();
  if (saveDir && fs.existsSync(saveDir)) {
    try {
      const files = fs
        .readdirSync(saveDir)
        .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp') && !IGNORED_ROOT_JSON_FILES.has(f));
      for (const f of files) {
        const full = path.join(saveDir, f);
        const parsed = tryReadVibeBookFile(full);
        if (parsed && parsed.bundle.id === projectId) {
          fs.unlinkSync(full);
          removed = true;
        }
      }
    } catch {
      // ignore
    }
  }
  const legacyTarget = path.join(PROJECTS_DIR, `${projectId}.json`);
  if (fs.existsSync(legacyTarget)) {
    fs.unlinkSync(legacyTarget);
    removed = true;
  }
  return removed;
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
      frameWidthPx: 4,
      frameColor: '#18181B',
      gapMm: 8,
      marginMm: 18,
      cornerRadiusPx: 6,
      visualStylePreset: 'archival-white',
      pageDate: getDefaultPageDateSettings(),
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
