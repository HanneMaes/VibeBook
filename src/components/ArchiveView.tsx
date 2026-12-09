import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckSquare,
  Crop,
  FolderPlus,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BookProject,
  LibraryDatabase,
  LibraryPhoto,
  PhotoPriority,
} from '../types/studio';

interface ArchiveViewProps {
  library: LibraryDatabase;
  project: BookProject | null;
  onOpenFolderBrowser: () => void;
  onRescanRoot: (rootId: string) => Promise<void>;
  onRemoveRoot: (rootId: string) => Promise<void>;
  onUpdatePhotoMeta: (
    photoId: string,
    patch: { favourite?: boolean; priority?: PhotoPriority; userNotes?: string }
  ) => Promise<void>;
  onTogglePhotoInBook: (photoId: string) => void;
  onSelectAllInViewForBook: (photoIds: string[], include: boolean) => void;
  onOpenRelocation: () => void;
  onOpenCropForPhoto: (photo: LibraryPhoto) => void;
  onGoToNextStep: () => void;
}

type FilterMode = 'all' | 'favourites' | 'heroes' | 'in-book' | 'unresolved';
type SortMode = 'folder-chrono' | 'chrono' | 'luminance' | 'aspect';

export const ArchiveView: React.FC<ArchiveViewProps> = ({
  library,
  project,
  onOpenFolderBrowser,
  onRescanRoot,
  onRemoveRoot,
  onUpdatePhotoMeta,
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
  const [showExif, setShowExif] = useState(false);

  const allPhotos = useMemo(() => Object.values(library.photos), [library.photos]);
  const unresolvedCount = useMemo(
    () => allPhotos.filter((p) => p.status !== 'online').length,
    [allPhotos]
  );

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

  const filteredPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allPhotos.filter((p) => {
      if (selectedRootId !== 'all' && p.rootFolderId !== selectedRootId) return false;
      const folderKey = p.folderPath || '(Root)';
      if (selectedFolder !== 'all' && folderKey !== selectedFolder) return false;
      if (filterMode === 'favourites' && !p.favourite) return false;
      if (filterMode === 'heroes' && p.priority !== 'hero') return false;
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
  }, [allPhotos, selectedRootId, selectedFolder, filterMode, sortMode, searchQuery, selectedBookSet]);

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
              Step 1 · Choose &amp; Mark Photos
            </div>
            <p className="text-[11px] text-[#52525B]">
              All photos are included by default. Hover any photo to mark <span className="font-medium text-[#111113]">Spread</span> (2 pages), <span className="font-medium text-[#111113]">Star</span> (1 solo page), or remove it from the book.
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
                ['in-book', `In Book (${selectedBookSet.size})`],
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
              filteredPhotos.some((p) => p.status === 'online' && !selectedBookSet.has(p.id)) && (
                <button
                  type="button"
                  onClick={() =>
                    onSelectAllInViewForBook(
                      filteredPhotos.filter((p) => p.status === 'online').map((p) => p.id),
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
                return (
                  <div
                    key={photo.id}
                    onClick={() => setInspectedId(isInspected ? null : photo.id)}
                    className={`group cursor-pointer rounded-md bg-white p-3 transition-colors ${
                      isInspected
                        ? 'ring-1 ring-[#2563EB]'
                        : 'hover:bg-white/90'
                    }`}
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-[#F4F4F5]">
                      <img
                        src={`/api/media/thumb/${photo.id}`}
                        alt={photo.filename}
                        loading="lazy"
                        className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                      {photo.status !== 'online' && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/65 p-3 text-center text-xs font-medium text-white">
                          {photo.status === 'ambiguous'
                            ? 'Moved — Needs Confirmation'
                            : 'Missing on Disk'}
                        </div>
                      )}
                      {/* Top Action Overlays — Spread, Star (Fav), Add/Include */}
                      <div
                        className={`absolute right-2 top-2 flex items-center gap-1 transition-opacity ${
                          photo.priority !== 'standard' || !inBook
                            ? 'opacity-100'
                            : 'opacity-80 sm:opacity-65 group-hover:opacity-100'
                        }`}
                        onClick={(e) => e.stopPropagation()}
                      >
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
                          className={`flex items-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium shadow-xs transition-colors whitespace-nowrap ${
                            photo.priority === 'hero'
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-white/95 text-[#111113] hover:bg-[#2563EB] hover:text-white'
                          }`}
                        >
                          <BookOpen className="h-3.5 w-3.5" />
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
                          className={`rounded p-1.5 shadow-xs transition-colors ${
                            photo.priority === 'favourite'
                              ? 'bg-[#111113] text-amber-300'
                              : 'bg-white/95 text-[#111113] hover:bg-[#111113] hover:text-amber-300'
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
                            className={`rounded p-1.5 shadow-xs transition-colors ${
                              inBook
                                ? 'bg-[#111113] text-white'
                                : 'bg-white/95 text-[#52525B] hover:bg-[#111113] hover:text-white'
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

                    {/* Clean Unboxed Metadata */}
                    <div className="mt-2.5 flex items-baseline justify-between gap-2">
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
                    <div className="mt-1 flex items-center gap-1.5 truncate text-[11px] text-[#52525B] tabular-nums">
                      <span className="truncate">{photo.folderPath || 'root'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {photo.width}×{photo.height}
                      </span>
                      {photo.priority !== 'standard' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#2563EB]">
                            {photo.priority === 'hero' ? 'Spreads' : 'Favourite'}
                          </span>
                        </>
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
              src={`/api/media/thumb/${inspectedPhoto.id}`}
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
    </div>
  );
};
