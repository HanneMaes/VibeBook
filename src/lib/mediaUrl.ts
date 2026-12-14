import type { LibraryPhoto } from '../types/studio';

export function getThumbUrl(photo: LibraryPhoto | undefined, fallbackId?: string): string {
  const id = photo?.id || fallbackId || '';
  if (!id) return '';
  const v = photo?.thumbVersion;
  return v ? `/api/media/thumb/${id}?v=${v}` : `/api/media/thumb/${id}`;
}

export function getOriginalUrl(photo: LibraryPhoto | undefined, fallbackId?: string): string {
  const id = photo?.id || fallbackId || '';
  if (!id) return '';
  const v = photo?.thumbVersion;
  return v ? `/api/media/original/${id}?v=${v}` : `/api/media/original/${id}`;
}
