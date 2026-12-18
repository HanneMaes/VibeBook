import type {
  BookProject,
  DuplicateGroup,
  EditorialStyle,
  LayoutProposal,
  LayoutSuggestion,
  LibraryDatabase,
  LibraryPhoto,
  PdfExportOptions,
  PhotoPriority,
  PrintValidationReport,
} from '../types/studio';

export interface BrowseResponse {
  currentPath: string;
  parentPath: string | null;
  directories: Array<{ name: string; path: string }>;
  imageCount: number;
  shortcuts: Array<{ label: string; path: string }>;
}

export interface ScanResponse {
  rootFolderId: string;
  scannedFiles: number;
  addedCount: number;
  reconnectedCount: number;
  missingCount: number;
  ambiguousCount: number;
  library: LibraryDatabase;
}

export interface SystemFontSummary {
  id: string;
  family: string;
  fullName: string;
  style: string;
  ext: 'ttf' | 'otf';
  source: 'uploaded' | 'system';
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) message = err.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  browseFs: async (dir?: string): Promise<BrowseResponse> => {
    const q = dir ? `?dir=${encodeURIComponent(dir)}` : '';
    return handleJson(await fetch(`/api/fs/browse${q}`));
  },

  getLibrary: async (): Promise<LibraryDatabase> => {
    return handleJson(await fetch('/api/library'));
  },

  getDuplicates: async (): Promise<{ groups: DuplicateGroup[]; totalDuplicatePhotos: number }> => {
    return handleJson(await fetch('/api/library/duplicates'));
  },

  addRootFolder: async (folderPath: string, label?: string): Promise<ScanResponse> => {
    return handleJson(
      await fetch('/api/library/roots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: folderPath, label }),
      })
    );
  },

  rescanRootFolder: async (rootId: string): Promise<ScanResponse> => {
    return handleJson(
      await fetch(`/api/library/roots/${encodeURIComponent(rootId)}/scan`, {
        method: 'POST',
      })
    );
  },

  removeRootFolder: async (rootId: string): Promise<LibraryDatabase> => {
    return handleJson(
      await fetch(`/api/library/roots/${encodeURIComponent(rootId)}`, {
        method: 'DELETE',
      })
    );
  },

  updateLibraryPhoto: async (
    photoId: string,
    patch: { favourite?: boolean; priority?: PhotoPriority; userNotes?: string }
  ): Promise<LibraryPhoto> => {
    return handleJson(
      await fetch(`/api/library/photos/${encodeURIComponent(photoId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
    );
  },

  rotateLibraryPhoto: async (
    photoId: string,
    direction: 'left' | 'right'
  ): Promise<LibraryPhoto> => {
    return handleJson(
      await fetch(`/api/library/photos/${encodeURIComponent(photoId)}/rotate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction }),
      })
    );
  },

  resolvePhotoReference: async (
    photoId: string,
    payload: { action: 'relink' | 'remove'; targetPath?: string }
  ): Promise<{ photo?: LibraryPhoto; removed?: boolean; library: LibraryDatabase }> => {
    return handleJson(
      await fetch(`/api/library/photos/${encodeURIComponent(photoId)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },

  listProjects: async (): Promise<{
    projects: BookProject[];
    defaultCss: string;
    saveDir?: string;
  }> => {
    return handleJson(await fetch('/api/projects'));
  },

  activateProject: async (
    projectId: string
  ): Promise<{ project: BookProject; library: LibraryDatabase }> => {
    return handleJson(
      await fetch(`/api/projects/${encodeURIComponent(projectId)}/activate`, {
        method: 'POST',
      })
    );
  },

  createProject: async (title: string, selectedPhotoIds: string[] = []): Promise<BookProject> => {
    return handleJson(
      await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, selectedPhotoIds }),
      })
    );
  },

  saveProject: async (project: BookProject): Promise<BookProject> => {
    return handleJson(
      await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(project),
      })
    );
  },

  deleteProject: async (projectId: string): Promise<{ deleted: boolean }> => {
    return handleJson(
      await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
        method: 'DELETE',
      })
    );
  },

  generateLayout: async (
    projectId: string,
    payload: {
      editorialStyle?: EditorialStyle;
      customDirectionNote?: string;
      targetSpreadIndices?: number[];
      applySpreads?: boolean;
      excludePhotoIds?: string[];
    }
  ): Promise<{ proposal: LayoutProposal; suggestions: LayoutSuggestion[]; project: BookProject }> => {
    return handleJson(
      await fetch(`/api/projects/${encodeURIComponent(projectId)}/generate-layout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },

  validatePrint: async (projectId: string, targetDpi = 300): Promise<PrintValidationReport> => {
    return handleJson(
      await fetch(`/api/projects/${encodeURIComponent(projectId)}/validate-print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetDpi }),
      })
    );
  },

  exportPdfBlob: async (projectId: string, options: PdfExportOptions): Promise<Blob> => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/export-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
    });
    if (!res.ok) {
      let msg = `PDF export failed (${res.status})`;
      try {
        const err = (await res.json()) as { error?: string };
        if (err.error) msg = err.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return res.blob();
  },

  listFonts: async (): Promise<{ fonts: SystemFontSummary[] }> => {
    return handleJson(await fetch('/api/fonts'));
  },

  uploadFont: async (payload: {
    family: string;
    fullName?: string;
    style?: string;
    ext?: 'ttf' | 'otf';
    base64: string;
  }): Promise<{ font: SystemFontSummary }> => {
    return handleJson(
      await fetch('/api/fonts/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },
};
