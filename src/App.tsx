import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookPlus, Download, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type {
  BookProject,
  CropState,
  EditorialStyle,
  LibraryDatabase,
  LibraryPhoto,
  PhotoPriority,
  SavedCropAlternative,
  SpreadPhotoItem,
} from './types/studio';
import { api } from './lib/api';
import { ArchiveView } from './components/ArchiveView';
import { SequenceAiView } from './components/SequenceAiView';
import { BookStudioView } from './components/BookStudioView';
import { PrintExportView } from './components/PrintExportView';
import { FeaturesView } from './components/FeaturesView';
import { FolderBrowserModal } from './components/FolderBrowserModal';
import { RelocationModal } from './components/RelocationModal';
import { CropModal } from './components/CropModal';

type WorkspaceTab = 'archive' | 'sequence' | 'studio' | 'print' | 'features';

const APP_VERSION = 'v0.30';

const HEADER_PALETTE = [
  'bg-[#DBEAFE] border-[#93C5FD]', // Crisp Sky Blue
  'bg-[#FEF3C7] border-[#FCD34D]', // Warm Amber
  'bg-[#D1FAE5] border-[#6EE7B7]', // Mint Emerald
  'bg-[#FCE7F3] border-[#F9A8D4]', // Rose Tint
  'bg-[#EDE9FE] border-[#C4B5FD]', // Soft Violet
  'bg-[#FFEDD5] border-[#FDBA74]', // Warm Peach
  'bg-[#CFFAFE] border-[#67E8F9]', // Cyan Tint
  'bg-[#ECFCCB] border-[#BEF264]', // Fresh Lime
  'bg-[#FFE4E6] border-[#FDA4AF]', // Coral Blush
];

function pickRandomHeaderColor(): string {
  try {
    const prev = window.sessionStorage.getItem('vibebook_header_idx');
    const prevIdx = prev !== null ? Number(prev) : -1;
    let idx = Math.floor(Math.random() * HEADER_PALETTE.length);
    if (HEADER_PALETTE.length > 1 && idx === prevIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * (HEADER_PALETTE.length - 1))) % HEADER_PALETTE.length;
    }
    window.sessionStorage.setItem('vibebook_header_idx', String(idx));
    return HEADER_PALETTE[idx];
  } catch {
    return HEADER_PALETTE[Math.floor(Math.random() * HEADER_PALETTE.length)];
  }
}

