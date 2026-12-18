import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  Crop,
  FolderPlus,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { getThumbUrl } from '../lib/mediaUrl';
import type {
  BookProject,
  DuplicateGroup,
  LibraryDatabase,
  LibraryPhoto,
  PhotoPriority,
  SpreadGroup,
} from '../types/studio';

interface ArchiveViewProps {
  library: LibraryDatabase;
  project: BookProject | null;
  onUpdateProject: (updated: BookProject) => void;
  onOpenFolderBrowser: () => void;
  onRescanRoot: (rootId: string) => Promise<void>;
  onRemoveRoot: (rootId: string) => Promise<void>;
  onUpdatePhotoMeta: (
    photoId: string,
    patch: { favourite?: boolean; priority?: PhotoPriority; userNotes?: string }
  ) => Promise<void>;
  onRotatePhoto: (photoId: string, direction: 'left' | 'right') => Promise<void>;
  onTogglePhotoInBook: (photoId: string) => void;
  onSelectAllInViewForBook: (photoIds: string[], include: boolean) => void;
  onOpenRelocation: () => void;
  onOpenCropForPhoto: (photo: LibraryPhoto) => void;
  onGoToNextStep: () => void;
}

type FilterMode =
  | 'all'
  | 'favourites'
  | 'heroes'
  | 'grouped'
  | 'in-book'
  | 'bg-textures'
  | 'unresolved';
type SortMode = 'folder-chrono' | 'chrono' | 'luminance' | 'aspect';

