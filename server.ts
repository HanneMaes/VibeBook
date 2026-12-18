import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import type {
  BookProject,
  EditorialStyle,
  PdfExportOptions,
  PhotoPriority,
} from './src/types/studio.ts';
import {
  DEFAULT_BOOK_CSS,
  THUMBS_DIR,
  activateProjectFromSaveDir,
  createDefaultProject,
  deleteProject,
  ensureDirectories,
  getProjectSaveDir,
  listProjects,
  loadLibrary,
  loadProject,
  saveLibrary,
  saveProject,
  syncLibrarySnapshotToSavedProjects,
} from './server/storage.ts';
import sharp from 'sharp';
import {
  analyzeImagePixels,
  deduplicateSelectionWithGroups,
  ensurePhotosHaveBusyness,
  findLibraryDuplicates,
  normalizeUserRotationDeg,
  readOrientedImageBuffer,
  repairLibraryExifOrientations,
  rotateLibraryPhoto90,
  scanRootFolder,
} from './server/scanner.ts';
import { generateBookLayoutProposal } from './server/layout-engine.ts';
import { generateProjectPdf, validateProjectForPrint } from './server/pdf-exporter.ts';
import { ensureSampleTestProjectSeeded } from './server/sample-project.ts';
import {
  getFontRecordById,
  listAllKnownFonts,
  saveUploadedFont,
} from './server/fonts.ts';

dotenv.config({ quiet: true });

const PORT = Number(process.env.PORT || 3000);

function isInsideRoot(targetPath: string, rootPaths: string[]): boolean {
  const resolvedTarget = path.resolve(targetPath);
  return rootPaths.some((root) => {
    const resolvedRoot = path.resolve(root);
    return (
      resolvedTarget === resolvedRoot ||
      resolvedTarget.startsWith(resolvedRoot + path.sep)
    );
  });
}

