import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  BookProject,
  LibraryDatabase,
  LibraryPhoto,
  PhotoPriority,
} from '../src/types/studio.ts';
import {
  THUMBS_DIR,
  createDefaultProject,
  ensureDirectories,
  loadProjectBundle,
  saveProject,
} from './storage.ts';
import { analyzeImagePixels } from './scanner.ts';
import { generateBookLayoutProposal } from './layout-engine.ts';

export const TEST_PROJECT_ID = 'proj_test_project';
export const TEST_ROOT_ID = 'root_test_project';
export const TEST_PROJECT_TITLE = 'TEST PROJECT';

export function getSamplePhotosDir(): string {
  return path.resolve(process.cwd(), 'sample-test-project');
}

const SAMPLE_PRIORITIES: Record<string, { priority: PhotoPriority; favourite: boolean }> = {
  '01_coast_sunrise_horizon.jpg': { priority: 'hero', favourite: true },
  '02_coast_cliff_waves.jpg': { priority: 'favourite', favourite: true },
  '05_alpine_ridge_sunset.jpg': { priority: 'favourite', favourite: true },
  '09_portrait_fisherman_pier.jpg': { priority: 'favourite', favourite: true },
  '13_candid_golden_dinner.jpg': { priority: 'favourite', favourite: true },
};

async function walkSampleJpegs(dir: string): Promise<string[]> {
  const results: string[] = [];
  async function recurse(curr: string): Promise<void> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(curr, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) {
        await recurse(full);
      } else if (entry.isFile() && /\.(jpe?g|png|webp)$/i.test(entry.name)) {
        results.push(full);
      }
    }
  }
  await recurse(dir);
  return results.sort();
}

function makeSamplePhotoId(relativePath: string): string {
  const stem = relativePath
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `ph_test_${stem.slice(0, 48)}`;
}

async function computeFileHashPrefix(filePath: string, fileSize: number): Promise<string> {
  const buf = await fs.promises.readFile(filePath);
  const hash = crypto.createHash('sha256');
  hash.update(String(fileSize));
  hash.update(buf.subarray(0, 65536));
  return hash.digest('hex').slice(0, 32);
}

export async function buildSampleLibrarySnapshot(): Promise<LibraryDatabase | null> {
  const sampleDir = getSamplePhotosDir();
  if (!fs.existsSync(sampleDir) || !fs.statSync(sampleDir).isDirectory()) {
    return null;
  }

  ensureDirectories();
  const files = await walkSampleJpegs(sampleDir);
  if (files.length === 0) return null;

  const photos: Record<string, LibraryPhoto> = {};
  for (const abs of files) {
    const stat = await fs.promises.stat(abs);
    const rel = path.relative(sampleDir, abs).split(path.sep).join('/');
    const folderRel = path.dirname(rel) === '.' ? '' : path.dirname(rel);
    const filename = path.basename(abs);
    const id = makeSamplePhotoId(rel);
    const thumbPath = path.join(THUMBS_DIR, `${id}.jpg`);
    const needThumb = !fs.existsSync(thumbPath);
    const pixels = await analyzeImagePixels(abs, thumbPath, needThumb);
    const sha256Prefix = await computeFileHashPrefix(abs, stat.size);
    const mark = SAMPLE_PRIORITIES[filename] ?? { priority: 'standard', favourite: false };
    const sortTs = new Date(stat.mtimeMs).toISOString();

    photos[id] = {
      id,
      rootFolderId: TEST_ROOT_ID,
      absolutePath: abs,
      relativePath: rel,
      folderPath: folderRel,
      filename,
      fileSize: stat.size,
      mtimeMs: stat.mtimeMs,
      sha256Prefix,
      dhash: pixels.dhash,
      width: pixels.width,
      height: pixels.height,
      aspectRatio: Number((pixels.width / Math.max(1, pixels.height)).toFixed(4)),
      orientation: pixels.orientation,
      dominantColors: pixels.dominantColors,
      colorTemperature: pixels.colorTemperature,
      avgLuminance: pixels.avgLuminance,
      visualBusyness: pixels.visualBusyness,
      exif: {},
      sortTimestamp: sortTs,
      favourite: mark.favourite,
      priority: mark.priority,
      userNotes: '',
      status: 'online',
    };
  }

  return {
    version: 1,
    rootFolders: [
      {
        id: TEST_ROOT_ID,
        path: sampleDir,
        label: 'TEST PROJECT Sample Photos',
        addedAt: '2026-01-01T00:00:00.000Z',
        lastScannedAt: new Date().toISOString(),
        photoCount: Object.keys(photos).length,
      },
    ],
    photos,
  };
}

