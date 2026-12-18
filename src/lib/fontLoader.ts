const loadedFontIds = new Set<string>();
const pendingFontLoads = new Map<string, Promise<void>>();

export async function ensureCustomFontLoaded(
  fontFileId: string | undefined,
  fontFamily: string | undefined
): Promise<void> {
  if (!fontFileId || !fontFamily || typeof document === 'undefined' || typeof FontFace === 'undefined') {
    return;
  }
  const cacheKey = `${fontFileId}::${fontFamily}`;
  if (loadedFontIds.has(cacheKey)) return;
  const existing = pendingFontLoads.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const url = `/api/fonts/file/${encodeURIComponent(fontFileId)}`;
      const face = new FontFace(fontFamily, `url(${url})`);
      const loaded = await face.load();
      document.fonts.add(loaded);
      loadedFontIds.add(cacheKey);
    } catch {
      // Fallback safely to OS-installed CSS font or system serif
    } finally {
      pendingFontLoads.delete(cacheKey);
    }
  })();

  pendingFontLoads.set(cacheKey, promise);
  return promise;
}
