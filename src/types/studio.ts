export type PhotoOrientation = 'landscape' | 'portrait' | 'square';
export type PhotoPriority = 'standard' | 'favourite' | 'hero';
export type PhotoStatus = 'online' | 'missing' | 'ambiguous';
export type ColorTemperature = 'warm' | 'cool' | 'neutral';

export interface RootFolder {
  id: string;
  path: string;
  label: string;
  addedAt: string;
  lastScannedAt: string | null;
  photoCount?: number;
}

export interface ExifMetadata {
  dateTaken?: string;
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  focalLength?: number;
  aperture?: number;
  iso?: number;
  shutterSpeed?: string;
  orientationCode?: number;
  gps?: { lat: number; lon: number };
}

export interface CandidateMatch {
  absolutePath: string;
  relativePath: string;
  folderPath: string;
  filename: string;
  fileSize: number;
  confidence: number; // 0..100
  reason: string;
}

export interface LibraryPhoto {
  id: string;
  rootFolderId: string;
  absolutePath: string;
  relativePath: string;
  folderPath: string;
  filename: string;
  fileSize: number;
  mtimeMs: number;
  sha256Prefix: string;
  dhash: string;
  width: number;
  height: number;
  aspectRatio: number;
  orientation: PhotoOrientation;
  dominantColors: string[];
  colorTemperature: ColorTemperature;
  avgLuminance: number;
  visualBusyness?: number;
  exif: ExifMetadata;
  sortTimestamp: string;
  favourite: boolean;
  priority: PhotoPriority;
  userNotes: string;
  status: PhotoStatus;
  userRotationDeg?: 0 | 90 | 180 | 270;
  thumbVersion?: number;
  isBackgroundTexture?: boolean;
  candidateMatches?: CandidateMatch[];
}

export interface LibraryDatabase {
  version: number;
  rootFolders: RootFolder[];
  photos: Record<string, LibraryPhoto>;
}

export interface DuplicateGroup {
  id: string;
  kind: 'exact' | 'visual';
  reason: string;
  photoIds: string[];
  keepPhotoId: string;
}

export interface CropState {
  // Normalized crop rectangle within source image (0..1)
  x: number;
  y: number;
  width: number;
  height: number;
  aspectRatioPreset: string; // 'original' | 'free' | '3:2' | '4:3' | '4:5' | '1:1' | '16:9' | '2:3'
  rotation: number; // fine straightening or 90deg steps (-180..180)
  scale: number; // 1..3 inside frame
  offsetX: number; // -0.5..0.5
  offsetY: number; // -0.5..0.5
}

export interface SavedCropAlternative {
  id: string;
  label: string;
  createdAt: string;
  crop: CropState;
}

export interface ProjectPhotoOverride {
  crop: CropState;
  alternatives: SavedCropAlternative[];
  projectNote?: string;
}

export type BookOrientation = 'portrait' | 'landscape' | 'square';

export interface BookFormat {
  presetName: string;
  widthMm: number;
  heightMm: number;
  orientation: BookOrientation;
  bleedMm: number;
  safeMarginMm: number;
  defaultMarginMm: number;
}

export type EditorialStyle =
  | 'minimalist'
  | 'experimental'
  | 'editorial'
  | 'chromatic'
  | 'chronological'
  | 'spread-showcase'
  | 'custom';

export interface DesignGuidance {
  prompt: string;
  editorialStyle: EditorialStyle;
  maxPhotosPerPage: number;
  preferSinglePhotoPages: boolean;
  allowDoublePageSpreads: boolean;
  allowFullBleed: boolean;
  allowAsymmetry: boolean;
  chronologyWeight: number; // 0..100
  folderGroupingWeight: number; // 0..100
}

export type VisualStylePreset =
  | 'archival-white'
  | 'warm-linen'
  | 'dark-gallery'
  | 'swiss-grid'
  | 'raw-bleed';

export type PageDateFormat = 'long' | 'short' | 'numeric';
export type PageDateFontFamily = 'sans' | 'serif' | 'serif-italic' | 'mono';
export type PageDateBackdropMode = 'none' | 'box' | 'soft-tag';
export type PageDateFullBleedMode = 'same' | 'hide' | 'custom';
export type PageDateVerticalPosition = 'top' | 'bottom';

export interface PageDateStyle {
  format: PageDateFormat;
  verticalPosition: PageDateVerticalPosition;
  offsetVerticalMm: number;
  offsetSideMm: number;
  textColor: string;
  fontSizePt: number;
  fontFamily: PageDateFontFamily;
  customFontFamily?: string;
  customFontFileId?: string;
  uppercase: boolean;
  backdropMode: PageDateBackdropMode;
  backgroundColor: string;
  backgroundOpacity: number;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowOpacity: number;
  shadowBlurPx: number;
}