export const ArchiveView: React.FC<ArchiveViewProps> = ({
  library,
  project,
  onUpdateProject,
  onOpenFolderBrowser,
  onRescanRoot,
  onRemoveRoot,
  onUpdatePhotoMeta,
  onRotatePhoto,
  onTogglePhotoInBook,
  onSelectAllInViewForBook,
  onOpenRelocation,
  onOpenCropForPhoto,
  onGoToNextStep,
}) => {
  const [selectedRootId, setSelectedRootId] = useState<string>('all');
  const [selectedFolder, setSelectedFolder] = useState<string>('all');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('folder-chrono');
  const [searchQuery, setSearchQuery] = useState('');
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [rescanningId, setRescanningId] = useState<string | null>(null);
  const [rotatingMap, setRotatingMap] = useState<Record<string, boolean>>({});
  const [selectedForGroupIds, setSelectedForGroupIds] = useState<string[]>([]);
  const [lastCheckedId, setLastCheckedId] = useState<string | null>(null);
  const [batchRotating, setBatchRotating] = useState(false);
  const [showGroupsOverview, setShowGroupsOverview] = useState(true);
  const [showExif, setShowExif] = useState(false);
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [hideDuplicates, setHideDuplicates] = useState(true);
  const [scanningDuplicates, setScanningDuplicates] = useState(false);
  const [showDuplicatesModal, setShowDuplicatesModal] = useState(false);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);

  const GROUP_ACCENT_COLORS = [
    '#2563EB', // Cobalt
    '#059669', // Emerald
    '#D97706', // Amber
    '#7C3AED', // Violet
    '#DB2777', // Rose
    '#0891B2', // Cyan
  ];

  const handleRotate = useCallback(
    async (photoId: string, direction: 'left' | 'right') => {
      if (rotatingMap[photoId]) return;
      setRotatingMap((prev) => ({ ...prev, [photoId]: true }));
      try {
        await onRotatePhoto(photoId, direction);
      } finally {
        setRotatingMap((prev) => {
          const next = { ...prev };
          delete next[photoId];
          return next;
        });
      }
    },
    [onRotatePhoto, rotatingMap]
  );

  const allPhotos = useMemo(() => Object.values(library.photos), [library.photos]);
  const bgTexturesCount = useMemo(
    () => allPhotos.filter((p) => p.isBackgroundTexture && p.status === 'online').length,
    [allPhotos]
  );
  const unresolvedCount = useMemo(
    () => allPhotos.filter((p) => p.status !== 'online').length,
    [allPhotos]
  );

  const scanForDuplicates = useCallback(async () => {
    setScanningDuplicates(true);
    setDuplicateError(null);
    try {
      const res = await api.getDuplicates();
      setDuplicateGroups(res.groups);
    } catch (err) {
      setDuplicateError((err as Error).message);
    } finally {
      setScanningDuplicates(false);
    }
  }, []);

  useEffect(() => {
    if (allPhotos.length < 2) {
      setDuplicateGroups([]);
      return;
    }
    let cancelled = false;
    api
      .getDuplicates()
      .then((res) => {
        if (!cancelled) setDuplicateGroups(res.groups);
      })
      .catch(() => {
        // Ignore background scan failures; manual click will show any error
      });
    return () => {
      cancelled = true;
    };
  }, [allPhotos.length, library.rootFolders.length]);

  const folderTree = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of allPhotos) {
      if (selectedRootId !== 'all' && p.rootFolderId !== selectedRootId) continue;
      const key = p.folderPath || '(Root)';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [allPhotos, selectedRootId]);

  const selectedBookSet = useMemo(
    () => new Set(project?.selectedPhotoIds ?? []),
    [project?.selectedPhotoIds]
  );

  const spreadGroups = useMemo(
    () => project?.spreadGroups ?? [],
    [project?.spreadGroups]
  );

  const photoToSpreadGroupMap = useMemo(() => {
    const map = new Map<string, { group: SpreadGroup; index: number }>();
    spreadGroups.forEach((group, idx) => {
      for (const pid of group.photoIds) {
        if (!map.has(pid)) {
          map.set(pid, { group, index: idx });
        }
      }
    });
    return map;
  }, [spreadGroups]);

  const selectedForGroupSet = useMemo(
    () => new Set(selectedForGroupIds),
    [selectedForGroupIds]
  );

  const extraDuplicateIdSet = useMemo(() => {
    const extra = new Set<string>();
    for (const group of duplicateGroups) {
      let keepId = group.keepPhotoId;
      if (selectedBookSet.size > 0 && !selectedBookSet.has(keepId)) {
        const selectedMember = group.photoIds.find((id) => selectedBookSet.has(id));
        if (selectedMember) keepId = selectedMember;
      }
      for (const id of group.photoIds) {
        if (id !== keepId) extra.add(id);
      }
    }
    return extra;
  }, [duplicateGroups, selectedBookSet]);

  const extraDuplicateIdsInBook = useMemo(() => {
    const ids: string[] = [];
    for (const id of extraDuplicateIdSet) {
      if (selectedBookSet.has(id)) ids.push(id);
    }
    return ids;
  }, [extraDuplicateIdSet, selectedBookSet]);

  const filteredPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const isExplicitBgFolder =
      selectedFolder !== 'all' &&
      selectedFolder
        .split(/[\\/]/)
        .some((seg) => seg.toUpperCase() === 'BG');
    const list = allPhotos.filter((p) => {
      if (hideDuplicates && filterMode !== 'unresolved' && extraDuplicateIdSet.has(p.id)) {
        return false;
      }
      if (filterMode === 'bg-textures') {
        if (!p.isBackgroundTexture) return false;
      } else if (!isExplicitBgFolder && p.isBackgroundTexture) {
        return false;
      }
      if (selectedRootId !== 'all' && p.rootFolderId !== selectedRootId) return false;
      const folderKey = p.folderPath || '(Root)';
      if (selectedFolder !== 'all' && folderKey !== selectedFolder) return false;
      if (filterMode === 'favourites' && !p.favourite) return false;
      if (filterMode === 'heroes' && p.priority !== 'hero') return false;
      if (filterMode === 'grouped' && !photoToSpreadGroupMap.has(p.id)) return false;
      if (filterMode === 'in-book' && !selectedBookSet.has(p.id)) return false;
      if (filterMode === 'unresolved' && p.status === 'online') return false;
      if (q) {
        const hay = [
          p.filename,
          p.folderPath,
          p.userNotes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortMode === 'chrono') {
        return a.sortTimestamp.localeCompare(b.sortTimestamp);
      }
      if (sortMode === 'luminance') {
        return b.avgLuminance - a.avgLuminance;
      }
      if (sortMode === 'aspect') {
        return b.aspectRatio - a.aspectRatio;
      }
      // folder-chrono
      const fCmp = a.folderPath.localeCompare(b.folderPath);
      if (fCmp !== 0) return fCmp;
      return a.sortTimestamp.localeCompare(b.sortTimestamp);
    });

    return list;
  }, [
    allPhotos,
    hideDuplicates,
    extraDuplicateIdSet,
    selectedRootId,
    selectedFolder,
    filterMode,
    sortMode,
    searchQuery,
    selectedBookSet,
    photoToSpreadGroupMap,
  ]);

  const toggleSelectForGroup = useCallback(
    (photoId: string, shiftKey: boolean) => {
      setSelectedForGroupIds((prev) => {
        if (shiftKey && lastCheckedId && lastCheckedId !== photoId) {
          const idxA = filteredPhotos.findIndex((p) => p.id === lastCheckedId);
          const idxB = filteredPhotos.findIndex((p) => p.id === photoId);
          if (idxA >= 0 && idxB >= 0) {
            const start = Math.min(idxA, idxB);
            const end = Math.max(idxA, idxB);
            const nextSet = new Set(prev);
            for (let i = start; i <= end; i++) {
              if (filteredPhotos[i].status === 'online') {
                nextSet.add(filteredPhotos[i].id);
              }
            }
            return Array.from(nextSet);
          }
        }
        return prev.includes(photoId)
          ? prev.filter((id) => id !== photoId)
          : [...prev, photoId];
      });
      setLastCheckedId(photoId);
    },
    [filteredPhotos, lastCheckedId]
  );

  const createSpreadGroupFromSelection = useCallback(() => {
    if (!project || selectedForGroupIds.length === 0) return;
    const pickedIds = Array.from(new Set(selectedForGroupIds));
    const pickedSet = new Set(pickedIds);
    const cleanedExisting = (project.spreadGroups || [])
      .map((g) => ({
        ...g,
        photoIds: g.photoIds.filter((id) => !pickedSet.has(id)),
      }))
      .filter((g) => g.photoIds.length > 0);

    const newGroup: SpreadGroup = {
      id: `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: `Spread Group ${cleanedExisting.length + 1}`,
      photoIds: pickedIds,
      createdAt: new Date().toISOString(),
    };

    const nextSelected = Array.from(new Set([...project.selectedPhotoIds, ...pickedIds]));
    onUpdateProject({
      ...project,
      selectedPhotoIds: nextSelected,
      spreadGroups: [...cleanedExisting, newGroup],
    });
    setSelectedForGroupIds([]);
    setLastCheckedId(null);
  }, [project, selectedForGroupIds, onUpdateProject]);

  const addPhotoToSpreadGroup = useCallback(
    (photoId: string, groupId: string) => {
      if (!project) return;
      const nextGroups = (project.spreadGroups || [])
        .map((g) => {
          const without = g.photoIds.filter((id) => id !== photoId);
          if (g.id === groupId) {
            return { ...g, photoIds: [...without, photoId] };
          }
          return { ...g, photoIds: without };
        })
        .filter((g) => g.photoIds.length > 0);
      const nextSelected = project.selectedPhotoIds.includes(photoId)
        ? project.selectedPhotoIds
        : [...project.selectedPhotoIds, photoId];
      onUpdateProject({
        ...project,
        selectedPhotoIds: nextSelected,
        spreadGroups: nextGroups,
      });
    },
    [project, onUpdateProject]
  );

  const removePhotoFromSpreadGroup = useCallback(
    (photoId: string) => {
      if (!project) return;
      const nextGroups = (project.spreadGroups || [])
        .map((g) => ({
          ...g,
          photoIds: g.photoIds.filter((id) => id !== photoId),
        }))
        .filter((g) => g.photoIds.length > 0);
      onUpdateProject({
        ...project,
        spreadGroups: nextGroups,
      });
    },
    [project, onUpdateProject]
  );

  const deleteSpreadGroup = useCallback(
    (groupId: string) => {
      if (!project) return;
      onUpdateProject({
        ...project,
        spreadGroups: (project.spreadGroups || []).filter((g) => g.id !== groupId),
      });
    },
    [project, onUpdateProject]
  );

  const handleBatchRotate = useCallback(
    async (direction: 'left' | 'right') => {
      if (batchRotating || selectedForGroupIds.length === 0) return;
      setBatchRotating(true);
      try {
        for (const id of selectedForGroupIds) {
          if (library.photos[id]?.status === 'online') {
            await handleRotate(id, direction);
          }
        }
      } finally {
        setBatchRotating(false);
      }
    },
    [batchRotating, selectedForGroupIds, library.photos, handleRotate]
  );

  const inspectedPhoto = inspectedId ? library.photos[inspectedId] ?? null : null;

  if (library.rootFolders.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-[#F6F6F5] p-8">
        <div className="w-full max-w-2xl rounded-lg border border-[#E4E4E7] bg-white p-10">
          <div className="text-xs font-medium tracking-wide text-[#52525B]">
            Your Photo Folders
          </div>
          <h1 className="mt-2 font-serif text-4xl font-semibold tracking-tight text-[#111113] [text-wrap:balance]">
            Choose a photo folder on your computer.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#52525B]">
            Pick any folder containing your photographs (and any subfolders inside it).
            Your photos stay right where they are — nothing is uploaded, copied, or modified.
            Every photo found is automatically included in your active book.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenFolderBrowser}
              className="flex items-center gap-2 rounded-md bg-[#111113] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#27272A] whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-4 w-4" />
              Choose Photo Folder
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full overflow-hidden bg-[#F6F6F5]">
      {/* Left Rail: Root Folders & Nested Folder Tree */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-[#E4E4E7] bg-white">
        <div className="border-b border-[#E4E4E7] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#111113]">Source Folders</span>
            <button
              type="button"
              onClick={onOpenFolderBrowser}
              className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#2563EB] hover:bg-[#2563EB]/8 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Add Folder
            </button>
          </div>

          <div className="mt-3 space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedRootId('all');
                setSelectedFolder('all');
              }}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                selectedRootId === 'all'
                  ? 'bg-[#111113] font-medium text-white'
                  : 'text-[#111113] hover:bg-[#F4F4F5]'
              }`}
            >
              <span>All Registered Folders</span>
              <span className="tabular-nums opacity-75">{allPhotos.length}</span>
            </button>

            {library.rootFolders.map((root) => (
              <div
                key={root.id}
                className={`group rounded-md border px-2.5 py-2 transition-colors ${
                  selectedRootId === root.id
                    ? 'border-[#111113] bg-[#FAFAFA]'
                    : 'border-transparent hover:bg-[#FAFAFA]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedRootId(root.id);
                      setSelectedFolder('all');
                    }}
                    className="min-w-0 flex-1 truncate text-left text-xs font-medium text-[#111113]"
                    title={root.path}
                  >
                    {root.label}
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title="Rescan folder for new or moved photos"
                      onClick={async () => {
                        setRescanningId(root.id);
                        try {
                          await onRescanRoot(root.id);
                        } finally {
                          setRescanningId(null);
                        }
                      }}
                      className="rounded p-1 text-[#52525B] hover:bg-[#E4E4E7] hover:text-[#111113]"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${rescanningId === root.id ? 'animate-spin' : ''}`}
                      />
                    </button>
                    <button
                      type="button"
                      title="Disconnect folder from library"
                      onClick={() => onRemoveRoot(root.id)}
                      className="rounded p-1 text-[#52525B] hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-[#71717A]">
                  {root.path}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Nested Folder Hierarchy */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="text-xs font-semibold text-[#111113]">Folder Hierarchy</div>
          <div className="mt-2 space-y-0.5">
            <button
              type="button"
              onClick={() => setSelectedFolder('all')}
              className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-xs ${
                selectedFolder === 'all'
                  ? 'bg-[#2563EB]/10 font-medium text-[#2563EB]'
                  : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113]'
              }`}
            >
              <span>All Subfolders</span>
              <span className="tabular-nums">
                {folderTree.reduce((sum, [, c]) => sum + c, 0)}
              </span>
            </button>
            {folderTree.map(([folder, count]) => (
              <button
                key={folder}
                type="button"
                onClick={() => setSelectedFolder(folder)}
                className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs ${
                  selectedFolder === folder
                    ? 'bg-[#2563EB]/10 font-medium text-[#2563EB]'
                    : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113]'
                }`}
              >
                <span className="truncate font-mono text-[11px]">{folder}</span>
                <span className="tabular-nums shrink-0">{count}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Contact Sheet */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {/* Step 1 Clear Guide Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] bg-[#FAFAFA] px-6 py-3">
          <div>
            <div className="text-xs font-semibold text-[#111113]">
              Step 1 · Choose, Rotate &amp; Group Photos
            </div>
            <p className="text-[11px] text-[#52525B]">
              Check multiple photos to <span className="font-medium text-[#111113]">Group on Own Spread</span> (kept together without other photos), use <span className="font-medium text-[#111113]">-90° / +90°</span> to fix sideways photos, or mark <span className="font-medium text-[#111113]">Spread</span> / <span className="font-medium text-[#111113]">Star</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToNextStep}
            className="flex items-center gap-1.5 rounded-md bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            <span>Next: Step 2 (Layout &amp; Ideas)</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Minimal Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] bg-white px-6 py-2.5">
          <div className="flex items-center gap-1 rounded-md bg-[#F4F4F5] p-1">
            {(
              [
                ['all', 'All'],
                ['favourites', 'Favourites'],
                ['heroes', 'Spreads'],
                ['grouped', `Grouped (${photoToSpreadGroupMap.size})`],
                ['in-book', `In Book (${selectedBookSet.size})`],
                ...(bgTexturesCount > 0
                  ? ([['bg-textures', `BG Textures (${bgTexturesCount})`]] as Array<[FilterMode, string]>)
                  : []),
              ] as Array<[FilterMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilterMode(mode)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === mode
                    ? 'bg-white text-[#111113] shadow-sm'
                    : 'text-[#52525B] hover:text-[#111113]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {unresolvedCount > 0 && (
              <button
                type="button"
                onClick={onOpenRelocation}
                className="flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Resolve {unresolvedCount} Moved/Missing
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowDuplicatesModal(true);
                void scanForDuplicates();
              }}
              className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                extraDuplicateIdsInBook.length > 0
                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : duplicateGroups.length > 0
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-[#E4E4E7] bg-white text-[#111113] hover:bg-[#F4F4F5]'
              }`}
            >
              {scanningDuplicates ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>
                {duplicateGroups.length > 0
                  ? extraDuplicateIdsInBook.length > 0
                    ? `Duplicates (${duplicateGroups.length})`
                    : hideDuplicates && extraDuplicateIdSet.size > 0
                      ? `${extraDuplicateIdSet.size} Duplicates Hidden`
                      : `Duplicates Cleaned (${duplicateGroups.length})`
                  : 'Find Duplicates'}
              </span>
            </button>

            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search filename or folder..."
              className="w-44 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs text-[#111113] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-xs text-[#111113] focus:border-[#2563EB] focus:outline-none"
            >
              <option value="folder-chrono">Folder + Date</option>
              <option value="chrono">Date Taken</option>
              <option value="luminance">Brightness</option>
              <option value="aspect">Shape</option>
            </select>

            {project &&
              filteredPhotos.some(
                (p) =>
                  p.status === 'online' &&
                  !p.isBackgroundTexture &&
                  !extraDuplicateIdSet.has(p.id) &&
                  !selectedBookSet.has(p.id)
              ) && (
                <button
                  type="button"
                  onClick={() =>
                    onSelectAllInViewForBook(
                      filteredPhotos
                        .filter(
                          (p) =>
                            p.status === 'online' &&
                            !p.isBackgroundTexture &&
                            !extraDuplicateIdSet.has(p.id)
                        )
                        .map((p) => p.id),
                      true
                    )
                  }
                  className="rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap shrink-0"
                >
                  Include All Shown
                </button>
              )}
          </div>
        </div>

        {/* Selection Action Bar (Group on Spread & Batch Rotate) */}
        {selectedForGroupIds.length > 0 && (() => {
          const alreadyGroupedInSel = selectedForGroupIds.filter((id) =>
            photoToSpreadGroupMap.has(id)
          ).length;
          return (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-200 bg-blue-50 px-6 py-2.5">
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#111113]">
                <span className="font-semibold tabular-nums">
                  {selectedForGroupIds.length}{' '}
                  {selectedForGroupIds.length === 1 ? 'photo' : 'photos'} selected
                </span>
                <span className="text-[#52525B] hidden sm:inline">
                  (Tip: Shift-click to select a range)
                </span>
                {alreadyGroupedInSel > 0 && (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                    <AlertTriangle className="h-3 w-3 text-amber-600" />
                    {alreadyGroupedInSel}{' '}
                    {alreadyGroupedInSel === 1 ? 'photo is' : 'photos are'} already in a group
                    (re-grouping moves {alreadyGroupedInSel === 1 ? 'it' : 'them'})
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedForGroupIds([]);
                    setLastCheckedId(null);
                  }}
                  className="text-xs font-medium text-[#52525B] underline hover:text-[#111113]"
                >
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={batchRotating}
                  onClick={() => void handleBatchRotate('left')}
                  className="flex items-center gap-1.5 rounded-md border border-[#D4D4D8] bg-white px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Rotate Selected -90°
                </button>
                <button
                  type="button"
                  disabled={batchRotating}
                  onClick={() => void handleBatchRotate('right')}
                  className="flex items-center gap-1.5 rounded-md border border-[#D4D4D8] bg-white px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Rotate Selected +90°
                </button>
                {project && (
                  <button
                    type="button"
                    onClick={createSpreadGroupFromSelection}
                    className="flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Group on Own Spread ({selectedForGroupIds.length})
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Active Spread Groups Overview with Larger Previews */}
        {project && spreadGroups.length > 0 && (
          <div className="border-b border-[#E4E4E7] bg-[#FAFAFA] px-6 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#111113]">
                  <Layers className="h-3.5 w-3.5 text-[#2563EB]" />
                  Dedicated Spread Groups ({spreadGroups.length})
                </span>
                <span className="text-[11px] text-[#52525B] hidden sm:inline">
                  Check more photos below anytime to create another group.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowGroupsOverview((v) => !v)}
                className="text-xs font-medium text-[#2563EB] hover:underline"
              >
                {showGroupsOverview ? 'Hide Previews' : 'Show Previews'}
              </button>
            </div>
            {showGroupsOverview && (
              <div className="mt-2.5 flex max-h-56 flex-wrap gap-3 overflow-y-auto pr-1">
                {spreadGroups.map((grp, gIdx) => {
                  const accent = GROUP_ACCENT_COLORS[gIdx % GROUP_ACCENT_COLORS.length];
                  return (
                    <div
                      key={grp.id}
                      style={{ borderColor: accent }}
                      className="flex flex-col gap-2 rounded-lg border-[3px] bg-white p-2.5 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-2">
                          <span
                            style={{ backgroundColor: accent }}
                            className="inline-block h-2.5 w-2.5 rounded-xs"
                          />
                          <span className="text-xs font-semibold text-[#111113] whitespace-nowrap">
                            {grp.name || `Spread Group ${gIdx + 1}`}
                          </span>
                          <span className="text-[11px] text-[#52525B] tabular-nums">
                            ({grp.photoIds.length}{' '}
                            {grp.photoIds.length === 1 ? 'photo' : 'photos'})
                          </span>
                        </div>
                        <button
                          type="button"
                          title="Ungroup these photos"
                          onClick={() => deleteSpreadGroup(grp.id)}
                          className="rounded border border-[#E4E4E7] px-2 py-0.5 text-[11px] font-medium text-[#52525B] hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                        >
                          Ungroup
                        </button>
                      </div>
                      <div className="flex flex-wrap items-start gap-2">
                        {grp.photoIds.map((pid) => {
                          const ph = library.photos[pid];
                          if (!ph) return null;
                          return (
                            <div
                              key={pid}
                              onClick={() => setInspectedId(ph.id)}
                              className="group/thumb relative w-28 cursor-pointer overflow-hidden rounded border border-[#D4D4D8] bg-[#F4F4F5] hover:border-[#111113]"
                            >
                              <div className="relative h-20 w-full bg-[#F4F4F5]">
                                <img
                                  src={getThumbUrl(ph)}
                                  alt={ph.filename}
                                  title={ph.filename}
                                  className="h-full w-full object-contain"
                                />
                                <button
                                  type="button"
                                  title={`Remove ${ph.filename} from group`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removePhotoFromSpreadGroup(pid);
                                  }}
                                  className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded bg-black/75 text-white opacity-85 transition-opacity hover:bg-red-600 group-hover/thumb:opacity-100"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                              <div className="truncate border-t border-[#E4E4E7] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#111113]">
                                {ph.filename}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Contact Sheet Grid */}
        <div className="flex-1 overflow-y-auto p-8">
          {filteredPhotos.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#52525B]">
              No photographs match the current folder or filter selection.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-6 lg:grid-cols-3 xl:grid-cols-4">
              {filteredPhotos.map((photo) => {
                const inBook = selectedBookSet.has(photo.id);
                const isInspected = inspectedPhoto?.id === photo.id;
                const isChecked = selectedForGroupSet.has(photo.id);
                const groupInfo = photoToSpreadGroupMap.get(photo.id);
                const groupAccent = groupInfo
                  ? GROUP_ACCENT_COLORS[groupInfo.index % GROUP_ACCENT_COLORS.length]
                  : undefined;
                return (
                  <div
                    key={photo.id}
                    onClick={() => setInspectedId(isInspected ? null : photo.id)}
                    style={
                      groupAccent && !isChecked
                        ? { borderColor: groupAccent }
                        : undefined
                    }
                    className={`group cursor-pointer rounded-md p-3 transition-colors ${
                      isChecked
                        ? 'border-[3px] border-[#2563EB] bg-blue-50/40 ring-2 ring-[#2563EB]/30'
                        : groupInfo
                        ? 'border-[3px] bg-[#F8FAFC] shadow-xs'
                        : isInspected
                        ? 'border-2 border-[#2563EB] bg-white ring-1 ring-[#2563EB]'
                        : 'border border-transparent bg-white hover:bg-white/90'
                    }`}
                  >
                    {/* Always-Visible Top Strip: Group Checkbox + Spread / Star / Include */}
                    <div
                      className="mb-2 flex items-center justify-between gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {photo.status === 'online' ? (
                        <button
                          type="button"
                          title={
                            isChecked
                              ? 'Deselect photo'
                              : groupInfo
                              ? `Already in ${groupInfo.group.name || `Spread Group ${groupInfo.index + 1}`}`
                              : 'Select photo to group on own spread or rotate'
                          }
                          aria-label={`Select ${photo.filename}`}
                          onClick={(e) => toggleSelectForGroup(photo.id, e.shiftKey)}
                          className="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 hover:bg-[#F4F4F5]"
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 transition-colors ${
                              isChecked
                                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                : 'border-[#52525B] bg-white text-transparent hover:border-[#2563EB]'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </span>
                          <span
                            className={`truncate text-[11px] font-medium ${
                              isChecked ? 'text-[#2563EB] font-semibold' : 'text-[#52525B]'
                            }`}
                          >
                            {isChecked ? 'Selected' : 'Select'}
                          </span>
                        </button>
                      ) : (
                        <span />
                      )}

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title={
                            photo.priority === 'hero'
                              ? '2-Page Spread active (click to reset)'
                              : 'Mark as 2-Page Spread'
                          }
                          onClick={() =>
                            onUpdatePhotoMeta(photo.id, {
                              priority: photo.priority === 'hero' ? 'standard' : 'hero',
                            })
                          }
                          className={`flex items-center gap-1 rounded border px-1.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            photo.priority === 'hero'
                              ? 'border-[#2563EB] bg-[#2563EB] text-white'
                              : 'border-[#E4E4E7] bg-white text-[#111113] hover:border-[#2563EB] hover:bg-[#2563EB] hover:text-white'
                          }`}
                        >
                          <BookOpen className="h-3 w-3" />
                          <span>Spread</span>
                        </button>
                        <button
                          type="button"
                          title={
                            photo.priority === 'favourite'
                              ? 'Favourite active (solo page — click to reset)'
                              : 'Favourite (give solo page)'
                          }
                          onClick={() =>
                            onUpdatePhotoMeta(photo.id, {
                              priority: photo.priority === 'favourite' ? 'standard' : 'favourite',
                            })
                          }
                          className={`rounded border p-1 transition-colors ${
                            photo.priority === 'favourite'
                              ? 'border-[#111113] bg-[#111113] text-amber-300'
                              : 'border-[#E4E4E7] bg-white text-[#111113] hover:border-[#111113] hover:bg-[#111113] hover:text-amber-300'
                          }`}
                        >
                          <Star
                            className="h-3.5 w-3.5"
                            fill={photo.priority === 'favourite' ? 'currentColor' : 'none'}
                          />
                        </button>
                        {project && photo.status === 'online' && (
                          <button
                            type="button"
                            title={inBook ? 'Included in active book (click to remove)' : 'Add to active book'}
                            onClick={() => onTogglePhotoInBook(photo.id)}
                            className={`rounded border p-1 transition-colors ${
                              inBook
                                ? 'border-[#111113] bg-[#111113] text-white'
                                : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#111113] hover:bg-[#111113] hover:text-white'
                            }`}
                          >
                            {inBook ? (
                              <CheckSquare className="h-3.5 w-3.5" />
                            ) : (
                              <Plus className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      style={
                        groupAccent
                          ? { borderColor: groupAccent }
                          : undefined
                      }
                      className={`relative aspect-[4/3] overflow-hidden bg-[#F4F4F5] ${
                        groupInfo ? 'rounded border-4' : 'rounded-xs'
                      }`}
                    >
                      <img
                        src={getThumbUrl(photo)}
                        alt={photo.filename}
                        loading="lazy"
                        className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                      {rotatingMap[photo.id] && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/25">
                          <Loader2 className="h-5 w-5 animate-spin text-white" />
                        </div>
                      )}
                      {photo.status !== 'online' && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/65 p-3 text-center text-xs font-medium text-white">
                          {photo.status === 'ambiguous'
                            ? 'Moved — Needs Confirmation'
                            : 'Missing on Disk'}
                        </div>
                      )}

                      {groupInfo && (
                        <span
                          style={{ backgroundColor: groupAccent }}
                          title={`Already grouped on dedicated spread: ${groupInfo.group.name || `Spread Group ${groupInfo.index + 1}`}`}
                          className="absolute left-2 top-2 z-10 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-xs"
                        >
                          <Layers className="h-2.5 w-2.5" />
                          In Group {groupInfo.index + 1}
                        </span>
                      )}
                    </div>

                    {/* Clear text label when image already belongs to a Spread Group */}
                    {groupInfo && (
                      <div
                        style={{ color: groupAccent, borderColor: groupAccent }}
                        className="mt-2 flex items-center justify-between gap-2 rounded border-2 bg-white px-2 py-1 text-[11px] font-semibold"
                      >
                        <span className="flex items-center gap-1 truncate">
                          <Layers className="h-3 w-3 shrink-0" />
                          <span className="truncate">
                            Already in {groupInfo.group.name || `Spread Group ${groupInfo.index + 1}`} (
                            {groupInfo.group.photoIds.length}{' '}
                            {groupInfo.group.photoIds.length === 1 ? 'photo' : 'photos'})
                          </span>
                        </span>
                      </div>
                    )}

                    {/* Clean Unboxed Metadata + Always-Visible 90° Rotation Controls */}
                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <div className="truncate text-xs font-medium text-[#111113]">
                        {photo.filename}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {photo.dominantColors.slice(0, 3).map((hex) => (
                          <span
                            key={hex}
                            className="inline-block h-2.5 w-2.5 rounded-xs border border-black/10"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 truncate text-[11px] text-[#52525B] tabular-nums">
                        <span className="truncate">{photo.folderPath || 'root'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0">
                          {photo.width}×{photo.height}
                        </span>
                        {photo.priority !== 'standard' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[#2563EB] shrink-0">
                              {photo.priority === 'hero' ? 'Spreads' : 'Favourite'}
                            </span>
                          </>
                        )}
                      </div>

                      {photo.status === 'online' && (
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={Boolean(rotatingMap[photo.id])}
                            title="Rotate 90° counter-clockwise"
                            aria-label={`Turn ${photo.filename} left 90 degrees`}
                            onClick={() => void handleRotate(photo.id, 'left')}
                            className="flex items-center gap-0.5 rounded border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-medium text-[#111113] transition-colors hover:border-[#111113] hover:bg-[#111113] hover:text-white disabled:opacity-50"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>90°</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(rotatingMap[photo.id])}
                            title="Rotate 90° clockwise"
                            aria-label={`Turn ${photo.filename} right 90 degrees`}
                            onClick={() => void handleRotate(photo.id, 'right')}
                            className="flex items-center gap-0.5 rounded border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-medium text-[#111113] transition-colors hover:border-[#111113] hover:bg-[#111113] hover:text-white disabled:opacity-50"
                          >
                            <RotateCw className="h-3 w-3" />
                            <span>90°</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Right Library Inspector */}
      {inspectedPhoto && (
        <aside className="flex w-80 shrink-0 flex-col border-l border-[#E4E4E7] bg-white overflow-y-auto p-5">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-medium text-[#52525B]">Details</span>
            <button
              type="button"
              onClick={() => setInspectedId(null)}
              className="rounded p-1 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113]"
              aria-label="Close details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="aspect-[4/3] overflow-hidden rounded bg-[#F4F4F5]">
            <img
              src={getThumbUrl(inspectedPhoto)}
              alt={inspectedPhoto.filename}
              className="h-full w-full object-contain"
            />
          </div>

          <div className="mt-4">
            <h3 className="truncate font-serif text-lg font-semibold text-[#111113]">
              {inspectedPhoto.filename}
            </h3>
            <p className="mt-0.5 truncate font-mono text-[11px] text-[#52525B]">
              {inspectedPhoto.relativePath}
            </p>
          </div>

          {/* Library-Level Priority & Book Inclusion */}
          <div className="mt-4 space-y-3 border-t border-[#E4E4E7] pt-4">
            <div>
              <div className="text-xs font-medium text-[#52525B]">
                Library Priority (Saved Across All Books)
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-md bg-[#F4F4F5] p-1">
                {(
                  [
                    ['standard', 'Standard'],
                    ['favourite', 'Favourite'],
                    ['hero', 'Spreads'],
                  ] as Array<[PhotoPriority, string]>
                ).map(([lvl, lbl]) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => onUpdatePhotoMeta(inspectedPhoto.id, { priority: lvl })}
                    className={`rounded py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      inspectedPhoto.priority === lvl
                        ? 'bg-white text-[#111113] shadow-sm'
                        : 'text-[#52525B] hover:text-[#111113]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-[#71717A]">
                Favourite gives a photo its own solo page; Spreads puts it across a full 2-page spread.
              </p>
            </div>

            {inspectedPhoto.status === 'online' && (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={Boolean(rotatingMap[inspectedPhoto.id])}
                  onClick={() => void handleRotate(inspectedPhoto.id, 'left')}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Turn Left 90°
                </button>
                <button
                  type="button"
                  disabled={Boolean(rotatingMap[inspectedPhoto.id])}
                  onClick={() => void handleRotate(inspectedPhoto.id, 'right')}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] disabled:opacity-50"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Turn Right 90°
                </button>
              </div>
            )}

            {project && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onTogglePhotoInBook(inspectedPhoto.id)}
                  className={`flex-1 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                    selectedBookSet.has(inspectedPhoto.id)
                      ? 'bg-[#111113] text-white'
                      : 'border border-[#E4E4E7] bg-white text-[#111113] hover:bg-[#F4F4F5]'
                  }`}
                >
                  {selectedBookSet.has(inspectedPhoto.id)
                    ? 'Included in Book'
                    : 'Include in Book'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCropForPhoto(inspectedPhoto)}
                  className="flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5]"
                >
                  <Crop className="h-3.5 w-3.5" />
                  Crop
                </button>
              </div>
            )}

            {project && inspectedPhoto.status === 'online' && (
              <div className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#111113]">
                    <Layers className="h-3.5 w-3.5 text-[#2563EB]" />
                    Spread Group
                  </span>
                  {photoToSpreadGroupMap.has(inspectedPhoto.id) && (
                    <button
                      type="button"
                      onClick={() => removePhotoFromSpreadGroup(inspectedPhoto.id)}
                      className="text-[11px] font-medium text-red-700 hover:underline"
                    >
                      Remove from Group
                    </button>
                  )}
                </div>
                {photoToSpreadGroupMap.has(inspectedPhoto.id) ? (
                  <p className="mt-1 text-[11px] text-[#52525B]">
                    Grouped in{' '}
                    <strong className="text-[#111113]">
                      {photoToSpreadGroupMap.get(inspectedPhoto.id)!.group.name ||
                        `Group ${photoToSpreadGroupMap.get(inspectedPhoto.id)!.index + 1}`}
                    </strong>{' '}
                    ({photoToSpreadGroupMap.get(inspectedPhoto.id)!.group.photoIds.length} photos on own spread).
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {spreadGroups.map((g, gIdx) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => addPhotoToSpreadGroup(inspectedPhoto.id, g.id)}
                        className="rounded border border-[#D4D4D8] bg-white px-2 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
                      >
                        + {g.name || `Group ${gIdx + 1}`}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => toggleSelectForGroup(inspectedPhoto.id, false)}
                      className="rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-medium text-[#2563EB] hover:bg-blue-100"
                    >
                      {selectedForGroupSet.has(inspectedPhoto.id)
                        ? 'Selected for New Group'
                        : 'Select for Group'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Technical & EXIF Telemetry (Collapsed by default for clean UI) */}
          <div className="mt-4 border-t border-[#E4E4E7] pt-4 text-xs">
            <button
              type="button"
              onClick={() => setShowExif((v) => !v)}
              className="flex w-full items-center justify-between font-semibold text-[#111113]"
            >
              <span>Photo Details</span>
              <span className="text-[11px] font-medium text-[#2563EB]">
                {showExif ? 'Hide' : 'Show'}
              </span>
            </button>
            {showExif && (
              <div className="mt-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-y-1.5 text-[#52525B]">
                  <span>Dimensions</span>
                  <span className="text-right font-mono text-[#111113] tabular-nums">
                    {inspectedPhoto.width}×{inspectedPhoto.height}
                  </span>
                  <span>Date</span>
                  <span className="text-right font-mono text-[#111113] tabular-nums">
                    {inspectedPhoto.sortTimestamp.slice(0, 10)}
                  </span>
                  {inspectedPhoto.exif.cameraModel && (
                    <>
                      <span>Camera</span>
                      <span className="truncate text-right text-[#111113]">
                        {inspectedPhoto.exif.cameraModel}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  {inspectedPhoto.dominantColors.map((hex) => (
                    <div
                      key={hex}
                      title={hex}
                      className="h-4 flex-1 rounded-xs border border-black/10"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Reusable Library Note */}
          <div className="mt-4 border-t border-[#E4E4E7] pt-4">
            <label className="block text-xs font-semibold text-[#111113]">
              Notes
            </label>
            <textarea
              rows={2}
              value={inspectedPhoto.userNotes}
              onChange={(e) =>
                onUpdatePhotoMeta(inspectedPhoto.id, { userNotes: e.target.value })
              }
              placeholder="Optional caption or note..."
              className="mt-1.5 w-full rounded border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 text-xs text-[#111113] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>
        </aside>
      )}

      {/* Duplicate Photos Detection & Review Modal */}
      {showDuplicatesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowDuplicatesModal(false)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E4E4E7] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E4E7] px-6 py-4">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#111113]">
                  Duplicate &amp; Visually Similar Photos
                </h2>
                <p className="mt-0.5 text-xs text-[#52525B]">
                  Detects identical file copies and visually near-identical shots. Excluding a copy only removes it from this book — your original files on disk are never touched.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void scanForDuplicates()}
                  disabled={scanningDuplicates}
                  className="flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${scanningDuplicates ? 'animate-spin' : ''}`} />
                  Re-check
                </button>
                <button
                  type="button"
                  onClick={() => setShowDuplicatesModal(false)}
                  className="rounded-md p-1.5 text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113]"
                  aria-label="Close duplicate review"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {duplicateGroups.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] bg-[#FAFAFA] px-6 py-3">
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#52525B]">
                  <div>
                    <span className="font-semibold text-[#111113]">
                      {duplicateGroups.length} duplicate {duplicateGroups.length === 1 ? 'group' : 'groups'}
                    </span>
                    {' · '}
                    {extraDuplicateIdsInBook.length > 0
                      ? `${extraDuplicateIdsInBook.length} extra ${extraDuplicateIdsInBook.length === 1 ? 'copy is' : 'copies are'} still included in your book`
                      : 'All extra copies are excluded from your book'}
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-[#111113] select-none">
                    <input
                      type="checkbox"
                      checked={hideDuplicates}
                      onChange={(e) => setHideDuplicates(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[#D4D4D8] accent-[#2563EB]"
                    />
                    <span>Hide extra copies in Photos tab</span>
                  </label>
                </div>
                {project && (
                  <button
                    type="button"
                    disabled={extraDuplicateIdsInBook.length === 0}
                    onClick={() => {
                      const keepIds = Array.from(
                        new Set(duplicateGroups.map((g) => g.keepPhotoId))
                      );
                      onSelectAllInViewForBook(extraDuplicateIdsInBook, false);
                      if (keepIds.some((id) => !selectedBookSet.has(id))) {
                        onSelectAllInViewForBook(keepIds, true);
                      }
                    }}
                    className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      extraDuplicateIdsInBook.length > 0
                        ? 'bg-[#111113] text-white hover:bg-[#27272A]'
                        : 'bg-emerald-50 text-emerald-700 cursor-default'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {extraDuplicateIdsInBook.length > 0
                      ? `Exclude All Extra Copies (${extraDuplicateIdsInBook.length})`
                      : 'All Extra Copies Excluded'}
                  </button>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {duplicateError && (
                <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                  {duplicateError}
                </div>
              )}

              {scanningDuplicates && duplicateGroups.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-16 text-xs text-[#52525B]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Comparing file signatures and visual similarity...</span>
                </div>
              ) : duplicateGroups.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#E4E4E7] bg-[#FAFAFA] py-14 text-center">
                  <div className="text-sm font-medium text-[#111113]">
                    No duplicate images found
                  </div>
                  <p className="mt-1 text-xs text-[#52525B]">
                    Every photograph in your scanned folders appears unique.
                  </p>
                </div>
              ) : (
                duplicateGroups.map((group) => {
                  const groupPhotos = group.photoIds
                    .map((id) => library.photos[id])
                    .filter((p): p is LibraryPhoto => Boolean(p));
                  const extraIds = group.photoIds.filter(
                    (id) => id !== group.keepPhotoId && selectedBookSet.has(id)
                  );
                  return (
                    <div
                      key={group.id}
                      className="rounded-lg border border-[#E4E4E7] bg-white p-4"
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              group.kind === 'exact'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-blue-100 text-blue-900'
                            }`}
                          >
                            {group.kind === 'exact' ? 'Exact Copy' : 'Visually Similar'}
                          </span>
                          <span className="text-xs font-medium text-[#111113]">
                            {group.reason}
                          </span>
                        </div>
                        {project && extraIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectAllInViewForBook(extraIds, false);
                              if (!selectedBookSet.has(group.keepPhotoId)) {
                                onSelectAllInViewForBook([group.keepPhotoId], true);
                              }
                            }}
                            className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F4F4F5]"
                          >
                            Keep Best &amp; Skip {extraIds.length}{' '}
                            {extraIds.length === 1 ? 'Copy' : 'Copies'}
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {groupPhotos.map((p) => {
                          const isRecommended = p.id === group.keepPhotoId;
                          const inBook = selectedBookSet.has(p.id);
                          const sizeLabel =
                            p.fileSize >= 1024 * 1024
                              ? `${(p.fileSize / (1024 * 1024)).toFixed(1)} MB`
                              : `${Math.round(p.fileSize / 1024)} KB`;
                          return (
                            <div
                              key={p.id}
                              className={`flex flex-col rounded-md border p-2.5 transition-colors ${
                                isRecommended
                                  ? 'border-emerald-300 bg-emerald-50/30'
                                  : inBook
                                    ? 'border-[#E4E4E7] bg-white'
                                    : 'border-[#E4E4E7] bg-[#FAFAFA] opacity-75'
                              }`}
                            >
                              <div className="relative aspect-[4/3] overflow-hidden rounded bg-[#F4F4F5]">
                                <img
                                  src={getThumbUrl(p)}
                                  alt={p.filename}
                                  loading="lazy"
                                  className="h-full w-full object-contain"
                                />
                                <div className="absolute left-1.5 top-1.5 flex flex-wrap gap-1">
                                  {isRecommended && (
                                    <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-xs">
                                      Recommended Keep
                                    </span>
                                  )}
                                  {p.priority !== 'standard' && (
                                    <span className="rounded bg-[#2563EB] px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-xs">
                                      {p.priority === 'hero' ? 'Spread' : 'Fav'}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="mt-2 truncate text-xs font-medium text-[#111113]" title={p.filename}>
                                {p.filename}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-[#52525B]" title={p.relativePath}>
                                {p.folderPath || 'root'}
                              </div>
                              <div className="mt-0.5 flex items-center justify-between text-[11px] text-[#71717A] tabular-nums">
                                <span>
                                  {p.width}×{p.height}
                                </span>
                                <span>{sizeLabel}</span>
                              </div>

                              {project && p.status === 'online' && (
                                <button
                                  type="button"
                                  onClick={() => onTogglePhotoInBook(p.id)}
                                  className={`mt-2.5 w-full rounded px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                                    inBook
                                      ? 'bg-[#111113] text-white hover:bg-[#27272A]'
                                      : 'border border-[#E4E4E7] bg-white text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#111113]'
                                  }`}
                                >
                                  {inBook ? 'Included in Book' : 'Excluded from Book'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
