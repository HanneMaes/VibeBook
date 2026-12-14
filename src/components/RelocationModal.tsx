import React, { useState } from 'react';
import { AlertTriangle, Check, FolderSearch, Trash2, X } from 'lucide-react';
import type { LibraryDatabase, LibraryPhoto } from '../types/studio';
import { api } from '../lib/api';
import { getThumbUrl } from '../lib/mediaUrl';

interface RelocationModalProps {
  open: boolean;
  photos: LibraryPhoto[];
  onClose: () => void;
  onUpdated: (db: LibraryDatabase) => void;
}

export const RelocationModal: React.FC<RelocationModalProps> = ({
  open,
  photos,
  onClose,
  onUpdated,
}) => {
  const [manualPaths, setManualPaths] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const unresolved = photos.filter((p) => p.status === 'missing' || p.status === 'ambiguous');

  const handleRelink = async (photoId: string, targetPath: string) => {
    setBusyId(photoId);
    setError(null);
    try {
      const res = await api.resolvePhotoReference(photoId, {
        action: 'relink',
        targetPath,
      });
      onUpdated(res.library);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (photoId: string) => {
    setBusyId(photoId);
    setError(null);
    try {
      const res = await api.resolvePhotoReference(photoId, { action: 'remove' });
      onUpdated(res.library);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-lg border border-[#E4E4E7] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-6 py-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#111113]">
                Resolve Missing or Moved Photographs
              </h2>
              <p className="text-xs text-[#52525B]">
                Confirm candidate matches or provide the updated path to keep favourites and book placements intact.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-2 text-[#52525B] hover:bg-[#F4F4F5]"
            aria-label="Close relocation modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {unresolved.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#52525B]">
              All library photographs are currently online and verified on disk.
            </div>
          ) : (
            unresolved.map((photo) => (
              <div
                key={photo.id}
                className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <img
                      src={getThumbUrl(photo)}
                      alt={photo.filename}
                      className="h-16 w-16 rounded border border-[#E4E4E7] bg-[#E4E4E7] object-cover"
                    />
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
                        <span>{photo.filename}</span>
                        <span className="text-xs font-normal text-amber-700">
                          {photo.status === 'ambiguous' ? 'Ambiguous match' : 'Missing on disk'}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-[#52525B]">
                        Previous: {photo.absolutePath}
                      </p>
                      <p className="mt-1 text-xs text-[#52525B] tabular-nums">
                        {photo.width}×{photo.height}px · {photo.favourite ? 'Marked Favourite' : 'Standard'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === photo.id}
                    onClick={() => handleRemove(photo.id)}
                    className="flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Record
                  </button>
                </div>

                {photo.candidateMatches && photo.candidateMatches.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-[#E4E4E7] pt-3">
                    <div className="text-xs font-medium text-[#111113]">
                      Candidate matches found during scan:
                    </div>
                    {photo.candidateMatches.map((cand) => (
                      <div
                        key={cand.absolutePath}
                        className="flex items-center justify-between gap-3 rounded border border-[#E4E4E7] bg-white px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-mono text-xs text-[#111113]">
                            {cand.relativePath}
                          </div>
                          <div className="text-xs text-[#52525B] tabular-nums">
                            {cand.confidence}% confidence · {cand.reason}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === photo.id}
                          onClick={() => handleRelink(photo.id, cand.absolutePath)}
                          className="flex items-center gap-1 rounded bg-[#111113] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap shrink-0"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Reconnect
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex items-center gap-2 border-t border-[#E4E4E7] pt-3">
                  <FolderSearch className="h-4 w-4 shrink-0 text-[#52525B]" />
                  <input
                    type="text"
                    value={manualPaths[photo.id] ?? ''}
                    onChange={(e) =>
                      setManualPaths((prev) => ({ ...prev, [photo.id]: e.target.value }))
                    }
                    placeholder="Or paste exact new file path inside registered folder..."
                    className="flex-1 rounded border border-[#E4E4E7] bg-white px-2.5 py-1.5 font-mono text-xs text-[#111113] focus:border-[#2563EB] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!manualPaths[photo.id]?.trim() || busyId === photo.id}
                    onClick={() => handleRelink(photo.id, manualPaths[photo.id])}
                    className="rounded border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    Relink Path
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