export async function ensureSampleTestProjectSeeded(): Promise<BookProject | null> {
  const sampleDir = getSamplePhotosDir();
  if (!fs.existsSync(sampleDir)) return null;

  const snapshot = await buildSampleLibrarySnapshot();
  if (!snapshot) return null;

  const existing = loadProjectBundle(TEST_PROJECT_ID);
  if (existing) {
    const existingSnapPhotos = existing.librarySnapshot?.photos ?? {};
    const newPhotos = Object.values(snapshot.photos).filter((ph) => !existingSnapPhotos[ph.id]);

    // Ensure thumbnails exist cleanly on disk for all sample photos
    for (const ph of Object.values({ ...existingSnapPhotos, ...snapshot.photos })) {
      const localAbs = ph.relativePath ? path.join(sampleDir, ph.relativePath) : ph.absolutePath;
      const thumbPath = path.join(THUMBS_DIR, `${ph.id}.jpg`);
      if (fs.existsSync(localAbs) && !fs.existsSync(thumbPath)) {
        try {
          await analyzeImagePixels(localAbs, thumbPath, true);
        } catch {
          // ignore non-fatal thumb generation errors
        }
      }
    }

    let backfilledBusyness = false;
    const updatedSnapPhotos: LibraryDatabase['photos'] = { ...existingSnapPhotos };
    for (const [pid, snapPh] of Object.entries(snapshot.photos)) {
      if (updatedSnapPhotos[pid] && typeof updatedSnapPhotos[pid].visualBusyness !== 'number') {
        updatedSnapPhotos[pid] = {
          ...updatedSnapPhotos[pid],
          visualBusyness: snapPh.visualBusyness,
        };
        backfilledBusyness = true;
      }
    }

    let migratedBorderDefaults = false;
    let projectToReturn = existing.project;
    if (
      (existing.project.globalDesign.frameWidthPx === 8 &&
        existing.project.globalDesign.cornerRadiusPx === 0) ||
      (existing.project.globalDesign.frameWidthPx === 2 &&
        (existing.project.globalDesign.cornerRadiusPx === 5 ||
          existing.project.globalDesign.cornerRadiusPx === 6))
    ) {
      migratedBorderDefaults = true;
      projectToReturn = {
        ...projectToReturn,
        globalDesign: {
          ...projectToReturn.globalDesign,
          frameWidthPx: 4,
          cornerRadiusPx: 6,
          frameColor:
            projectToReturn.globalDesign.frameColor.toUpperCase() === '#FFFFFF' &&
            projectToReturn.globalDesign.backgroundColor.toUpperCase() === '#FFFFFF'
              ? '#18181B'
              : projectToReturn.globalDesign.frameColor,
        },
        suggestions: (projectToReturn.suggestions || []).map((sug) =>
          sug.category === 'colored-border'
            ? {
                ...sug,
                spread: {
                  ...sug.spread,
                  items: sug.spread.items.map((it) => {
                    if (!it.frameOverride) return it;
                    const { radiusPx: _removed, ...restOv } = it.frameOverride;
                    return {
                      ...it,
                      frameOverride: {
                        ...restOv,
                        widthPx: 4,
                      },
                    };
                  }),
                },
              }
            : sug
        ),
      };
    }

    if (newPhotos.length === 0) {
      if (backfilledBusyness || migratedBorderDefaults) {
        return saveProject(
          projectToReturn,
          {
            version: existing.librarySnapshot?.version ?? 1,
            rootFolders: existing.librarySnapshot?.rootFolders ?? snapshot.rootFolders,
            photos: updatedSnapPhotos,
          },
          { preserveUpdatedAt: existing.project.updatedAt }
        );
      }
      return projectToReturn;
    }

    const mergedPhotos: LibraryDatabase['photos'] = {
      ...updatedSnapPhotos,
    };
    for (const ph of newPhotos) {
      mergedPhotos[ph.id] = ph;
    }
    const rainKey = 'ph_test_04_street_photography_11_street_rain_cobblestone';
    if (mergedPhotos[rainKey] && snapshot.photos[rainKey] && !existing.project.spreads.some((sp) => sp.manuallyEdited)) {
      mergedPhotos[rainKey] = {
        ...mergedPhotos[rainKey],
        priority: snapshot.photos[rainKey].priority,
        favourite: snapshot.photos[rainKey].favourite,
      };
    }
    const mergedRootFolders = (existing.librarySnapshot?.rootFolders ?? snapshot.rootFolders).map((r) =>
      r.id === TEST_ROOT_ID
        ? {
            ...r,
            path: sampleDir,
            photoCount: Object.keys(mergedPhotos).length,
            lastScannedAt: new Date().toISOString(),
          }
        : r
    );
    const mergedSnapshot: LibraryDatabase = {
      version: existing.librarySnapshot?.version ?? 1,
      rootFolders: mergedRootFolders.length > 0 ? mergedRootFolders : snapshot.rootFolders,
      photos: mergedPhotos,
    };

    const mergedSelectedIds = Array.from(
      new Set([...existing.project.selectedPhotoIds, ...newPhotos.map((p) => p.id)])
    );
    const hasManualEdits = existing.project.spreads.some((sp) => sp.manuallyEdited);
    let updatedProject: BookProject = {
      ...existing.project,
      selectedPhotoIds: mergedSelectedIds,
    };

    if (!hasManualEdits) {
      const selectedPhotos = mergedSelectedIds
        .map((id) => mergedPhotos[id])
        .filter((p): p is LibraryPhoto => Boolean(p));
      const { proposal, suggestions } = generateBookLayoutProposal({
        project: updatedProject,
        photos: selectedPhotos,
        editorialStyle: updatedProject.designGuidance?.editorialStyle ?? 'chronological',
      });
      updatedProject = {
        ...updatedProject,
        proposals: [proposal],
        suggestions,
        spreads: proposal.spreads,
      };
    }

    return saveProject(updatedProject, mergedSnapshot, {
      preserveUpdatedAt: existing.project.updatedAt,
    });
  }

  const samplePhotos = Object.values(snapshot.photos);
  const sampleIds = samplePhotos.map((p) => p.id);

  const project = createDefaultProject(TEST_PROJECT_TITLE, sampleIds);
  project.id = TEST_PROJECT_ID;
  project.subtitle = 'Sample Photography Book';
  project.createdAt = '2026-01-01T00:00:00.000Z';
  project.updatedAt = '2026-01-01T00:00:00.000Z';

  const { proposal, suggestions } = generateBookLayoutProposal({
    project,
    photos: samplePhotos,
    editorialStyle: 'chronological',
  });

  // Showcase a blurred background spread cleanly out of the box so the user can test blur sliders right away
  const seededSpreads = proposal.spreads.map((sp) => ({ ...sp }));
  const soloFramedIdx = seededSpreads.findIndex(
    (sp) => sp.items.length === 1 && !(sp.items[0].fullBleed && sp.items[0].wPct >= 99 && sp.items[0].hPct >= 99)
  );
  if (soloFramedIdx >= 0) {
    const soloItem = seededSpreads[soloFramedIdx].items[0];
    seededSpreads[soloFramedIdx] = {
      ...seededSpreads[soloFramedIdx],
      blurredBackground: {
        enabled: true,
        photoId: soloItem.photoId,
        blurAmount: 70,
        noiseAmount: 22,
        noiseScale: 1.4,
        saturation: 110,
      },
      items: seededSpreads[soloFramedIdx].items.map((it) => ({
        ...it,
        zIndex: Math.max(2, it.zIndex),
      })),
    };
  }

  project.proposals = [
    {
      ...proposal,
      spreads: seededSpreads,
    },
  ];
  project.suggestions = suggestions;
  project.spreads = seededSpreads;

  // Save with fixed older timestamp so existing user projects keep default focus,
  // while TEST PROJECT opens automatically when no user projects exist yet.
  return saveProject(project, snapshot, { preserveUpdatedAt: '2026-01-01T00:00:00.000Z' });
}
