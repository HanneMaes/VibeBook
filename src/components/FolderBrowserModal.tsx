import React, { useEffect, useState } from 'react';
import { Folder, FolderOpen, ArrowUp, X, Check, Loader2 } from 'lucide-react';
import { api, type BrowseResponse } from '../lib/api';

interface FolderBrowserModalProps {
  open: boolean;
  onClose: () => void;
  onSelectFolder: (folderPath: string, label?: string) => Promise<void>;
}

export const FolderBrowserModal: React.FC<FolderBrowserModalProps> = ({
  open,
  onClose,
  onSelectFolder,
}) => {
  const [data, setData] = useState<BrowseResponse | null>(null);
  const [pathInput, setPathInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = async (dir?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.browseFs(dir);
      setData(res);
      setPathInput(res.currentPath);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadDir();
    }
  }, [open]);

  if (!open) return null;

  const handleConfirm = async () => {
    if (!pathInput.trim()) return;
    setScanning(true);
    setError(null);
    try {
      await onSelectFolder(pathInput.trim(), labelInput.trim() || undefined);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-[#E4E4E7] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-6 py-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#111113]">
              Point to Local Photography Folder
            </h2>
            <p className="mt-0.5 text-xs text-[#52525B]">
              VibeBook reads directly from disk without copying or modifying original files.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-2 text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#111113]"
            aria-label="Close folder browser"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-6">
          {/* Quick Shortcuts */}
          {data?.shortcuts && data.shortcuts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {data.shortcuts.map((sc) => (
                <button
                  key={sc.path}
                  type="button"
                  onClick={() => loadDir(sc.path)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    data.currentPath === sc.path
                      ? 'border-[#2563EB] bg-[#2563EB]/8 text-[#2563EB]'
                      : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#111113] hover:bg-[#F4F4F5]'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
          )}

          {/* Direct Path Entry */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadDir(pathInput);
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              disabled={!data?.parentPath || loading}
              onClick={() => data?.parentPath && loadDir(data.parentPath)}
              className="flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              Up
            </button>
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="/home/username/Photography"
              className="flex-1 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 font-mono text-xs text-[#111113] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-md border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5] whitespace-nowrap shrink-0"
            >
              Open Path
            </button>
          </form>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Directory Listing */}
          <div className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA]">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] px-3 py-2 text-xs text-[#52525B]">
              <span className="truncate font-mono">{data?.currentPath || 'Loading...'}</span>
              <span className="tabular-nums whitespace-nowrap shrink-0">
                {data?.imageCount ?? 0} images in this level
              </span>
            </div>
            <div className="max-h-56 divide-y divide-[#E4E4E7] overflow-y-auto bg-white">
              {loading ? (
                <div className="flex items-center justify-center py-8 text-xs text-[#52525B]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Reading local directory...
                </div>
              ) : data && data.directories.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#52525B]">
                  No subfolders inside this directory. You can still select this folder.
                </div>
              ) : (
                data?.directories.map((dir) => (
                  <button
                    key={dir.path}
                    type="button"
                    onClick={() => loadDir(dir.path)}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-[#111113] transition-colors hover:bg-[#F6F6F5]"
                  >
                    <Folder className="h-4 w-4 shrink-0 text-[#52525B]" />
                    <span className="truncate">{dir.name}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Optional Label */}
          <div>
            <label className="block text-xs font-medium text-[#52525B]">
              Archive Label (optional)
            </label>
            <input
              type="text"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="e.g. Personal Archive 2024–2026"
              className="mt-1 w-full rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-sm text-[#111113] focus:border-[#2563EB] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[#E4E4E7] bg-[#FAFAFA] px-6 py-3.5">
          <div className="flex items-center gap-2 text-xs text-[#52525B]">
            <FolderOpen className="h-4 w-4" />
            <span className="truncate max-w-[300px] font-mono">{pathInput}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-medium text-[#111113] hover:bg-[#F4F4F5]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={scanning || !pathInput.trim()}
              onClick={handleConfirm}
              className="flex items-center gap-1.5 rounded-md bg-[#111113] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {scanning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Indexing Folder...
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Use &amp; Index Folder
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
