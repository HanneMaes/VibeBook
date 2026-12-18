import type { VisualStylePreset } from '../types/studio';

export const VISUAL_PRESETS: Array<{
  id: VisualStylePreset;
  label: string;
  bg: string;
  text: string;
  frameEnabled: boolean;
  frameWidthPx: number;
  frameColor: string;
  cornerRadiusPx: number;
  marginMm: number;
  gapMm: number;
}> = [
  {
    id: 'archival-white',
    label: 'Archival White',
    bg: '#FFFFFF',
    text: '#111113',
    frameEnabled: false,
    frameWidthPx: 4,
    frameColor: '#18181B',
    cornerRadiusPx: 6,
    marginMm: 18,
    gapMm: 8,
  },
  {
    id: 'warm-linen',
    label: 'Warm Linen',
    bg: '#F4F1EA',
    text: '#1C1B18',
    frameEnabled: true,
    frameWidthPx: 4,
    frameColor: '#FFFFFF',
    cornerRadiusPx: 6,
    marginMm: 20,
    gapMm: 10,
  },
  {
    id: 'dark-gallery',
    label: 'Dark Gallery',
    bg: '#121214',
    text: '#F4F4F2',
    frameEnabled: true,
    frameWidthPx: 4,
    frameColor: '#3F3F46',
    cornerRadiusPx: 6,
    marginMm: 18,
    gapMm: 8,
  },
  {
    id: 'swiss-grid',
    label: 'Swiss Grid',
    bg: '#FAFAFA',
    text: '#111113',
    frameEnabled: true,
    frameWidthPx: 4,
    frameColor: '#111113',
    cornerRadiusPx: 6,
    marginMm: 14,
    gapMm: 6,
  },
  {
    id: 'raw-bleed',
    label: 'Raw Bleed',
    bg: '#FFFFFF',
    text: '#111113',
    frameEnabled: false,
    frameWidthPx: 4,
    frameColor: '#18181B',
    cornerRadiusPx: 0,
    marginMm: 0,
    gapMm: 0,
  },
];
