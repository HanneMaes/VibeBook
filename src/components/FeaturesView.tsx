import React from 'react';
import { ArrowRight } from 'lucide-react';

type WorkspaceTab = 'archive' | 'sequence' | 'studio' | 'print';

interface FeaturesViewProps {
  onNavigate: (tab: WorkspaceTab) => void;
}

interface FeatureChapter {
  index: string;
  title: string;
  workspaceLabel: string;
  targetTab: WorkspaceTab;
  summary: string;
  capabilities: string[];
}

const FEATURE_CHAPTERS: FeatureChapter[] = [
  {
    index: '01.',
    title: 'Direct Local Archive & Folder Indexing',
    workspaceLabel: 'Open Archive',
    targetTab: 'archive',
    summary:
      'Point VibeBook straight to existing photography directories on your Linux machine without copying, importing, or altering original image files.',
    capabilities: [
      'Recursive folder & nested subfolder scanning preserving your directory hierarchy',
      'Direct disk streaming for full-resolution previews and cached thumbnail generation',
      'Automatic EXIF metadata extraction (camera, lens, focal length, aperture, ISO, capture date)',
      'Dominant 5-colour palette, colour temperature, and luminance analysis per photograph',
      'Smart relocation via SHA-256 fingerprints and perceptual hashing with manual confirmation for ambiguous moves',
    ],
  },
  {
    index: '02.',
    title: 'Library Priorities Separated from Book Projects',
    workspaceLabel: 'Open Archive',
    targetTab: 'archive',
    summary:
      'Reusable photograph-level preferences stay attached to your library across projects, while book selections, crops, and spreads remain isolated per book.',
    capabilities: [
      'Dedicated Spread, Favourite (Star), and Include-in-Book buttons directly on every photo card',
      'Persistent Standard, Favourite (solo page), and Spreads (2-page spread) priority markers reusable across every book',
      'Reusable photograph-level editorial notes stored independently from project files',
      'Auto-saves every edit into a portable <book-name>-vibebook.json file in your Downloads folder (plus one-click Save File download)',
      'Non-destructive 90° left/right rotation and automatic EXIF upright orientation correction',
      'Filter by folder, favourites, spreads, book inclusion, or unresolved file paths',
      'Sort by folder + chronology, chronological timestamp, luminance, or aspect ratio',
    ],
  },
  {
    index: '03.',
    title: 'Non-Destructive Creative Cropping & Comparison',
    workspaceLabel: 'Open Archive',
    targetTab: 'archive',
    summary:
      'Experiment freely with framing, aspect ratios, straightening, and alternative compositions without ever touching the source photograph on disk.',
    capabilities: [
      'Free aspect-ratio crop handles by default plus Original, 3:2, 2:3, 4:3, 4:5, 1:1, 16:9, and 3:1 Pano presets',
      'Fine rotation straightening (-45° to +45°), ±90° turns, and frame scale controls',
      'Save named crop alternatives per project and compare them side by side',
      'One-click reset to the original composition at any time',
    ],
  },
  {
    index: '04.',
    title: 'Chronological Sequencing & Curated Layout Highlights',
    workspaceLabel: 'Open Layout & Sequence',
    targetTab: 'sequence',
    summary:
      'Compose your book chronologically while keeping folders separated, then pick only the strongest creative spread suggestions to include.',
    capabilities: [
      'Custom book dimensions in millimetres plus 20 classical European Portrait, Landscape, and Square photobook presets (A5, Quarto, A4, A3, Folio, Coffee Table, and Square editions)',
      'Strict folder separation ordered chronologically, mixing multi-photo spreads with Favourites on solo pages and Spreads across 2 pages (zero blank facing pages)',
      'Large curated previews across Full-Bleed Double Pages, Full-Bleed Single Pages, 2-Page Spreads, Extreme Panoramic Crops, Experimental, Asymmetrical, Colour Relationships, Contrasting Pictures, and Multi-Photo Collages',
      'Select only the highlighted suggestions you love to include in your final book',
    ],
  },
  {
    index: '05.',
    title: 'Scrollable Spread & Page Studio',
    workspaceLabel: 'Open Book Studio',
    targetTab: 'studio',
    summary:
      'Scroll smoothly through every page of your book and drag photographs across pages, between spreads, or onto new 2-page spreads.',
    capabilities: [
      'Continuous scrollable canvas showing every spread and page in your book',
      'Drag photographs between existing spreads, from the filmstrip, or between spreads to insert new 2-page spreads',
      'Aspect-ratio-locked scaling, repositioning, rotation, duplication, and reversible 1-page or 2-page full-bleed toggles',
      'Book-wide visual style presets (Archival White, Warm Linen, Dark Gallery, Swiss Grid, Raw Bleed)',
      'Global background, frame thickness/colour, margin, and gap controls overridable per page or photograph',
    ],
  },
  {
    index: '06.',
    title: 'Scoped CSS Design Customisation',
    workspaceLabel: 'Open Book Studio',
    targetTab: 'studio',
    summary:
      'Write CSS directly inside the studio to style spreads, pages, frames, captions, and reusable editorial classes with live preview.',
    capabilities: [
      'Live monospace CSS editor scoped safely to the book canvas without affecting studio controls',
      'Synchronised CSS custom properties (--book-bg, --book-text, --book-margin, --book-gap, --frame-color, --frame-width)',
      'Built-in reusable editorial classes (.page-dark, .page-linen, .frame-gallery, .frame-hairline, .photo-monochrome)',
      'Assign custom classes globally to spreads, individual pages, or single photographs',
      'Custom stylesheets saved per project with one-click reset to default styles',
    ],
  },
  {
    index: '07.',
    title: 'Print Preflight Validation & High-Resolution PDF Export',
    workspaceLabel: 'Open Print & PDF',
    targetTab: 'print',
    summary:
      'Validate resolution, trim boundaries, bleed margins, and gutter crossings before exporting press-ready PDFs directly from original files.',
    capabilities: [
      'Automated preflight checks for effective DPI (< 150 critical error, < 240 warning), offline files, safe margins, and gutter slivers',
      'Clickable diagnostics that jump straight to the affected spread in Book Studio',
      'Interactive trim, bleed, and crop-mark proof preview',
      'Export modes: Single Pages Sequential (splitting cross-gutter images accurately), Facing Spreads 2-Up, and Saddle-Stitch Booklet Imposition',
      'Configurable 150 / 300 / 350 DPI output, JPEG quality, bleed inclusion, and hairline corner crop marks',
    ],
  },
  {
    index: '08.',
    title: 'What Is Saved in *-vibebook.json',
    workspaceLabel: 'Open Archive',
    targetTab: 'archive',
    summary:
      'Every book autosaves as one portable *-vibebook.json file in your system Downloads folder (respecting Linux XDG_DOWNLOAD_DIR) and can be downloaded anytime via Save File.',
    capabilities: [
      'Book details & format: title, subtitle, author, page dimensions in millimetres, bleed, safe margins, and global visual style presets',
      'Spreads, pages & styling: full page sequence, photo coordinates and sizes, frame thickness/colour overrides, page background colours, blurred background sliders (blur, noise amount/scale, saturation), locks, captions, custom CSS, and saved layout suggestions',
      'Non-destructive photo edits: per-book crop rectangles, saved crop alternatives, manual 90° left/right rotations, and book inclusion selections',
      'Photo archive snapshot: source folder paths, file paths/names, pixel dimensions, EXIF telemetry, extracted 5-colour palettes, favourite/Spread priority markings, and notes',
      'Zero image duplication: raw/JPEG photographs are never embedded in the JSON—your original files stay untouched on disk and are linked by path and SHA-256 fingerprint',
    ],
  },
];