const FALLBACK_CROP: CropState = {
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

export default function App() {
  const [headerColorClass] = useState<string>(() => pickRandomHeaderColor());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('archive');
  const [library, setLibrary] = useState<LibraryDatabase>({
    version: 1,
    rootFolders: [],
    photos: {},
  });
  const [projects, setProjects] = useState<BookProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [defaultCss, setDefaultCss] = useState<string>('');
  const [downloadsDir, setDownloadsDir] = useState<string>('');
  const [activeSpreadIndex, setActiveSpreadIndex] = useState<number>(0);

  const [booting, setBooting] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshingProjects, setRefreshingProjects] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const [relocationOpen, setRelocationOpen] = useState(false);
  const [cropContext, setCropContext] = useState<{
    photo: LibraryPhoto;
    spreadId?: string;
    itemId?: string;
    initialCrop: CropState;
  } | null>(null);

  const saveTimerRef = useRef<number | null>(null);
  const pendingProjectRef = useRef<BookProject | null>(null);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingProjectRef.current;
    if (!pending) return;
    pendingProjectRef.current = null;
    try {
      setSaving(true);
      const saved = await api.saveProject(pending);
      setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }, []);

  useEffect(() => {
    const onBeforeUnload = () => {
      const pending = pendingProjectRef.current;
      if (pending) {
        // Flush pending changes via keepalive fetch on page unload
        fetch(`/api/projects/${encodeURIComponent(pending.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pending),
          keepalive: true,
        }).catch(() => {});
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [initialLib, projData] = await Promise.all([
          api.getLibrary(),
          api.listProjects(),
        ]);
        if (!mounted) return;

        let activeLib = initialLib;
        let loadedProjects = projData.projects;

        // Always synchronize library state with the selected initial project file
        if (loadedProjects.length > 0) {
          try {
            const activated = await api.activateProject(loadedProjects[0].id);
            if (!mounted) return;
            activeLib = activated.library;
            loadedProjects = loadedProjects.map((p) =>
              p.id === activated.project.id ? activated.project : p
            );
          } catch {
            // fallback to initial state if restore fails
          }
        }

        setLibrary(activeLib);
        setDefaultCss(projData.defaultCss);
        if (projData.downloadsDir) setDownloadsDir(projData.downloadsDir);

        const onlineIds = Object.values(activeLib.photos)
          .filter((p) => p.status === 'online')
          .map((p) => p.id);

        if (loadedProjects.length > 0) {
          const validIdSet = new Set(Object.keys(activeLib.photos));
          const cleanedProjects = loadedProjects.map((p, idx) => {
            const cleanedSelected = p.selectedPhotoIds.filter((id) => validIdSet.has(id));
            if (idx === 0 && cleanedSelected.length === 0 && onlineIds.length > 0) {
              return { ...p, selectedPhotoIds: onlineIds };
            }
            return cleanedSelected.length !== p.selectedPhotoIds.length
              ? { ...p, selectedPhotoIds: cleanedSelected }
              : p;
          });
          setProjects(cleanedProjects);
          setActiveProjectId(cleanedProjects[0].id);
        } else {
          const created = await api.createProject('First VibeBook', onlineIds);
          if (!mounted) return;
          setProjects([created]);
          setActiveProjectId(created.id);
        }
      } catch (err) {
        if (mounted) setBannerError((err as Error).message);
      } finally {
        if (mounted) setBooting(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const persistProjectUpdate = useCallback((updated: BookProject) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    pendingProjectRef.current = updated;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    setSaving(true);
    saveTimerRef.current = window.setTimeout(async () => {
      saveTimerRef.current = null;
      const toSave = pendingProjectRef.current;
      if (!toSave) {
        setSaving(false);
        return;
      }
      pendingProjectRef.current = null;
      try {
        const saved = await api.saveProject(toSave);
        setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      } catch (err) {
        setBannerError((err as Error).message);
      } finally {
        setSaving(false);
      }
    }, 350);
  }, []);

  const includeNewlyScannedPhotos = useCallback(
    (prevPhotoIds: Set<string>, nextLib: LibraryDatabase) => {
      if (!activeProject) return;
      const onlinePhotos = Object.values(nextLib.photos).filter((p) => p.status === 'online');
      const newlyDiscoveredIds = onlinePhotos
        .filter((p) => !prevPhotoIds.has(p.id))
        .map((p) => p.id);

      if (activeProject.selectedPhotoIds.length === 0) {
        const allOnline = onlinePhotos.map((p) => p.id);
        if (allOnline.length > 0) {
          persistProjectUpdate({ ...activeProject, selectedPhotoIds: allOnline });
        }
      } else if (newlyDiscoveredIds.length > 0) {
        const merged = Array.from(
          new Set([...activeProject.selectedPhotoIds, ...newlyDiscoveredIds])
        );
        persistProjectUpdate({ ...activeProject, selectedPhotoIds: merged });
      }
    },
    [activeProject, persistProjectUpdate]
  );

  const handleSelectFolder = async (folderPath: string, label?: string) => {
    const prevIds = new Set(Object.keys(library.photos));
    const res = await api.addRootFolder(folderPath, label);
    setLibrary(res.library);
    if (res.ambiguousCount > 0 || res.missingCount > 0) {
      setRelocationOpen(true);
    }
    includeNewlyScannedPhotos(prevIds, res.library);
  };

  const handleRescanRoot = async (rootId: string) => {
    setBannerError(null);
    const prevIds = new Set(Object.keys(library.photos));
    const res = await api.rescanRootFolder(rootId);
    setLibrary(res.library);
    if (res.ambiguousCount > 0 || res.missingCount > 0) {
      setRelocationOpen(true);
    }
    includeNewlyScannedPhotos(prevIds, res.library);
  };

  const handleRemoveRoot = async (rootId: string) => {
    const db = await api.removeRootFolder(rootId);
    setLibrary(db);
    if (activeProject) {
      const validIds = new Set(Object.keys(db.photos));
      const nextSelected = activeProject.selectedPhotoIds.filter((id) => validIds.has(id));
      if (nextSelected.length !== activeProject.selectedPhotoIds.length) {
        persistProjectUpdate({ ...activeProject, selectedPhotoIds: nextSelected });
      }
    }
  };

  const handleUpdatePhotoMeta = async (
    photoId: string,
    patch: { favourite?: boolean; priority?: PhotoPriority; userNotes?: string }
  ) => {
    setLibrary((prev) => {
      const existing = prev.photos[photoId];
      if (!existing) return prev;
      const nextPriority = patch.priority ?? existing.priority;
      const nextFav =
        patch.favourite !== undefined
          ? patch.favourite
          : patch.priority !== undefined
          ? patch.priority !== 'standard'
          : existing.favourite;
      return {
        ...prev,
        photos: {
          ...prev.photos,
          [photoId]: {
            ...existing,
            ...patch,
            priority: nextPriority,
            favourite: nextFav,
          },
        },
      };
    });

    try {
      const updated = await api.updateLibraryPhoto(photoId, patch);
      setLibrary((prev) => ({
        ...prev,
        photos: { ...prev.photos, [photoId]: updated },
      }));
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const handleRotatePhoto = async (photoId: string, direction: 'left' | 'right') => {
    setBannerError(null);
    try {
      const updated = await api.rotateLibraryPhoto(photoId, direction);
      setLibrary((prev) => ({
        ...prev,
        photos: { ...prev.photos, [photoId]: updated },
      }));
      setCropContext((prev) =>
        prev && prev.photo.id === photoId ? { ...prev, photo: updated } : prev
      );

      if (activeProject) {
        const refMatched = activeProject.spreads.some((sp) =>
          sp.items.some((it) => it.photoId === photoId)
        );
        if (refMatched) {
          const nextSpreads = activeProject.spreads.map((sp) => {
            if (!sp.items.some((it) => it.photoId === photoId)) return sp;
            const spreadWMm =
              sp.kind === 'spread'
                ? activeProject.format.widthMm * 2
                : activeProject.format.widthMm;
            const spreadHMm = activeProject.format.heightMm;
            return {
              ...sp,
              items: sp.items.map((it) => {
                if (it.photoId !== photoId || it.fullBleed) return it;
                const crop = it.crop || FALLBACK_CROP;
                const croppedRatio =
                  (updated.width * crop.width) / Math.max(1, updated.height * crop.height);
                const rotSwap = Math.abs(it.rotationDeg || 0) % 180 === 90;
                const targetRatio = rotSwap ? 1 / Math.max(0.05, croppedRatio) : croppedRatio;
                const physW = (it.wPct / 100) * spreadWMm;
                let nextH = ((physW / Math.max(0.05, targetRatio)) / spreadHMm) * 100;
                let nextW = it.wPct;
                if (nextH > 88) {
                  nextH = 88;
                  const physH = (nextH / 100) * spreadHMm;
                  nextW = ((physH * targetRatio) / spreadWMm) * 100;
                }
                const cx = it.xPct + it.wPct / 2;
                const cy = it.yPct + it.hPct / 2;
                return {
                  ...it,
                  wPct: Number(nextW.toFixed(2)),
                  hPct: Number(nextH.toFixed(2)),
                  xPct: Number(Math.max(0, Math.min(100 - nextW, cx - nextW / 2)).toFixed(2)),
                  yPct: Number(Math.max(0, Math.min(100 - nextH, cy - nextH / 2)).toFixed(2)),
                };
              }),
            };
          });
          persistProjectUpdate({ ...activeProject, spreads: nextSpreads });
        }
      }
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const handleTogglePhotoInBook = (photoId: string) => {
    if (!activeProject) return;
    const exists = activeProject.selectedPhotoIds.includes(photoId);
    const nextIds = exists
      ? activeProject.selectedPhotoIds.filter((id) => id !== photoId)
      : [...activeProject.selectedPhotoIds, photoId];
    persistProjectUpdate({ ...activeProject, selectedPhotoIds: nextIds });
  };

  const handleSelectAllInViewForBook = (photoIds: string[], include: boolean) => {
    if (!activeProject) return;
    const current = new Set(activeProject.selectedPhotoIds);
    photoIds.forEach((id) => {
      if (include) current.add(id);
      else current.delete(id);
    });
    persistProjectUpdate({
      ...activeProject,
      selectedPhotoIds: Array.from(current),
    });
  };

  const handleSelectProject = async (nextId: string) => {
    await flushPendingSave();
    try {
      const activated = await api.activateProject(nextId);
      setLibrary(activated.library);
      setProjects((prev) => {
        const exists = prev.some((p) => p.id === activated.project.id);
        return exists
          ? prev.map((p) => (p.id === activated.project.id ? activated.project : p))
          : [activated.project, ...prev];
      });
      setActiveProjectId(activated.project.id);
      setActiveSpreadIndex(0);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const handleRefreshDownloadsProjects = async () => {
    setRefreshingProjects(true);
    try {
      await flushPendingSave();
      const projData = await api.listProjects();
      setProjects(projData.projects);
      const stillExists = projData.projects.some((p) => p.id === activeProjectId);
      if (!stillExists && projData.projects[0]) {
        const activated = await api.activateProject(projData.projects[0].id);
        setLibrary(activated.library);
        setActiveProjectId(activated.project.id);
        setActiveSpreadIndex(0);
      }
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setRefreshingProjects(false);
    }
  };

  const handleCreateProject = async () => {
    await flushPendingSave();
    const title = `VibeBook ${projects.length + 1}`;
    const onlineIds = Object.values(library.photos)
      .filter((p) => p.status === 'online' && p.rootFolderId !== 'root_test_project')
      .map((p) => p.id);
    const created = await api.createProject(title, onlineIds);
    setProjects((prev) => [created, ...prev]);
    setActiveProjectId(created.id);
    setActiveSpreadIndex(0);
  };

  const handleDeleteCurrentProject = async () => {
    if (!activeProject || projects.length <= 1) return;
    await api.deleteProject(activeProject.id);
    const remaining = projects.filter((p) => p.id !== activeProject.id);
    setProjects(remaining);
    if (remaining[0]) {
      await handleSelectProject(remaining[0].id);
    } else {
      setActiveProjectId(null);
      setActiveSpreadIndex(0);
    }
  };

  const handleGenerateProposal = async (
    editorialStyle: EditorialStyle = 'chronological',
    customDirectionNote?: string
  ) => {
    if (!activeProject) throw new Error('No active project');
    await flushPendingSave();
    await api.saveProject(activeProject);
    const res = await api.generateLayout(activeProject.id, {
      editorialStyle,
      customDirectionNote,
    });
    setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
    return { proposal: res.proposal, suggestions: res.suggestions, project: res.project };
  };

  const handleRegenerateSpread = async (spreadIndex: number) => {
    if (!activeProject) return;
    setBannerError(null);
    try {
      await flushPendingSave();
      await api.saveProject(activeProject);
      const res = await api.generateLayout(activeProject.id, {
        editorialStyle: activeProject.designGuidance.editorialStyle,
        targetSpreadIndices: [spreadIndex],
      });
      const candidate =
        res.proposal.spreads[spreadIndex] || res.proposal.spreads[0];
      if (!candidate) return;
      const nextSpreads = activeProject.spreads.map((sp, i) =>
        i === spreadIndex ? { ...candidate, index: spreadIndex, manuallyEdited: false } : sp
      );
      persistProjectUpdate({
        ...res.project,
        spreads: nextSpreads,
      });
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const handleSaveCrop = (crop: CropState, alternatives: SavedCropAlternative[]) => {
    if (!activeProject || !cropContext) return;
    const { photo, spreadId, itemId } = cropContext;

    const nextOverrides = {
      ...activeProject.photoOverrides,
      [photo.id]: {
        ...activeProject.photoOverrides[photo.id],
        crop,
        alternatives,
      },
    };

    const croppedRatio =
      (photo.width * crop.width) / Math.max(1, photo.height * crop.height);

    let nextSpreads = activeProject.spreads;
    if (spreadId && itemId) {
      nextSpreads = activeProject.spreads.map((sp) => {
        if (sp.id !== spreadId) return sp;
        const spreadWMm =
          sp.kind === 'spread'
            ? activeProject.format.widthMm * 2
            : activeProject.format.widthMm;
        const spreadHMm = activeProject.format.heightMm;
        return {
          ...sp,
          manuallyEdited: true,
          items: sp.items.map((it) => {
            if (it.id !== itemId) return it;
            if (it.fullBleed) {
              return { ...it, crop };
            }
            // Adjust frame dimensions proportionally around its center to match new crop ratio
            const rotSwap = Math.abs(it.rotationDeg) % 180 === 90;
            const targetRatio = rotSwap ? 1 / Math.max(0.05, croppedRatio) : croppedRatio;
            const physW = (it.wPct / 100) * spreadWMm;
            let nextH = ((physW / Math.max(0.05, targetRatio)) / spreadHMm) * 100;
            let nextW = it.wPct;
            if (nextH > 88) {
              nextH = 88;
              const physH = (nextH / 100) * spreadHMm;
              nextW = ((physH * targetRatio) / spreadWMm) * 100;
            }
            const cx = it.xPct + it.wPct / 2;
            const cy = it.yPct + it.hPct / 2;
            return {
              ...it,
              crop,
              wPct: Number(nextW.toFixed(2)),
              hPct: Number(nextH.toFixed(2)),
              xPct: Number(Math.max(0, Math.min(100 - nextW, cx - nextW / 2)).toFixed(2)),
              yPct: Number(Math.max(0, Math.min(100 - nextH, cy - nextH / 2)).toFixed(2)),
            };
          }),
        };
      });
    }

    persistProjectUpdate({
      ...activeProject,
      photoOverrides: nextOverrides,
      spreads: nextSpreads,
    });
  };

  const switchTab = async (tab: WorkspaceTab) => {
    if (tab === 'print') {
      await flushPendingSave();
    }
    setActiveTab(tab);
  };

  if (booting) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#F6F6F5]">
        <div className="flex items-center gap-2.5 text-sm text-[#52525B]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Opening VibeBook Studio...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F6F6F5] text-[#111113]">
      {/* 3-Zone Top Bar Contract */}
      <header className={`flex h-14 shrink-0 items-center justify-between gap-6 border-b px-6 transition-colors ${headerColorClass}`}>
        {/* Zone 1: Brand Wordmark + Features tab directly next to it on the left */}
        <div className="flex items-center gap-3 shrink-0">
          <a
            href="#archive"
            onClick={(e) => {
              e.preventDefault();
              switchTab('archive');
            }}
            className="flex items-baseline gap-1.5 font-serif text-2xl font-semibold tracking-tight text-[#111113] whitespace-nowrap shrink-0"
          >
            <span>VibeBook</span>
            <span className="font-sans text-[11px] font-medium tracking-normal text-[#52525B]">
              {APP_VERSION}
            </span>
          </a>
          <span className="h-4 w-px bg-[#E4E4E7]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => switchTab('features')}
            className={`border-b-2 px-1 py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'features'
                ? 'border-[#111113] text-[#111113]'
                : 'border-transparent text-[#52525B] hover:text-[#111113]'
            }`}
          >
            Features
          </button>
        </div>

        {/* Zone 2: 4 Numbered Workflow Steps */}
        <nav className="flex items-center gap-7 text-sm font-medium">
          {(
            [
              ['archive', '1. Photos'],
              ['sequence', '2. Layout & Ideas'],
              ['studio', '3. Edit Pages'],
              ['print', '4. Print PDF'],
            ] as Array<[WorkspaceTab, string]>
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => switchTab(tab)}
              className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab
                  ? 'border-[#111113] text-[#111113]'
                  : 'border-transparent text-[#52525B] hover:text-[#111113]'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => switchTab('print')}
            className="rounded-md bg-[#111113] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#27272A] whitespace-nowrap shrink-0"
          >
            Export PDF
          </button>
        </div>
      </header>

      {/* Secondary Project Bar — selects directly from single save files in Downloads */}
      {activeProject && activeTab !== 'features' && (
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#E4E4E7] bg-[#FAFAFA] px-6 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="text-[#52525B] whitespace-nowrap">Book File (Downloads)</span>
            <select
              value={activeProject.id}
              onChange={(e) => void handleSelectProject(e.target.value)}
              className="max-w-xs rounded border border-[#E4E4E7] bg-white px-2.5 py-1 text-xs font-medium text-[#111113] focus:border-[#2563EB] focus:outline-none"
            >
              {projects.map((p) => {
                const fileName = p.autosavePath
                  ? p.autosavePath.split(/[/\\]/).pop()
                  : `${p.id}.json`;
                return (
                  <option key={p.id} value={p.id}>
                    {p.title} ({fileName})
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              onClick={() => void handleRefreshDownloadsProjects()}
              disabled={refreshingProjects}
              title="Refresh list from save files in your Downloads folder"
              className="rounded border border-[#E4E4E7] bg-white p-1 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingProjects ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleCreateProject}
              className="flex items-center gap-1 rounded border border-[#E4E4E7] bg-white px-2.5 py-1 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap shrink-0"
            >
              <BookPlus className="h-3.5 w-3.5" />
              New Book
            </button>
            {projects.length > 1 && (
              <button
                type="button"
                onClick={handleDeleteCurrentProject}
                title="Delete current book save file"
                className="rounded p-1 text-[#71717A] hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-[#52525B] tabular-nums">
            <span>{activeProject.selectedPhotoIds.length} in book</span>
            <span aria-hidden="true">·</span>
            <span>{activeProject.spreads.length} spreads</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => flushPendingSave()}
              title={
                activeProject.autosavePath
                  ? `Saved automatically on disk: ${activeProject.autosavePath} (click to save immediately)`
                  : `Saves automatically in ${downloadsDir || 'Downloads'} (click to save immediately)`
              }
              className="hover:text-[#111113] truncate max-w-[290px]"
            >
              {saving
                ? 'Saving...'
                : `Saved: ${
                    activeProject.autosavePath
                      ? activeProject.autosavePath.split(/[/\\]/).pop()
                      : (activeProject.title
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9_-]+/g, '-')
                          .replace(/^-+|-+$/g, '') || 'vibebook') + '-vibebook.json'
                  }`}
            </button>
            <a
              href={`/api/projects/${encodeURIComponent(activeProject.id)}/download`}
              download
              title={`Download a copy of this save file (${downloadsDir ? `also saved in ${downloadsDir}` : 'to browser Downloads'})`}
              className="flex items-center gap-1 rounded border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap shrink-0"
            >
              <Download className="h-3 w-3" />
              Save File
            </a>
          </div>
        </div>
      )}

      {bannerError && (
        <div className="flex items-center justify-between border-b border-red-200 bg-red-50 px-6 py-2 text-xs text-red-700">
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Active Workspace */}
      <div className="flex-1 overflow-hidden">
        {activeTab === 'archive' && (
          <ArchiveView
            library={library}
            project={activeProject}
            onUpdateProject={persistProjectUpdate}
            onOpenFolderBrowser={() => setFolderBrowserOpen(true)}
            onRescanRoot={handleRescanRoot}
            onRemoveRoot={handleRemoveRoot}
            onUpdatePhotoMeta={handleUpdatePhotoMeta}
            onRotatePhoto={handleRotatePhoto}
            onTogglePhotoInBook={handleTogglePhotoInBook}
            onSelectAllInViewForBook={handleSelectAllInViewForBook}
            onOpenRelocation={() => setRelocationOpen(true)}
            onOpenCropForPhoto={(photo) => {
              const existingCrop =
                activeProject?.photoOverrides[photo.id]?.crop || FALLBACK_CROP;
              setCropContext({ photo, initialCrop: existingCrop });
            }}
            onGoToNextStep={() => switchTab('sequence')}
          />
        )}

        {activeTab === 'sequence' && activeProject && (
          <SequenceAiView
            project={activeProject}
            photosMap={library.photos}
            onUpdateProject={persistProjectUpdate}
            onGenerateProposal={handleGenerateProposal}
            onGoToStudio={() => {
              setActiveSpreadIndex(0);
              setActiveTab('studio');
            }}
          />
        )}

        {activeTab === 'studio' && activeProject && (
          <BookStudioView
            project={activeProject}
            defaultCss={defaultCss}
            photosMap={library.photos}
            activeSpreadIndex={activeSpreadIndex}
            onChangeSpreadIndex={setActiveSpreadIndex}
            onUpdateProject={persistProjectUpdate}
            onUpdatePhotoMeta={handleUpdatePhotoMeta}
            onOpenCropForItem={(spreadId: string, item: SpreadPhotoItem) => {
              const photo = library.photos[item.photoId];
              if (!photo) return;
              setCropContext({
                photo,
                spreadId,
                itemId: item.id,
                initialCrop: item.crop || FALLBACK_CROP,
              });
            }}
            onRegenerateSpread={handleRegenerateSpread}
            onGoToPrint={() => switchTab('print')}
          />
        )}

        {activeTab === 'print' && activeProject && (
          <PrintExportView
            project={activeProject}
            photosMap={library.photos}
            onJumpToSpread={(spreadIndex) => {
              setActiveSpreadIndex(spreadIndex);
              setActiveTab('studio');
            }}
          />
        )}

        {activeTab === 'features' && (
          <FeaturesView onNavigate={(tab) => switchTab(tab)} />
        )}
      </div>

      {/* Modals */}
      <FolderBrowserModal
        open={folderBrowserOpen}
        onClose={() => setFolderBrowserOpen(false)}
        onSelectFolder={handleSelectFolder}
      />

      <RelocationModal
        open={relocationOpen}
        photos={Object.values(library.photos)}
        onClose={() => setRelocationOpen(false)}
        onUpdated={(db) => setLibrary(db)}
      />

      <CropModal
        open={Boolean(cropContext)}
        photo={cropContext?.photo ?? null}
        initialCrop={cropContext?.initialCrop ?? FALLBACK_CROP}
        alternatives={
          cropContext && activeProject
            ? activeProject.photoOverrides[cropContext.photo.id]?.alternatives || []
            : []
        }
        onClose={() => setCropContext(null)}
        onSave={handleSaveCrop}
      />
    </div>
  );
}
