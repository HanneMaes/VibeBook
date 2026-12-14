import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, BookmarkPlus, Check, X, Columns2 } from 'lucide-react';
import type { CropState, LibraryPhoto, SavedCropAlternative } from '../types/studio';
import { getOriginalUrl, getThumbUrl } from '../lib/mediaUrl';

interface CropModalProps {
  open: boolean;
  photo: LibraryPhoto | null;
  initialCrop: CropState;
  alternatives: SavedCropAlternative[];
  onClose: () => void;
  onSave: (crop: CropState, alternatives: SavedCropAlternative[]) => void;
}

const ASPECT_PRESETS: Array<{ id: string; label: string; ratio: number | null }> = [
  { id: 'free', label: 'Free', ratio: null },
  { id: 'original', label: 'Original', ratio: null },
  { id: '3:2', label: '3:2', ratio: 1.5 },
  { id: '2:3', label: '2:3', ratio: 2 / 3 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '4:5', label: '4:5', ratio: 0.8 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '3:1', label: '3:1 Pano', ratio: 3 },
];

export const CropModal: React.FC<CropModalProps> = ({
  open,
  photo,
  initialCrop,
  alternatives: initialAlts,
  onClose,
  onSave,
}) => {
  const [crop, setCrop] = useState<CropState>(initialCrop);
  const [alternatives, setAlternatives] = useState<SavedCropAlternative[]>(initialAlts);
  const [altLabel, setAltLabel] = useState('');
  const [compareMode, setCompareMode] = useState(false);
  const [compareAltId, setCompareAltId] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startX: number;
    startY: number;
    startCrop: CropState;
  } | null>(null);

  useEffect(() => {
    if (open) {
      const isUntouchedOriginal =
        initialCrop.aspectRatioPreset === 'original' &&
        initialCrop.x === 0 &&
        initialCrop.y === 0 &&
        initialCrop.width === 1 &&
        initialCrop.height === 1;
      setCrop(
        isUntouchedOriginal
          ? { ...initialCrop, aspectRatioPreset: 'free' }
          : initialCrop
      );
      setAlternatives(initialAlts);
      setCompareAltId(initialAlts[0]?.id ?? null);
    }
  }, [open, initialCrop, initialAlts]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current || !stageRef.current || !photo) return;
      const rect = stageRef.current.getBoundingClientRect();
      const dx = (e.clientX - dragRef.current.startX) / rect.width;
      const dy = (e.clientY - dragRef.current.startY) / rect.height;
      const sc = dragRef.current.startCrop;
      const preset = ASPECT_PRESETS.find((p) => p.id === sc.aspectRatioPreset);
      const lockedRatio =
        sc.aspectRatioPreset === 'original'
          ? photo.aspectRatio
          : preset?.ratio ?? null;

      if (dragRef.current.mode === 'move') {
        const nx = Math.max(0, Math.min(1 - sc.width, sc.x + dx));
        const ny = Math.max(0, Math.min(1 - sc.height, sc.y + dy));
        setCrop((prev) => ({ ...prev, x: nx, y: ny }));
        return;
      }

      let nx = sc.x;
      let ny = sc.y;
      let nw = sc.width;
      let nh = sc.height;

      if (dragRef.current.mode.includes('e')) {
        nw = Math.max(0.1, Math.min(1 - sc.x, sc.width + dx));
      }
      if (dragRef.current.mode.includes('s')) {
        nh = Math.max(0.1, Math.min(1 - sc.y, sc.height + dy));
      }
      if (dragRef.current.mode.includes('w')) {
        const right = sc.x + sc.width;
        nx = Math.max(0, Math.min(right - 0.1, sc.x + dx));
        nw = right - nx;
      }
      if (dragRef.current.mode.includes('n')) {
        const bottom = sc.y + sc.height;
        ny = Math.max(0, Math.min(bottom - 0.1, sc.y + dy));
        nh = bottom - ny;
      }

      if (lockedRatio) {
        // Maintain target aspect ratio relative to image pixel dimensions
        const desiredNormHeight = (nw * photo.aspectRatio) / lockedRatio;
        if (ny + desiredNormHeight <= 1) {
          nh = Math.max(0.1, desiredNormHeight);
        } else {
          nh = 1 - ny;
          nw = (nh * lockedRatio) / photo.aspectRatio;
        }
      }

      setCrop((prev) => ({
        ...prev,
        x: Number(nx.toFixed(4)),
        y: Number(ny.toFixed(4)),
        width: Number(Math.min(1 - nx, nw).toFixed(4)),
        height: Number(Math.min(1 - ny, nh).toFixed(4)),
      }));
    };

    const onUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [photo]);

  if (!open || !photo) return null;

  const applyPreset = (presetId: string) => {
    if (presetId === 'original') {
      setCrop({
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        aspectRatioPreset: 'original',
        rotation: 0,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
      });
      return;
    }
    if (presetId === 'free') {
      setCrop((prev) => ({ ...prev, aspectRatioPreset: 'free' }));
      return;
    }
    const preset = ASPECT_PRESETS.find((p) => p.id === presetId);
    if (!preset?.ratio) return;
    const targetRatio = preset.ratio;
    let w = 0.88;
    let h = (w * photo.aspectRatio) / targetRatio;
    if (h > 0.88) {
      h = 0.88;
      w = (h * targetRatio) / photo.aspectRatio;
    }
    setCrop((prev) => ({
      ...prev,
      aspectRatioPreset: presetId,
      width: Number(w.toFixed(4)),
      height: Number(h.toFixed(4)),
      x: Number(((1 - w) / 2).toFixed(4)),
      y: Number(((1 - h) / 2).toFixed(4)),
    }));
  };

  const handleSaveAlternative = () => {
    const label = altLabel.trim() || `Crop ${alternatives.length + 1} (${crop.aspectRatioPreset})`;
    const item: SavedCropAlternative = {
      id: `alt_${Date.now().toString(36)}`,
      label,
      createdAt: new Date().toISOString(),
      crop: { ...crop },
    };
    const next = [item, ...alternatives];
    setAlternatives(next);
    setCompareAltId(item.id);
    setAltLabel('');
  };

  const compareTarget = alternatives.find((a) => a.id === compareAltId) || null;
  const croppedPxW = Math.round(photo.width * crop.width);
  const croppedPxH = Math.round(photo.height * crop.height);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]">
      <div className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-[#27272A] bg-[#141416] text-[#F4F4F5] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#27272A] px-6 py-3.5">
          <div className="flex items-center gap-4">
            <h2 className="font-serif text-xl font-semibold text-white">
              Non-Destructive Crop &amp; Framing
            </h2>
            <span className="font-mono text-xs text-[#A1A1AA] tabular-nums">
              {photo.filename} · {croppedPxW}×{croppedPxH}px output
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCompareMode((v) => !v)}
              className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                compareMode
                  ? 'border-[#2563EB] bg-[#2563EB] text-white'
                  : 'border-[#27272A] bg-[#1C1C1F] text-[#E4E4E7] hover:bg-[#27272A]'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              Compare Alternatives ({alternatives.length})
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-2 text-[#A1A1AA] hover:bg-[#27272A] hover:text-white"
              aria-label="Close crop studio"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Workspace */}
        <div className="flex flex-1 overflow-hidden">
          {/* Main Crop Canvas */}
          <div className="flex flex-1 items-center justify-center gap-6 overflow-hidden bg-[#0C0C0E] p-8">
            <div
              ref={stageRef}
              className="relative select-none shadow-2xl"
              style={{
                aspectRatio: `${photo.width} / ${photo.height}`,
                maxHeight: '100%',
                maxWidth: compareMode && compareTarget ? '55%' : '100%',
              }}
            >
              <img
                src={getOriginalUrl(photo)}
                alt={photo.filename}
                draggable={false}
                className="h-full w-full object-contain transition-transform duration-150"
                style={{
                  transform: `rotate(${crop.rotation}deg) scale(${crop.scale})`,
                }}
              />
              {/* Darkened outside mask */}
              <div className="pointer-events-none absolute inset-0 bg-black/55" />

              {/* Active Crop Box */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragRef.current = {
                    mode: 'move',
                    startX: e.clientX,
                    startY: e.clientY,
                    startCrop: crop,
                  };
                }}
                className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0)]"
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.width * 100}%`,
                  height: `${crop.height * 100}%`,
                  backgroundImage: `url(${getOriginalUrl(photo)})`,
                  backgroundSize: `${(1 / crop.width) * 100}% ${(1 / crop.height) * 100}%`,
                  backgroundPosition: `${
                    crop.width < 1 ? (crop.x / (1 - crop.width)) * 100 : 0
                  }% ${crop.height < 1 ? (crop.y / (1 - crop.height)) * 100 : 0}%`,
                }}
              >
                {/* Rule of Thirds Grid */}
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <div key={idx} className="border border-white/25" />
                  ))}
                </div>

                {/* 4 Corner Resize Handles */}
                {(['nw', 'ne', 'sw', 'se'] as const).map((handle) => (
                  <div
                    key={handle}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragRef.current = {
                        mode: handle,
                        startX: e.clientX,
                        startY: e.clientY,
                        startCrop: crop,
                      };
                    }}
                    className={`absolute h-3.5 w-3.5 rounded-sm border border-[#111113] bg-white ${
                      handle === 'nw'
                        ? '-left-1.5 -top-1.5 cursor-nwse-resize'
                        : handle === 'ne'
                        ? '-right-1.5 -top-1.5 cursor-nesw-resize'
                        : handle === 'sw'
                        ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                        : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Side-by-side comparison preview */}
            {compareMode && (
              <div className="flex h-full w-72 shrink-0 flex-col justify-between rounded-md border border-[#27272A] bg-[#141416] p-4">
                <div>
                  <div className="text-xs font-medium text-[#A1A1AA]">
                    Compare Against Saved Crop
                  </div>
                  {compareTarget ? (
                    <div className="mt-3 space-y-2">
                      <div
                        className="relative w-full overflow-hidden rounded border border-[#27272A] bg-black"
                        style={{
                          aspectRatio: `${(photo.width * compareTarget.crop.width) / Math.max(1, photo.height * compareTarget.crop.height)}`,
                        }}
                      >
                        <img
                          src={getThumbUrl(photo)}
                          alt={compareTarget.label}
                          className="h-full w-full object-cover"
                          style={{
                            transform: `scale(${1 / Math.max(0.2, compareTarget.crop.width)})`,
                            transformOrigin: `${compareTarget.crop.x * 100}% ${compareTarget.crop.y * 100}%`,
                          }}
                        />
                      </div>
                      <div className="text-xs font-medium text-white">{compareTarget.label}</div>
                      <button
                        type="button"
                        onClick={() => setCrop(compareTarget.crop)}
                        className="w-full rounded bg-[#27272A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3F3F46]"
                      >
                        Load This Crop
                      </button>
                    </div>
                  ) : (
                    <p className="mt-4 text-xs text-[#71717A]">
                      Save a crop alternative on the right to compare compositions side by side.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Controls Sidebar */}
          <div className="flex w-80 shrink-0 flex-col justify-between border-l border-[#27272A] bg-[#18181B] p-5 overflow-y-auto">
            <div className="space-y-6">
              {/* Aspect Ratio */}
              <div>
                <div className="mb-2 text-xs font-medium text-[#A1A1AA]">Aspect Ratio</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {ASPECT_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      className={`rounded border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        crop.aspectRatioPreset === p.id
                          ? 'border-[#2563EB] bg-[#2563EB] text-white'
                          : 'border-[#27272A] bg-[#202024] text-[#E4E4E7] hover:bg-[#27272A]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Straighten & Rotation */}
              <div className="space-y-3 border-t border-[#27272A] pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#A1A1AA]">Straighten / Rotation</span>
                  <span className="font-mono text-white tabular-nums">{crop.rotation}°</span>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={0.5}
                  value={crop.rotation}
                  onChange={(e) => setCrop((p) => ({ ...p, rotation: Number(e.target.value) }))}
                  className="w-full accent-[#2563EB]"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCrop((p) => ({ ...p, rotation: p.rotation - 90 }))}
                    className="flex flex-1 items-center justify-center gap-1 rounded border border-[#27272A] bg-[#202024] py-1.5 text-xs hover:bg-[#27272A]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    -90°
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop((p) => ({ ...p, rotation: p.rotation + 90 }))}
                    className="flex flex-1 items-center justify-center gap-1 rounded border border-[#27272A] bg-[#202024] py-1.5 text-xs hover:bg-[#27272A]"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    +90°
                  </button>
                </div>
              </div>

              {/* Frame Zoom & Reset */}
              <div className="space-y-3 border-t border-[#27272A] pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#A1A1AA]">Scale Within Frame</span>
                  <span className="font-mono text-white tabular-nums">{crop.scale.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={2.5}
                  step={0.05}
                  value={crop.scale}
                  onChange={(e) => setCrop((p) => ({ ...p, scale: Number(e.target.value) }))}
                  className="w-full accent-[#2563EB]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setCrop({
                      x: 0,
                      y: 0,
                      width: 1,
                      height: 1,
                      aspectRatioPreset: 'free',
                      rotation: 0,
                      scale: 1,
                      offsetX: 0,
                      offsetY: 0,
                    })
                  }
                  className="w-full rounded border border-[#27272A] bg-[#202024] py-2 text-xs font-medium text-[#E4E4E7] hover:bg-[#27272A]"
                >
                  Reset to Original Composition
                </button>
              </div>

              {/* Alternative Crops */}
              <div className="space-y-2.5 border-t border-[#27272A] pt-4">
                <div className="text-xs font-medium text-[#A1A1AA]">
                  Alternative Crops (Project-Only)
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={altLabel}
                    onChange={(e) => setAltLabel(e.target.value)}
                    placeholder="Version label..."
                    className="flex-1 rounded border border-[#27272A] bg-[#0C0C0E] px-2.5 py-1.5 text-xs text-white focus:border-[#2563EB] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveAlternative}
                    className="flex items-center gap-1 rounded bg-[#27272A] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#3F3F46] whitespace-nowrap shrink-0"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    Save
                  </button>
                </div>

                <div className="max-h-36 space-y-1.5 overflow-y-auto">
                  {alternatives.map((alt) => (
                    <div
                      key={alt.id}
                      onClick={() => {
                        setCompareAltId(alt.id);
                        if (!compareMode) setCrop(alt.crop);
                      }}
                      className={`flex cursor-pointer items-center justify-between rounded border px-2.5 py-1.5 text-xs ${
                        compareAltId === alt.id
                          ? 'border-[#2563EB] bg-[#2563EB]/15 text-white'
                          : 'border-[#27272A] bg-[#202024] text-[#D4D4D8] hover:bg-[#27272A]'
                      }`}
                    >
                      <span className="truncate">{alt.label}</span>
                      <span className="font-mono text-[11px] text-[#A1A1AA] whitespace-nowrap">
                        {alt.crop.aspectRatioPreset}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 border-t border-[#27272A] pt-4">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-md border border-[#27272A] bg-[#202024] py-2 text-xs font-medium text-[#E4E4E7] hover:bg-[#27272A]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSave(crop, alternatives);
                  onClose();
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#2563EB] py-2 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                <Check className="h-3.5 w-3.5" />
                Apply Crop
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