export const FeaturesView: React.FC<FeaturesViewProps> = ({ onNavigate }) => {
  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F5]">
      <div className="mx-auto max-w-5xl px-8 py-12">
        {/* Hero / Header Section */}
        <div className="border-b border-[#E4E4E7] pb-10">
          <div className="text-xs font-medium text-[#52525B]">
            VibeBook Studio Overview · Local-First Editorial Photobook System
          </div>
          <h1 className="mt-3 max-w-3xl font-serif text-4xl font-semibold tracking-tight text-[#111113] [text-wrap:balance] sm:text-5xl">
            Every tool required to turn personal photograph archives into print-ready books.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#52525B]">
            VibeBook combines direct filesystem indexing, non-destructive cropping, deterministic
            editorial sequencing, visual spread composition, live scoped CSS styling, and preflighted
            PDF printing on your own computer.
          </p>

          <div className="mt-8 grid grid-cols-2 gap-6 border-t border-[#E4E4E7] pt-6 sm:grid-cols-4">
            <div>
              <div className="font-serif text-2xl font-semibold text-[#111113] tabular-nums">
                Zero Copies
              </div>
              <div className="mt-0.5 text-xs text-[#52525B]">Reads original files in place</div>
            </div>
            <div>
              <div className="font-serif text-2xl font-semibold text-[#111113] tabular-nums">
                8 Highlights
              </div>
              <div className="mt-0.5 text-xs text-[#52525B]">Curated spreads &amp; full bleeds</div>
            </div>
            <div>
              <div className="font-serif text-2xl font-semibold text-[#111113] tabular-nums">
                Scoped CSS
              </div>
              <div className="mt-0.5 text-xs text-[#52525B]">Direct stylesheet &amp; class control</div>
            </div>
            <div>
              <div className="font-serif text-2xl font-semibold text-[#111113] tabular-nums">
                350 DPI PDF
              </div>
              <div className="mt-0.5 text-xs text-[#52525B]">Bleed, crop marks &amp; imposition</div>
            </div>
          </div>
        </div>

        {/* Feature Chapters */}
        <div className="divide-y divide-[#E4E4E7]">
          {FEATURE_CHAPTERS.map((chapter) => (
            <section
              key={chapter.index}
              className="grid grid-cols-1 gap-8 py-10 md:grid-cols-12"
            >
              <div className="md:col-span-5">
                <div className="font-mono text-xs font-medium text-[#2563EB] tabular-nums">
                  {chapter.index}
                </div>
                <h2 className="mt-1.5 font-serif text-2xl font-semibold tracking-tight text-[#111113] [text-wrap:balance]">
                  {chapter.title}
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-[#52525B]">
                  {chapter.summary}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate(chapter.targetTab)}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-medium text-[#111113] transition-colors hover:border-[#111113] hover:bg-[#111113] hover:text-white whitespace-nowrap shrink-0"
                >
                  <span>{chapter.workspaceLabel}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="md:col-span-7">
                <ul className="space-y-3 pt-1">
                  {chapter.capabilities.map((cap) => (
                    <li
                      key={cap}
                      className="border-b border-[#E4E4E7] pb-3 text-sm leading-relaxed text-[#111113] last:border-b-0"
                    >
                      {cap}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