export interface PageDateSettings {
  enabled: boolean;
  format?: PageDateFormat; // legacy fallback
  offsetTopMm?: number; // legacy fallback
  offsetSideMm?: number; // legacy fallback
  standardStyle: PageDateStyle;
  fullBleedMode: PageDateFullBleedMode;
  fullBleedStyle: PageDateStyle;
}

export interface GlobalBookDesign {
  backgroundColor: string;
  textColor: string;
  frameEnabled: boolean;
  frameWidthPx: number;
  frameColor: string;
  gapMm: number;
  marginMm: number;
  cornerRadiusPx: number;
  visualStylePreset: VisualStylePreset;
  pageDate?: PageDateSettings;
}

export interface SpreadPhotoItem {
  id: string;
  photoId: string;
  // Percentage coordinates relative to the full spread container (0..100).
  // For 'spread' kind: 0..50 is left page (verso), 50..100 is right page (recto).
  // Items crossing xPct < 50 && xPct + wPct > 50 extend across the gutter!
  // For 'single-right' or 'single-left' kind: 0..100 is that single page.
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  zIndex: number;
  rotationDeg: number;
  crop: CropState;
  fullBleed?: boolean;
  fullBleedScope?: 'left-page' | 'right-page' | 'single-page' | 'spread';
  prevRect?: {
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
  };
  frameOverride?: {
    enabled?: boolean;
    widthPx?: number;
    color?: string;
    radiusPx?: number;
  };
  cssClass?: string;
  caption?: string;
  captionPosition?: 'below' | 'overlay-bottom' | 'margin';
}

export interface PageDesignOverride {
  backgroundColor?: string;
  marginMm?: number;
  gapMm?: number;
  frameEnabled?: boolean;
  frameWidthPx?: number;
  frameColor?: string;
  cornerRadiusPx?: number;
  cssClass?: string;
  guidanceNote?: string;
}

export interface BlurredBackgroundEffect {
  enabled: boolean;
  photoId: string;
  blurEnabled?: boolean; // defaults to true if omitted; false = crisp unblurred background/texture
  blurAmount: number; // 0..150 px
  noiseAmount: number; // 0..100 %
  noiseScale: number; // 0.5..4
  saturation: number; // 0..200 %
}

export interface BookSpread {
  id: string;
  index: number;
  kind: 'single-right' | 'spread' | 'single-left';
  title?: string;
  chapter?: string;
  editorialRationale?: string;
  manuallyEdited?: boolean;
  locked?: boolean;
  sourceSuggestionId?: string;
  leftPageOverrides?: PageDesignOverride;
  rightPageOverrides?: PageDesignOverride;
  spreadOverrides?: PageDesignOverride;
  blurredBackground?: BlurredBackgroundEffect;
  items: SpreadPhotoItem[];
}

export type HighlightCategory =
  | 'double-page-spread'
  | 'full-bleed-double'
  | 'full-bleed-single'
  | 'panoramic-crop'
  | 'blurred-background'
  | 'texture-background'
  | 'tinted-background'
  | 'colored-border'
  | 'color-relationships'
  | 'contrasting'
  | 'asymmetrical'
  | 'collage'
  | 'experimental';

export interface LayoutSuggestion {
  id: string;
  category: HighlightCategory;
  textureHarmony?: 'similar' | 'contrasting';
  title: string;
  reason: string;
  score: number; // 0..100 quality/fit score
  anchorFolder?: string;
  anchorTimestamp?: string;
  spread: BookSpread;
}

export interface LayoutProposal {
  id: string;
  name: string;
  editorialStyle: EditorialStyle;
  summary: string;
  pacingNotes: string;
  createdAt: string;
  spreads: BookSpread[];
}

export interface SpreadGroup {
  id: string;
  name?: string;
  photoIds: string[];
  createdAt: string;
}

export interface BookProject {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  autosavePath?: string;
  selectedPhotoIds: string[];
  spreadGroups?: SpreadGroup[];
  photoOverrides: Record<string, ProjectPhotoOverride>;
  format: BookFormat;
  designGuidance: DesignGuidance;
  globalDesign: GlobalBookDesign;
  customCss: string;
  spreads: BookSpread[];
  proposals: LayoutProposal[];
  suggestions?: LayoutSuggestion[];
}

export interface PrintValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  spreadIndex?: number;
  pageNumber?: number;
  itemId?: string;
  photoId?: string;
  code: string;
  message: string;
  detail: string;
}

export interface PrintValidationReport {
  validForPrint: boolean;
  totalPages: number;
  totalSpreads: number;
  effectiveDpiMin: number;
  issues: PrintValidationIssue[];
}

export interface PdfExportOptions {
  mode: 'single-pages' | 'facing-spreads' | 'booklet-imposition';
  includeCropMarks: boolean;
  includeBleed: boolean;
  targetDpi: number; // e.g., 300
  jpegQuality: number; // 80..98
}