async function startServer(): Promise<void> {
  ensureDirectories();
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '30mb' }));

  const seedReadyPromise = ensureSampleTestProjectSeeded().catch((err) => {
    console.error('Sample project seed warning:', err);
  });

  // Start background EXIF orientation repair without blocking port 3000 startup
  void seedReadyPromise.then(() => repairLibraryExifOrientations().catch(() => 0));

  // Ensure initial API calls see seeded sample project before responding
  app.use('/api', async (_req, _res, next) => {
    await seedReadyPromise;
    next();
  });

  // Filesystem directory browser for selecting local Linux photography folders
  app.get('/api/fs/browse', async (req, res) => {
    try {
      const homeDir = os.homedir();
      const requested = typeof req.query.dir === 'string' && req.query.dir.trim()
        ? req.query.dir.trim()
        : homeDir;
      const resolved = path.resolve(requested);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        res.status(400).json({ error: `Directory not found: ${resolved}` });
        return;
      }

      const entries = await fs.promises.readdir(resolved, { withFileTypes: true });
      const directories = entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => ({
          name: e.name,
          path: path.join(resolved, e.name),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const imageCount = entries.filter(
        (e) =>
          e.isFile() &&
          /\.(jpe?g|png|webp|tiff?|avif)$/i.test(e.name)
      ).length;

      const shortcuts = [
        { label: 'Home', path: homeDir },
        ...(fs.existsSync(path.join(homeDir, 'Pictures'))
          ? [{ label: 'Pictures', path: path.join(homeDir, 'Pictures') }]
          : []),
        { label: 'Workspace', path: process.cwd() },
      ];

      res.json({
        currentPath: resolved,
        parentPath: path.dirname(resolved) !== resolved ? path.dirname(resolved) : null,
        directories,
        imageCount,
        shortcuts,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Library endpoints
  app.get('/api/library', (_req, res) => {
    const db = loadLibrary();
    res.json(db);
  });

  app.get('/api/library/duplicates', (_req, res) => {
    const db = loadLibrary();
    res.json(findLibraryDuplicates(db));
  });

  app.post('/api/library/roots', async (req, res) => {
    try {
      const rawPath = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
      const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
      if (!rawPath) {
        res.status(400).json({ error: 'Folder path is required.' });
        return;
      }
      const resolved = path.resolve(rawPath);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        res.status(400).json({ error: `Directory does not exist: ${resolved}` });
        return;
      }

      const db = loadLibrary();
      const existing = db.rootFolders.find((r) => path.resolve(r.path) === resolved);
      if (existing) {
        const summary = await scanRootFolder(existing.id);
        res.json(summary);
        return;
      }

      const rootId = `root_${crypto.randomUUID().slice(0, 8)}`;
      db.rootFolders.push({
        id: rootId,
        path: resolved,
        label: label || path.basename(resolved) || resolved,
        addedAt: new Date().toISOString(),
        lastScannedAt: null,
      });
      saveLibrary(db);

      const summary = await scanRootFolder(rootId);
      syncLibrarySnapshotToSavedProjects(summary.library);
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/library/roots/:rootId/scan', async (req, res) => {
    try {
      const summary = await scanRootFolder(req.params.rootId);
      syncLibrarySnapshotToSavedProjects(summary.library);
      res.json(summary);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/library/roots/:rootId', (req, res) => {
    const db = loadLibrary();
    const { rootId } = req.params;
    db.rootFolders = db.rootFolders.filter((r) => r.id !== rootId);
    for (const [id, photo] of Object.entries(db.photos)) {
      if (photo.rootFolderId === rootId) {
        delete db.photos[id];
      }
    }
    saveLibrary(db);
    syncLibrarySnapshotToSavedProjects(db);
    res.json(db);
  });

  app.patch('/api/library/photos/:photoId', (req, res) => {
    const db = loadLibrary();
    const photo = db.photos[req.params.photoId];
    if (!photo) {
      res.status(404).json({ error: 'Photograph not found in library.' });
      return;
    }

    if (typeof req.body?.favourite === 'boolean') {
      photo.favourite = req.body.favourite;
      if (photo.favourite && photo.priority === 'standard') {
        photo.priority = 'favourite';
      } else if (!photo.favourite && photo.priority === 'favourite') {
        photo.priority = 'standard';
      }
    }
    if (
      req.body?.priority === 'standard' ||
      req.body?.priority === 'favourite' ||
      req.body?.priority === 'hero'
    ) {
      photo.priority = req.body.priority as PhotoPriority;
      photo.favourite = photo.priority !== 'standard';
    }
    if (typeof req.body?.userNotes === 'string') {
      photo.userNotes = req.body.userNotes;
    }

    saveLibrary(db);
    syncLibrarySnapshotToSavedProjects(db);
    res.json(photo);
  });

  app.post('/api/library/photos/:photoId/rotate', async (req, res) => {
    try {
      const dir = req.body?.direction;
      if (dir !== 'left' && dir !== 'right') {
        res.status(400).json({ error: "direction must be 'left' or 'right'." });
        return;
      }
      const delta = dir === 'left' ? -90 : 90;
      const updated = await rotateLibraryPhoto90(req.params.photoId, delta);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/library/photos/:photoId/resolve', async (req, res) => {
    try {
      const db = loadLibrary();
      const photo = db.photos[req.params.photoId];
      if (!photo) {
        res.status(404).json({ error: 'Photograph record not found.' });
        return;
      }

      const action = req.body?.action;
      if (action === 'remove') {
        delete db.photos[photo.id];
        saveLibrary(db);
        syncLibrarySnapshotToSavedProjects(db);
        res.json({ removed: true, library: db });
        return;
      }

      const targetPath = typeof req.body?.targetPath === 'string' ? req.body.targetPath.trim() : '';
      if (!targetPath) {
        res.status(400).json({ error: 'targetPath is required to reconnect photo.' });
        return;
      }
      const resolved = path.resolve(targetPath);
      const rootPaths = db.rootFolders.map((r) => r.path);
      if (!isInsideRoot(resolved, rootPaths)) {
        res.status(403).json({ error: 'Target path must reside inside a registered library root folder.' });
        return;
      }
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.status(400).json({ error: 'Target file does not exist.' });
        return;
      }

      const matchedRoot = db.rootFolders.find((r) => isInsideRoot(resolved, [r.path]));
      if (matchedRoot) {
        photo.rootFolderId = matchedRoot.id;
        const rel = path.relative(path.resolve(matchedRoot.path), resolved).split(path.sep).join('/');
        photo.relativePath = rel;
        photo.folderPath = path.dirname(rel) === '.' ? '' : path.dirname(rel);
      }
      photo.absolutePath = resolved;
      photo.filename = path.basename(resolved);
      photo.status = 'online';
      photo.candidateMatches = undefined;

      saveLibrary(db);
      if (matchedRoot) {
        await scanRootFolder(matchedRoot.id);
      }
      const refreshed = loadLibrary();
      syncLibrarySnapshotToSavedProjects(refreshed);
      res.json({ photo: refreshed.photos[photo.id], library: refreshed });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Media serving directly from disk (with non-destructive EXIF + user rotation applied when needed)
  app.get('/api/media/thumb/:photoId', async (req, res) => {
    const db = loadLibrary();
    const photo = db.photos[req.params.photoId];
    if (!photo) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    const thumbPath = path.join(THUMBS_DIR, `${photo.id}.jpg`);
    if (fs.existsSync(thumbPath)) {
      res.sendFile(thumbPath);
      return;
    }
    const roots = db.rootFolders.map((r) => r.path);
    if (photo.status === 'online' && isInsideRoot(photo.absolutePath, roots) && fs.existsSync(photo.absolutePath)) {
      try {
        await analyzeImagePixels(
          path.resolve(photo.absolutePath),
          thumbPath,
          true,
          normalizeUserRotationDeg(photo.userRotationDeg)
        );
        if (fs.existsSync(thumbPath)) {
          res.sendFile(thumbPath);
          return;
        }
      } catch {
        // fallback below
      }
      res.sendFile(path.resolve(photo.absolutePath));
      return;
    }
    res.status(404).end();
  });

  app.get('/api/media/original/:photoId', async (req, res) => {
    const db = loadLibrary();
    const photo = db.photos[req.params.photoId];
    if (!photo) {
      res.status(404).end();
      return;
    }
    const roots = db.rootFolders.map((r) => r.path);
    const resolved = path.resolve(photo.absolutePath);
    if (!isInsideRoot(resolved, roots) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    const userRot = normalizeUserRotationDeg(photo.userRotationDeg);
    try {
      const meta = await sharp(resolved, { failOn: 'none' }).metadata();
      const needsOrientMaterialize =
        userRot !== 0 || Boolean(meta.orientation && meta.orientation >= 2 && meta.orientation <= 8);
      if (needsOrientMaterialize) {
        const oriented = await readOrientedImageBuffer(resolved, userRot);
        if (oriented.format === 'png' && oriented.hasAlpha) {
          const outPng = await sharp(oriented.buffer).png().toBuffer();
          res.type('image/png').send(outPng);
          return;
        }
        const outJpg = await sharp(oriented.buffer).jpeg({ quality: 94, mozjpeg: true }).toBuffer();
        res.type('image/jpeg').send(outJpg);
        return;
      }
    } catch {
      // fall through to raw sendFile if Sharp fails
    }
    res.sendFile(resolved);
  });

  // Book Projects CRUD (backed directly by single save files in the project root folder)
  app.get('/api/projects', (_req, res) => {
    res.json({
      projects: listProjects(),
      defaultCss: DEFAULT_BOOK_CSS,
      saveDir: getProjectSaveDir(),
    });
  });

  app.post('/api/projects', (req, res) => {
    const title = typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim()
      : 'Untitled VibeBook';
    const selectedPhotoIds = Array.isArray(req.body?.selectedPhotoIds)
      ? req.body.selectedPhotoIds
      : [];
    const project = createDefaultProject(title, selectedPhotoIds);
    const saved = saveProject(project);
    res.json(saved);
  });

  app.post('/api/projects/:id/activate', async (req, res) => {
    const activated = activateProjectFromSaveDir(req.params.id);
    if (!activated) {
      res.status(404).json({ error: 'Save file not found in project root folder.' });
      return;
    }
    const repaired = await repairLibraryExifOrientations();
    res.json(repaired > 0 ? { project: activated.project, library: loadLibrary() } : activated);
  });

  app.get('/api/projects/:id/download', (req, res) => {
    const project = loadProject(req.params.id);
    if (!project || !project.autosavePath || !fs.existsSync(project.autosavePath)) {
      res.status(404).json({ error: 'Project save file not found.' });
      return;
    }
    const fileName = path.basename(project.autosavePath);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.sendFile(path.resolve(project.autosavePath));
  });

  app.get('/api/projects/:id', (req, res) => {
    const project = loadProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json(project);
  });

  app.put('/api/projects/:id', (req, res) => {
    const existing = loadProject(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const incoming = req.body as BookProject;
    const saved = saveProject({
      ...incoming,
      id: existing.id,
      createdAt: existing.createdAt,
    });
    res.json(saved);
  });

  app.delete('/api/projects/:id', (req, res) => {
    const ok = deleteProject(req.params.id);
    res.json({ deleted: ok });
  });

  // Deterministic Complete Book Layout & Section Generation
  app.post('/api/projects/:id/generate-layout', async (req, res) => {
    try {
      const project = loadProject(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const db = loadLibrary();
      const { extraIds, redirectToKeepMap } = deduplicateSelectionWithGroups(
        db,
        project.selectedPhotoIds
      );

      if (project.selectedPhotoIds.length > 0) {
        const seenSel = new Set<string>();
        const cleanedSelected: string[] = [];
        for (const id of project.selectedPhotoIds) {
          const targetId = extraIds.has(id) ? redirectToKeepMap.get(id) : id;
          if (!targetId || extraIds.has(targetId) || seenSel.has(targetId)) continue;
          seenSel.add(targetId);
          cleanedSelected.push(targetId);
        }
        project.selectedPhotoIds = cleanedSelected;
      }

      if (project.spreadGroups && project.spreadGroups.length > 0) {
        project.spreadGroups = project.spreadGroups
          .map((g) => {
            const seenG = new Set<string>();
            const nextIds: string[] = [];
            for (const pid of g.photoIds) {
              const mapped = extraIds.has(pid) ? redirectToKeepMap.get(pid) : pid;
              if (!mapped || extraIds.has(mapped) || seenG.has(mapped)) continue;
              seenG.add(mapped);
              nextIds.push(mapped);
            }
            return { ...g, photoIds: nextIds };
          })
          .filter((g) => g.photoIds.length > 0);
      }

      const targetIds =
        project.selectedPhotoIds.length > 0
          ? project.selectedPhotoIds
          : Object.keys(db.photos).filter((id) => !extraIds.has(id));
      const selectedPhotos = targetIds
        .filter((id) => !extraIds.has(id))
        .map((id) => db.photos[id])
        .filter(
          (p): p is NonNullable<typeof p> =>
            Boolean(p) && p.status === 'online' && !p.isBackgroundTexture
        );
      const bgTextures = Object.values(db.photos).filter(
        (p) => p.status === 'online' && Boolean(p.isBackgroundTexture)
      );

      await ensurePhotosHaveBusyness(selectedPhotos);

      const editorialStyle = (req.body?.editorialStyle ||
        project.designGuidance.editorialStyle ||
        'editorial') as EditorialStyle;
      const customDirectionNote =
        typeof req.body?.customDirectionNote === 'string'
          ? req.body.customDirectionNote
          : undefined;
      const targetSpreadIndices = Array.isArray(req.body?.targetSpreadIndices)
        ? (req.body.targetSpreadIndices as number[])
        : undefined;
      const excludePhotoIds = Array.isArray(req.body?.excludePhotoIds)
        ? req.body.excludePhotoIds.filter((id: unknown): id is string => typeof id === 'string')
        : undefined;

      const { proposal, suggestions } = generateBookLayoutProposal({
        project,
        photos: selectedPhotos,
        bgTextures,
        editorialStyle,
        customDirectionNote,
        targetSpreadIndices,
        excludePhotoIds,
      });

      project.proposals = [proposal];
      project.suggestions = suggestions;
      if (req.body?.applySpreads === true) {
        project.spreads = proposal.spreads;
      }
      const saved = saveProject(project);
      res.json({ proposal, suggestions, project: saved });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Print validation & PDF export
  app.post('/api/projects/:id/validate-print', (req, res) => {
    const project = loadProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const db = loadLibrary();
    const targetDpi = Number(req.body?.targetDpi || 300);
    const report = validateProjectForPrint(project, db.photos, targetDpi);
    res.json(report);
  });

  app.post('/api/projects/:id/export-pdf', async (req, res) => {
    req.setTimeout(0);
    res.setTimeout(0);
    try {
      const project = loadProject(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const db = loadLibrary();
      const options: PdfExportOptions = {
        mode: req.body?.mode || 'single-pages',
        includeCropMarks: req.body?.includeCropMarks === true,
        includeBleed: req.body?.includeBleed === true,
        targetDpi: Number(req.body?.targetDpi || 300),
        jpegQuality: Number(req.body?.jpegQuality || 92),
      };

      const pdfBytes = await generateProjectPdf(project, db.photos, options);
      const safeTitle = project.title.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'vibebook';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeTitle}_${options.mode}.pdf"`
      );
      res.send(Buffer.from(pdfBytes));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // System & Computer Fonts API
  app.get('/api/fonts', (_req, res) => {
    try {
      res.json({ fonts: listAllKnownFonts() });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/fonts/upload', (req, res) => {
    try {
      const { family, fullName, style, ext, base64 } = req.body || {};
      if (!base64 || typeof base64 !== 'string') {
        res.status(400).json({ error: 'Font data (base64) is required.' });
        return;
      }
      const buffer = Buffer.from(base64, 'base64');
      const saved = saveUploadedFont({
        family: typeof family === 'string' ? family : 'Custom Font',
        fullName: typeof fullName === 'string' ? fullName : undefined,
        style: typeof style === 'string' ? style : undefined,
        ext: typeof ext === 'string' ? ext : undefined,
        buffer,
      });
      res.json({ font: saved });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/fonts/file/:id', (req, res) => {
    try {
      const rec = getFontRecordById(req.params.id);
      if (!rec || !fs.existsSync(rec.filePath)) {
        res.status(404).json({ error: 'Font not found.' });
        return;
      }
      res.setHeader(
        'Content-Type',
        rec.ext === 'otf' ? 'font/otf' : 'font/ttf'
      );
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(rec.filePath);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Vite dev middleware OR static production serving
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    let viteMiddlewares: ((req: express.Request, res: express.Response, next: express.NextFunction) => void) | null = null;
    const viteReadyPromise = createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    }).then((vite) => {
      viteMiddlewares = vite.middlewares;
      return vite;
    });

    app.use(async (req, res, next) => {
      try {
        if (!viteMiddlewares) {
          await viteReadyPromise;
        }
        viteMiddlewares!(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  }

  const host = process.env.HOST || '0.0.0.0';
  httpServer.listen(PORT, host, () => {
    console.log(`VibeBook studio listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VibeBook server:', err);
  process.exit(1);
});
