import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { AppLanguage, I18nService } from '../../core/i18n/i18n.service';
import { IconComponent, IconName } from '../icon/icon.component';

export interface HelpShortcutItem {
  keys: string;
  label: string;
}

export interface HelpFeatureCard {
  title: string;
  summary: string;
  details: string[];
  shortcuts?: HelpShortcutItem[];
}

export interface HelpSection {
  id: string;
  number: string;
  title: string;
  shortTitle: string;
  icon: IconName;
  intro: string;
  cards: HelpFeatureCard[];
  workflowTitle: string;
  workflowSteps: string[];
  tips: string[];
}

interface FilteredSectionResult {
  section: HelpSection;
  cards: HelpFeatureCard[];
  matchesIntroOrWorkflow: boolean;
  matchCount: number;
}

interface HelpUiStrings {
  badge: string;
  dialogTitle: string;
  searchPlaceholder: string;
  searchAria: string;
  clearSearch: string;
  topicsAria: string;
  matchesSummary: (matches: number, topics: number) => string;
  viewAll: string;
  noResultsTitle: (query: string) => string;
  noResultsPrefix: string;
  noResultsOr: string;
  resetSearch: string;
  openFullTopic: string;
  topicCounter: (num: string, total: number) => string;
  workflowLabel: string;
  tipsLabel: string;
  footerEsc: string;
  footerF1: string;
  prevBtn: string;
  nextBtn: string;
}

const UI_STRINGS: Record<AppLanguage, HelpUiStrings> = {
  en: {
    badge: 'MANUAL',
    dialogTitle: 'User Guide — Spritarium Studio',
    searchPlaceholder: 'Search tools, shortcuts, workflows...',
    searchAria: 'Search the user guide',
    clearSearch: 'Clear search',
    topicsAria: 'Guide topics',
    matchesSummary: (m, t) => `${m} matches across ${t} topics`,
    viewAll: 'View all',
    noResultsTitle: (q) => `No results for "${q}"`,
    noResultsPrefix: 'Try terms like',
    noResultsOr: 'or',
    resetSearch: 'Reset search',
    openFullTopic: 'Open full topic →',
    topicCounter: (num, total) => `Topic ${num} of ${total}`,
    workflowLabel: 'PRACTICAL WORKFLOW',
    tipsLabel: 'PRO TIPS',
    footerEsc: 'to close',
    footerF1: 'to open this guide',
    prevBtn: '← Previous',
    nextBtn: 'Next →',
  },
  es: {
    badge: 'MANUAL',
    dialogTitle: 'Guía de Usuario — Spritarium Studio',
    searchPlaceholder: 'Buscar herramientas, atajos, flujos...',
    searchAria: 'Buscar en la guía de usuario',
    clearSearch: 'Limpiar búsqueda',
    topicsAria: 'Temas de la guía',
    matchesSummary: (m, t) => `${m} coincidencias en ${t} temas`,
    viewAll: 'Ver todo',
    noResultsTitle: (q) => `Sin resultados para «${q}»`,
    noResultsPrefix: 'Prueba con términos como',
    noResultsOr: 'o',
    resetSearch: 'Restablecer búsqueda',
    openFullTopic: 'Abrir tema completo →',
    topicCounter: (num, total) => `Tema ${num} de ${total}`,
    workflowLabel: 'FLUJO PRÁCTICO',
    tipsLabel: 'CONSEJOS PRO',
    footerEsc: 'para cerrar',
    footerF1: 'para abrir esta guía',
    prevBtn: '← Anterior',
    nextBtn: 'Siguiente →',
  },
};

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const EN_HELP_SECTIONS: readonly HelpSection[] = [
  {
    id: 'getting-started',
    number: '01',
    title: 'Getting Started & Workspace Flow',
    shortTitle: 'Getting Started',
    icon: 'filePlus',
    intro:
      'Spritarium is a game-focused Pixel Art & Sprite Animation Studio. From the Welcome screen you can create custom canvases, reopen recent projects, recover autosaved sessions, or inspect the built-in starter project with animations, components, and hitboxes.',
    cards: [
      {
        title: 'Projects, Saving & Welcome Screen',
        summary: 'Safe control over .spritarium.json projects with explicit unsaved-change protection.',
        details: [
          'Create a blank canvas with custom dimensions or open the demo project (Heroe_Slime) to explore animated components, tags, and gameplay metadata.',
          'Recent Projects formats parent directories with ~ shorthand and stores local snapshots so drafts reopen quickly.',
          'Closing or switching away from an unsaved project always prompts you to save, discard, or cancel.',
        ],
        shortcuts: [
          { keys: 'Ctrl + S', label: 'Save project' },
          { keys: 'Ctrl + Shift + S', label: 'Save as...' },
          { keys: 'F1', label: 'Open User Guide' },
        ],
      },
      {
        title: 'Settings & Language Switching',
        summary: 'Instant live switching between English (default) and Spanish plus workspace defaults.',
        details: [
          'Open Settings from the File/Edit menu or press Ctrl+, to switch the studio language between English and Español immediately without restarting.',
          'Configure workspace defaults including Pixel-Perfect strokes, pixel grid, metadata overlay visibility, color mode, tiled mode, and panel layout reset.',
        ],
        shortcuts: [{ keys: 'Ctrl + ,', label: 'Open Settings' }],
      },
      {
        title: 'Autosave & Crash Recovery',
        summary: 'Background snapshots safeguard your work against unexpected exits.',
        details: [
          'Spritarium debounces edits and saves recovery snapshots to IndexedDB (with automatic localStorage fallback).',
          'If an unsaved session exists when you relaunch, a prominent Recovery banner/card lets you restore or discard it with one click.',
          'Saving to disk or returning to Welcome cleanly clears the temporary recovery snapshot.',
        ],
      },
      {
        title: 'Resizable & Collapsible Workspace',
        summary: 'Adapt panels, timeline height, and canvas zoom to any screen size.',
        details: [
          'Drag the vertical splitter beside the Right Dock and the horizontal splitter above the Timeline to resize panels freely, or collapse either dock for maximum canvas focus.',
          'Use smooth zoom (+, -, 0, mouse wheel), crisp 1px grid lines, and temporary Pan with Spacebar.',
        ],
        shortcuts: [
          { keys: '+ / - / 0', label: 'Zoom in / out / fit' },
          { keys: 'H / Space', label: 'Pan canvas' },
        ],
      },
    ],
    workflowTitle: 'Recommended flow for a new sprite',
    workflowSteps: [
      'Create a new canvas (e.g. 32×32 or 64×64) and pick a palette preset or import one from Lospec.',
      'Block in your silhouette on a base layer, then add shading and details on clipped layers or groups.',
      'Save as .spritarium.json early to anchor its disk path and keep recent history tidy.',
    ],
    tips: [
      'Hold Spacebar with any tool active to pan the canvas without losing your current brush.',
      'You can reset custom dock widths and collapsed states anytime from Settings (Ctrl+,).',
    ],
  },
  {
    id: 'canvas-drawing',
    number: '02',
    title: 'Canvas & Drawing Tools',
    shortTitle: 'Canvas & Drawing',
    icon: 'pencil',
    intro:
      'Every drawing tool in Spritarium works strictly pixel-by-pixel with zero unwanted anti-aliasing. Combine Pixel-Perfect strokes, contiguous/global fills, live symmetry, and seamless Tiled wrap mode.',
    cards: [
      {
        title: 'Pixel-Perfect Pencil & Eraser',
        summary: 'Crisp 1px or circular strokes with automatic L-corner cleanup.',
        details: [
          'Pixel-Perfect mode removes stray L-shaped doubled pixels on freehand diagonals and curves.',
          'Adjust brush size in the top contextual bar and swap primary/secondary colors anytime with X.',
          'The Eraser respects active layer locking and Alpha Lock just like the Pencil.',
        ],
        shortcuts: [
          { keys: 'B', label: 'Pencil' },
          { keys: 'E', label: 'Eraser' },
          { keys: 'X', label: 'Swap primary / secondary' },
        ],
      },
      {
        title: 'Paint Bucket (Contiguous & Global) and Eyedropper',
        summary: 'Flood-fill enclosed shapes or replace a color across the entire layer.',
        details: [
          'Contiguous mode fills the connected region matching the clicked pixel.',
          'Global mode replaces every matching pixel across the entire active layer while honoring Alpha Lock.',
          'Pick colors with Eyedropper (I) or Alt+click directly from any drawing tool.',
        ],
        shortcuts: [
          { keys: 'G', label: 'Paint Bucket' },
          { keys: 'I / Alt + click', label: 'Quick Eyedropper' },
        ],
      },
      {
        title: 'Pixel-Perfect Shapes',
        summary: 'Clean Bresenham lines, rectangles, and ellipses with live preview.',
        details: [
          'Draw straight lines (L), rectangles (R), and ellipses (O) with exact pixel previews before releasing.',
          'Switch between outline and filled shapes from the top option bar.',
        ],
        shortcuts: [
          { keys: 'L', label: 'Line' },
          { keys: 'R / O', label: 'Rectangle / Ellipse' },
        ],
      },
      {
        title: 'X/Y Symmetry & Seamless Tiled Mode',
        summary: 'Create symmetrical characters and wrap-around tilesets effortlessly.',
        details: [
          'Enable Mirror X, Mirror Y, or both to mirror strokes live across the canvas axes.',
          'Set Tiled Mode to X, Y, or Both: neighbor tile previews appear around your canvas and strokes crossing any edge wrap seamlessly to the opposite side.',
        ],
      },
    ],
    workflowTitle: 'How to paint a seamless tile in seconds',
    workflowSteps: [
      'Enable Tiled Mode = Tile XY in the top bar or View menu.',
      'Paint freely across canvas borders—pixels automatically wrap onto the opposite edge.',
      'Inspect the surrounding tiled preview to eliminate obvious seams and refine with Dithering.',
    ],
    tips: [
      'Global Bucket Fill is the fastest way to swap an outline or shadow color on a single layer.',
      'Combine Mirror X with Pixel-Perfect Pencil to draft armor, faces, and icons in half the time.',
    ],
  },
  {
    id: 'brushes-transforms',
    number: '03',
    title: 'Artistic Brushes & RotSprite Transforms',
    shortTitle: 'Brushes & RotSprite',
    icon: 'sparkles',
    intro:
      'Go beyond solid fills with dedicated Pixel Art tools: ordered dithering brushes, palette-aware shading, custom stamps captured from selections, and clean RotSprite rotation.',
    cards: [
      {
        title: 'Dither Brush (Bayer & Checker)',
        summary: 'Blend primary and secondary colors using classic ordered matrices.',
        details: [
          'Switch between Bayer 2×2, Bayer 4×4, and Checker patterns to create textured retro gradients.',
          'Patterns lock to canvas coordinates so overlapping strokes align seamlessly without seams.',
          'Fully compatible with Alpha Lock and Tiled wrap mode.',
        ],
        shortcuts: [{ keys: 'D', label: 'Dither Brush' }],
      },
      {
        title: 'Shading Brush (Lighten & Darken)',
        summary: 'Sculpt volume by stepping along your active palette luminance ramp.',
        details: [
          'Choose Lighten or Darken mode to highlight or shade existing pixels cleanly.',
          'When a pixel matches a palette color, Shading advances to the next brighter/darker swatch; otherwise it applies a subtle hue-shifted fallback.',
          'Per-stroke tracking prevents double-shading the same pixel during a single drag.',
        ],
        shortcuts: [{ keys: 'S', label: 'Shading Brush' }],
      },
      {
        title: 'Custom Brush (Stamp)',
        summary: 'Turn any selection into a reusable pixel stamp.',
        details: [
          'Select foliage, cracks, bricks, or sparkles and click Capture Brush to store it as your active Custom Brush.',
          'Paint strokes with original pixel transparency preserved, honoring Alpha Lock and Tiled mode.',
        ],
        shortcuts: [{ keys: 'U', label: 'Custom Brush' }],
      },
      {
        title: 'RotSprite Rotation',
        summary: 'Rotate selections at arbitrary angles while preserving sharp silhouettes.',
        details: [
          'Uses exact lossless fast paths for 0°, 90°, 180°, and 270° rotations.',
          'For intermediate angles, RotSprite upscales via EPX/Scale2x, rotates via nearest-neighbor, and downsamples cleanly—avoiding blurry edges.',
        ],
      },
    ],
    workflowTitle: 'Fast pixel shading with Shading + Dithering',
    workflowSteps: [
      'Block flat base colors and enable Alpha Lock on your layer.',
      'Carve lighting volumes with the Shading Brush in Darken and Lighten modes.',
      'Soften large transitions using the Dither Brush (Bayer 2×2 or Checker) with adjacent ramp colors.',
    ],
    tips: [
      'Generate a Hue-Shifted Ramp in the palette first so Shading Brush steps through vibrant warm/cool tones automatically.',
      'Use RotSprite for swinging swords or rotating props, then polish just a few pixels along the outline.',
    ],
  },
  {
    id: 'selections-history',
    number: '04',
    title: 'Selections & Visual History',
    shortTitle: 'Selections & History',
    icon: 'select',
    intro:
      'Isolate rectangular or freeform pixel regions to move, duplicate, transform, or promote into reusable components—and jump directly to any point in your 100-step visual undo history.',
    cards: [
      {
        title: 'Rectangle, Polygon Lasso & Magic Wand',
        summary: 'Three accurate pixel-mask selection tools.',
        details: [
          'Rect Select (M): drag a bounding rectangle or reposition component instances.',
          'Polygon Lasso (Q): trace irregular or diagonal silhouettes and rasterize an exact pixel mask.',
          'Magic Wand (W): select matching color regions in Contiguous (connected island) or Global (layer-wide) mode.',
        ],
        shortcuts: [
          { keys: 'M', label: 'Rect Select' },
          { keys: 'Q', label: 'Polygon Lasso' },
          { keys: 'W', label: 'Magic Wand' },
        ],
      },
      {
        title: 'Floating Selection & Transform Bar',
        summary: 'Move, flip, copy, paste, or RotSprite-rotate before committing pixels.',
        details: [
          'Drag inside any active selection to lift a floating pixel buffer without damaging underlying pixels until committed.',
          'Use the floating Transform bar to rotate with RotSprite presets (-90° to +90° or custom angle), flip H/V, or capture a Custom Brush.',
          'Press Esc to commit and clear the selection cleanly.',
        ],
        shortcuts: [
          { keys: 'Ctrl + C / V', label: 'Copy / Paste' },
          { keys: 'Del', label: 'Delete selection' },
          { keys: 'Esc', label: 'Commit / Deselect' },
        ],
      },
      {
        title: 'Visual Undo / Redo History (100 Steps)',
        summary: 'Inspect labeled actions and jump straight to any snapshot.',
        details: [
          'Open the History tab in the Right Dock to see every labeled action with its timestamp and current marker.',
          'Click any step to travel directly backward or forward without pressing Ctrl+Z repeatedly.',
          'The clean saved state tracks with the history stack so undoing back to your last save clears the unsaved indicator.',
        ],
        shortcuts: [
          { keys: 'Ctrl + Z', label: 'Undo' },
          { keys: 'Ctrl + Y', label: 'Redo' },
        ],
      },
    ],
    workflowTitle: 'Reposing limbs across animation frames',
    workflowSteps: [
      'Isolate a limb or weapon with Polygon Lasso (Q) or Magic Wand (W).',
      'Copy with Ctrl+C, step to the next frame (.), and paste with Ctrl+V.',
      'Nudge or RotSprite-rotate the floating selection and press Esc to commit.',
    ],
    tips: [
      'Promote any masked selection straight into a reusable Component Master or Custom Brush.',
      'Check the History tab before branching a bold experiment so you always know your return point.',
    ],
  },
  {
    id: 'layers-composition',
    number: '05',
    title: 'Layers & Advanced Composition',
    shortTitle: 'Layers & Blending',
    icon: 'layers',
    intro:
      'Build complex sprites non-destructively with drag-and-drop reordering, collapsible layer groups, Alpha Lock, 7 W3C blend modes, and alpha clipping masks.',
    cards: [
      {
        title: 'Layer Stack, Drag & Drop & Alpha Lock',
        summary: 'Full control over visibility, locking, opacity, and pixel boundaries.',
        details: [
          'Add, duplicate, rename, merge down, delete, and drag-and-drop layers to reorder depth across all frames.',
          'Enable Alpha Lock to paint shading or patterns strictly inside already-opaque pixels.',
        ],
      },
      {
        title: 'Layer Groups / Folders',
        summary: 'Nest related parts (Head, Weapon, FX) and control them together.',
        details: [
          'Create group layers and assign child layers inside them; collapse groups to keep long layer stacks tidy.',
          'Group visibility hides all descendants and group opacity multiplies cleanly with child layer opacity.',
        ],
      },
      {
        title: '7 Blend Modes',
        summary: 'Rich shadows, glow, and color grading without altering base pixels.',
        details: [
          'Normal: standard alpha compositing.',
          'Multiply & Darken: natural cool cast shadows and ambient occlusion.',
          'Screen, Add & Lighten: glowing magic, fire, lasers, and specular rims.',
          'Overlay: contrast boost and atmospheric tinting.',
        ],
      },
      {
        title: 'Clipping Masks & Metadata Layers',
        summary: 'Clip paint automatically to the layer directly underneath.',
        details: [
          'Toggle Clipping Mask on any layer to restrict its output to the alpha silhouette of the nearest non-clipping pixel layer below it in the same group.',
          'Metadata layers organize game collision data without affecting exported pixel art.',
        ],
      },
    ],
    workflowTitle: 'Non-destructive lighting with Clipping Mask + Multiply',
    workflowSteps: [
      'Paint your character silhouette on a base pixel layer.',
      'Add a new layer directly above, toggle Clipping Mask, and set Blend Mode to Multiply at 40% opacity.',
      'Paint cool blue-violet shadows freely—they stay strictly clipped to the silhouette below.',
    ],
    tips: [
      'Place glowing particles in a dedicated group with Add blend mode so you can toggle all FX with one click.',
      'Drag layers directly in the Right Dock list to reorder stack priority quickly.',
    ],
  },
  {
    id: 'animation-timeline',
    number: '06',
    title: 'Animation & Advanced Timeline',
    shortTitle: 'Animation & Timeline',
    icon: 'play',
    intro:
      'Each animation clip (Idle, Walk, Jump, Attack) holds its own independent list of frames while sharing project layers, palette, and components. Use onion skinning, thumbnails, drag-and-drop reordering, linked cels, and batch range actions.',
    cards: [
      {
        title: 'Animation Clips Strip & Per-Animation Playback',
        summary: 'Switch, create, edit, duplicate, delete, or drag-reorder animations cleanly.',
        details: [
          'Every animation starts at Frame 1 with its own name, color, and playback mode (Forward, Ping-Pong, or Reverse).',
          'Double-click any animation tab (or click its edit button) to rename it, change its color, or adjust its playback mode.',
          'Use the batch bar to copy or move selected frames from one animation to another.',
        ],
      },
      {
        title: 'Layers × Frames Matrix, Thumbnails & FPS',
        summary: 'Click any cel to focus both layer and frame, or drag headers to reorder.',
        details: [
          'Toggle Thumbnails to preview pixelated frame artwork directly in each column header.',
          'Drag frame column headers left or right to reorder frames inside the active animation.',
          'Edit per-frame duration in milliseconds, inspect approximate FPS, or apply one duration to all frames in the active animation.',
        ],
        shortcuts: [
          { keys: 'Enter', label: 'Play / Pause' },
          { keys: ', / .', label: 'Previous / Next frame' },
        ],
      },
      {
        title: 'Onion Skinning',
        summary: 'Track motion arcs within the active animation.',
        details: [
          'Configure previous/next onion skin frame counts, opacity, front/behind layering, and loop wrap.',
        ],
      },
      {
        title: 'Linked Cels',
        summary: 'Share one live pixel buffer across multiple frames.',
        details: [
          'Select a range of frames (Shift+click headers) and click Link Cels so edits on any linked cel automatically sync to every frame in that link group.',
          'Linked cels display a color-coded chain-link badge in the matrix; click Unlink Cel anytime to branch a unique variation.',
        ],
      },
      {
        title: 'Range Selection & Batch Actions',
        summary: 'Transform multi-frame sequences in a single click.',
        details: [
          'Shift+click frame headers to select a contiguous frame range, or toggle the Batch Actions bar.',
          'Reverse frame order, scale timing (0.5×, 1.5×, 2×), duplicate ranges, or clear cels across the selected range.',
        ],
      },
    ],
    workflowTitle: 'Building a multi-state character sheet',
    workflowSteps: [
      'Create Animation Tags for Idle, Walk, and Attack so each loop stays cleanly bounded.',
      'Link static background or torso cels across frames to avoid redundant repainting.',
      'Enable Onion Skin, refine keyframe timings, and use Reverse Frames on duplicated breathing cycles.',
    ],
    tips: [
      'Right-click any cel in the matrix to clear its pixels immediately.',
      'Hold Shift and click two frame headers to unlock Link Cels, Reverse, and Timing Scale in the batch bar.',
    ],
  },
  {
    id: 'components-library',
    number: '07',
    title: 'Reusable & Animated Components + Global Library',
    shortTitle: 'Components & Library',
    icon: 'component',
    intro:
      'Turn weapons, props, effects, and modular body parts into live Reusable Components—including multi-frame animated masters—and share them across projects via the persistent Global Library.',
    cards: [
      {
        title: 'Component Masters & Live Instances',
        summary: 'Edit a master once and update every placed instance automatically.',
        details: [
          'Create a Component Master from your active selection or entire layer.',
          'Place live instances on a single frame or across all frames, each with independent X/Y position, flipX/flipY, and layer depth.',
          'Rasterize an instance anytime if you want to paint unique one-off edits onto it.',
        ],
      },
      {
        title: 'Animated Components & Mini-Timeline',
        summary: 'Give torches, sparkles, or glowing weapons their own frame cycle.',
        details: [
          'Enter Master Edit Mode from the Components tab (or double-click an instance) to switch the Timeline into a dedicated Component Animation Timeline.',
          'Add, duplicate, delete, and time frames independently; frame 0 always stays synced as the component preview.',
          'Set per-instance Frame Offset and Animated toggle so multiple torches or stars shimmer out of phase.',
        ],
        shortcuts: [{ keys: 'Esc', label: 'Exit component edit mode' }],
      },
      {
        title: 'Folders, Tags & Cross-Project Global Library',
        summary: 'Build a searchable studio-wide pixel asset library.',
        details: [
          'Assign folders (Weapons, FX, Props) and tags to components and filter instantly via the search bar.',
          'Save any component to the Global Library (persisted in IndexedDB) and import it into any future project with one click.',
        ],
      },
    ],
    workflowTitle: 'Creating an animated weapon shared across projects',
    workflowSteps: [
      'Draw your weapon, select it, and create a Component Master.',
      'Edit the master, add 2–3 shimmer frames in the Component Mini-Timeline, and click Back to Scene (Esc).',
      'Tag it with folder Weapons, then click Save to Global to reuse it in any other sprite project.',
    ],
    tips: [
      'Assign staggered Frame Offsets (0, 1, 2) to repeated FX instances to avoid robotic synchronized blinking.',
      'Uncheck Animated on a specific instance when you want it frozen on a single pose.',
    ],
  },
  {
    id: 'references-board',
    number: '08',
    title: 'Reference Board & Floating Viewer',
    shortTitle: 'References',
    icon: 'reference',
    intro:
      'Keep concept art, color sheets, and turnaround poses right inside Spritarium—with direct eyedropper sampling, interactive canvas overlays, and a PureRef-style floating window.',
    cards: [
      {
        title: 'Load Images or Capture Frames',
        summary: 'Import external references or snapshot your own canvas.',
        details: [
          'Load PNG, JPG, or WebP images from disk in the References tab.',
          'Capture the current animation frame as a reference card to keep character proportions consistent across new animations.',
        ],
      },
      {
        title: 'Direct Eyedropper & Canvas Overlay',
        summary: 'Sample colors directly or trace proportions transparently on canvas.',
        details: [
          'Click anywhere on a reference viewer to sample that exact pixel color into your primary swatch.',
          'Enable Overlay on Canvas to project a reference over your sprite with customizable Opacity, Scale, Offset X/Y, and Flip H.',
        ],
      },
      {
        title: 'Floating PureRef-Style Window',
        summary: 'Detach a reference into a draggable window floating over the viewport.',
        details: [
          'Click Pop-out Floating Window to keep a reference pinned near your workspace with zoom, horizontal flip, opacity slider, and click-to-eyedropper.',
        ],
      },
    ],
    workflowTitle: 'Keeping character proportions consistent across animations',
    workflowSteps: [
      'Capture your Idle frame #1 into the Reference Board.',
      'Pop it out into the Floating Reference Window or overlay it at 30% opacity while blocking a Run cycle.',
      'Click directly on the reference to sample exact skin and armor colors.',
    ],
    tips: [
      'Reference overlays are editor-only guides and are never included in exported sprites.',
      'Use Flip H on a reference to check anatomical balance and silhouettes quickly.',
    ],
  },
  {
    id: 'color-palettes',
    number: '09',
    title: 'Color & Palettes',
    shortTitle: 'Color & Palettes',
    icon: 'eyedropper',
    intro:
      'Craft cohesive color ramps with built-in presets, industry-standard palette import/export, automatic image palette extraction, Hue Shifting ramp generation, and live Indexed Color recoloring.',
    cards: [
      {
        title: 'Presets & Drag-and-Drop Swatch Reordering',
        summary: 'Organize palettes visually into logical color ramps.',
        details: [
          'Switch between Sweetie 16, PICO-8, Endesga 32, Game Boy, and Spritarium 16 presets.',
          'Drag and drop swatches in the palette grid to arrange ramps in your preferred shading order.',
        ],
      },
      {
        title: 'Import / Export (.gpl, .pal, .hex) & Extract from Image',
        summary: 'Seamless interchange with Lospec, Aseprite, GIMP, and reference art.',
        details: [
          'Import GIMP Palette (.gpl), JASC-PAL (.pal), and Lospec (.hex) files with automatic format detection and deduplication.',
          'Export your project palette to .gpl or .hex anytime.',
          'Extract from Image analyzes opaque pixels by frequency and RGB distance to generate a clean representative palette.',
        ],
      },
      {
        title: 'Hue-Shifted Ramp Generator',
        summary: 'Instant classic pixel-art ramps with cool shadows and warm highlights.',
        details: [
          'From any active primary color, generate an ordered ramp from darkest to lightest: darker steps shift toward cool blue-violet (~250°) with richer saturation, while lighter steps shift toward warm yellow (~55°).',
        ],
      },
      {
        title: 'Indexed Color Mode (Live Recolor)',
        summary: 'Swap team colors or character skins across every frame at once.',
        details: [
          'Toggle Color Mode to Indexed in the Palette section or Settings.',
          'Editing a palette swatch automatically recolors all matching pixels across every frame and animated component while preserving transparent pixels.',
        ],
      },
    ],
    workflowTitle: 'Creating alternate enemy skins in seconds',
    workflowSteps: [
      'Build your base sprite using Hue-Shifted ramps for armor, cloak, and skin.',
      'Switch Color Mode to Indexed and Save As a new variant file.',
      'Edit the armor swatches in the palette—every frame updates live across the entire animation.',
    ],
    tips: [
      'Hue Shifting prevents muddy gray shadows and washed-out highlights.',
      'Extracting 8–16 colors from a painting gives a cohesive starting palette for retro backgrounds.',
    ],
  },
  {
    id: 'game-pipeline-export',
    number: '10',
    title: 'Game Pipeline Metadata & Export',
    shortTitle: 'Pipeline & Export',
    icon: 'export',
    intro:
      'Author gameplay data right alongside your artwork—pivots, per-frame hitboxes, hurtboxes, sockets, and 9-slice guides—and export engine-ready Sprite Sheets, JSON metadata, GIFs, and PNG sequences.',
    cards: [
      {
        title: 'Pivot, Hitboxes, Hurtboxes, Sockets & 9-Slice',
        summary: 'Interactive Game Metadata tool (K) + Right Dock inspector.',
        details: [
          'Pivot: place the sprite origin crosshair (default bottom-center) for accurate grounding in Godot, Unity, or Phaser.',
          'Hitboxes & Hurtboxes: drag named, color-coded attack and vulnerability boxes per frame.',
          'Sockets: click to place anchor points per frame (e.g. Weapon_Hand, Muzzle) for attaching weapons or particles.',
          '9-Slice: define left/right/top/bottom margins for crisp scalable UI panels and dialog boxes.',
        ],
        shortcuts: [{ keys: 'K', label: 'Game Metadata tool' }],
      },
      {
        title: 'Sprite Sheet + Rich JSON Metadata',
        summary: 'Integer-scaled sheets paired with full engine-ready JSON.',
        details: [
          'Export horizontal strips, vertical strips, or compact grids at integer scales (1×, 2×, 4×…) with optional padding.',
          'Enable Include Metadata to embed scaled pivot, 9-slices, animation ranges (with playback direction), frame durations, hitboxes, hurtboxes, and sockets directly into the JSON.',
        ],
      },
      {
        title: 'Animated GIF, Single PNG & PNG Sequence',
        summary: 'Every format needed for engines, portfolios, and social previews.',
        details: [
          'Animated GIF preserves exact per-frame durations and transparency.',
          'Single PNG exports the active frame; PNG Sequence exports numbered frame files (frame_001.png, frame_002.png, …).',
        ],
      },
      {
        title: 'Split Export by Animations or Visible Layers',
        summary: 'Batch-export clean packs without manual cropping.',
        details: [
          'Split by Animations exports separate files for each animation clip (Idle, Walk, Attack).',
          'Split by Visible Pixel Layers exports each visible pixel layer independently for paper-doll equipment systems.',
        ],
      },
    ],
    workflowTitle: 'From canvas to game engine in 3 steps',
    workflowSteps: [
      'Select the Game Metadata tool (K), place the Pivot at the character feet, and draw Hitboxes, Hurtboxes, and Sockets on active attack frames.',
      'Organize each character state into its own Animation clip in the timeline.',
      'Open Export, choose Sprite Sheet (PNG + JSON) with Include Metadata checked (and Split by Animations if your engine loads one sheet per state).',
    ],
    tips: [
      'Export at 1× scale for game engines to minimize texture memory, and 4×–8× for crisp GIF previews online.',
      'Toggle Show Metadata Overlay in the top bar anytime to preview clean pixel art without collision boxes.',
    ],
  },
];

const ES_HELP_SECTIONS: readonly HelpSection[] = [
  {
    id: 'getting-started',
    number: '01',
    title: 'Primeros pasos y flujo de trabajo',
    shortTitle: 'Primeros pasos',
    icon: 'filePlus',
    intro:
      'Spritarium está diseñado como un estudio de Pixel Art orientado a videojuegos. Desde la pantalla de bienvenida puedes crear proyectos a medida, retomar trabajos recientes, recuperar sesiones autoguardadas o explorar el proyecto de ejemplo con animación, componentes y metadatos.',
    cards: [
      {
        title: 'Proyectos, guardado y pantalla de bienvenida',
        summary: 'Control total sobre tus archivos .spritarium.json sin sobrescrituras accidentales.',
        details: [
          'Crea un lienzo en blanco definiendo nombre, ancho y alto en píxeles, o abre el ejemplo Heroe_Slime para inspeccionar capas, animación y hitboxes.',
          'La lista de Proyectos Recientes muestra la ruta resumida con ~ y guarda instantáneas locales para abrir borradores sin perder avances.',
          'El indicador de cambios sin guardar protege tu trabajo al cerrar o cambiar de proyecto mediante confirmación explícita.',
        ],
        shortcuts: [
          { keys: 'Ctrl + S', label: 'Guardar proyecto' },
          { keys: 'Ctrl + Shift + S', label: 'Guardar como...' },
          { keys: 'F1', label: 'Abrir esta guía' },
        ],
      },
      {
        title: 'Preferencias e idioma (Inglés / Español)',
        summary: 'Cambio de idioma en vivo sin reiniciar y ajustes predeterminados del estudio.',
        details: [
          'Abre Configuración desde el menú o pulsando Ctrl+, para cambiar el idioma de la interfaz entre English (predeterminado) y Español al instante.',
          'Configura valores por defecto del lienzo: trazos Pixel-Perfect, cuadrícula, superposición de metadatos, modo de color, modo mosaico y restablecimiento del diseño de paneles.',
        ],
        shortcuts: [{ keys: 'Ctrl + ,', label: 'Abrir Configuración' }],
      },
      {
        title: 'Autoguardado y recuperación automática',
        summary: 'Protección en segundo plano ante cierres inesperados o cortes de energía.',
        details: [
          'Spritarium programa instantáneas de recuperación tras cada edición y las persiste en IndexedDB (con respaldo automático en localStorage).',
          'Al reabrir el estudio después de un cierre no guardado, un aviso destacado permite restaurar o descartar la sesión con un clic.',
          'Al guardar en disco o descartar la recuperación, la instantánea temporal se limpia automáticamente.',
        ],
      },
      {
        title: 'Espacio de trabajo adaptable',
        summary: 'Organiza paneles, zoom y vista del lienzo según tu pantalla.',
        details: [
          'Arrastra los divisores para redimensionar el panel derecho y la línea de tiempo, o pliégalos para maximizar el área de dibujo.',
          'Activa la cuadrícula de píxeles en zooms altos y utiliza el paneo fluido con la barra espaciadora o la herramienta Mano.',
        ],
        shortcuts: [
          { keys: '+ / - / 0', label: 'Acercar / Alejar / Centrar zoom' },
          { keys: 'H / Espacio', label: 'Mover lienzo (Pan)' },
        ],
      },
    ],
    workflowTitle: 'Flujo recomendado al iniciar un sprite',
    workflowSteps: [
      'Crea un proyecto nuevo (por ejemplo 32×32 o 64×64) y elige una paleta base o importa una desde Lospec.',
      'Dibuja la silueta en una capa base y añade detalles en capas superiores con Alpha Lock o grupos.',
      'Guarda tu proyecto .spritarium.json cuanto antes para activar la ruta en disco y mantener historial limpio.',
    ],
    tips: [
      'Mantén pulsado Espacio en cualquier herramienta para desplazar el lienzo sin perder el pincel activo.',
      'Puedes restablecer los tamaños y el estado de los paneles en cualquier momento desde Configuración (Ctrl+,).',
    ],
  },
  {
    id: 'canvas-drawing',
    number: '02',
    title: 'Lienzo y Herramientas de Dibujo',
    shortTitle: 'Lienzo y Dibujo',
    icon: 'pencil',
    intro:
      'El motor de dibujo de Spritarium opera píxel a píxel sin suavizado indeseado. Combina trazos pixel-perfect, relleno inteligente, simetría en vivo y modo mosaico para producir sprites y tilesets limpios.',
    cards: [
      {
        title: 'Lápiz Pixel-Perfect y Borrador',
        summary: 'Trazos limpios de 1 px o pincel circular sin píxeles dobles en esquina.',
        details: [
          'El modo Pixel-Perfect elimina automáticamente los píxeles sobrantes en forma de L al trazar diagonales y curvas a mano alzada.',
          'Ajusta el diámetro del pincel desde la barra superior e intercambia color primario/secundario con X.',
          'El Borrador respeta la capa activa y el Alpha Lock con la misma precisión que el lápiz.',
        ],
        shortcuts: [
          { keys: 'B', label: 'Lápiz' },
          { keys: 'E', label: 'Borrador' },
          { keys: 'X', label: 'Intercambiar primario / secundario' },
        ],
      },
      {
        title: 'Bote de pintura (Contiguo y Global) y Cuentagotas',
        summary: 'Rellena regiones cerradas o sustituye un color en toda la capa de un clic.',
        details: [
          'En modo Contiguo, el bote rellena el área conectada del color clicado.',
          'En modo Global, reemplaza todas las apariciones exactas de ese color en toda la capa activa respetando Alpha Lock.',
          'Usa el Cuentagotas (I) o mantén Alt + clic con cualquier pincel para muestrear un color del lienzo al instante.',
        ],
        shortcuts: [
          { keys: 'G', label: 'Bote de pintura' },
          { keys: 'I / Alt + clic', label: 'Cuentagotas rápido' },
        ],
      },
      {
        title: 'Formas geométricas pixel-perfect',
        summary: 'Líneas de Bresenham, rectángulos y elipses limpias con vista previa.',
        details: [
          'Traza líneas rectas (L), rectángulos (R) y elipses (O) viendo el resultado exacto en píxeles antes de soltar el puntero.',
          'Alterna entre contorno y forma rellena desde las opciones de la herramienta.',
        ],
        shortcuts: [
          { keys: 'L', label: 'Línea' },
          { keys: 'R / O', label: 'Rectángulo / Elipse' },
        ],
      },
      {
        title: 'Simetría X/Y y Modo Tiled (Mosaico infinito)',
        summary: 'Diseña personajes simétricos y texturas repetibles sin costuras.',
        details: [
          'Activa Simetría X, Simetría Y o ambas a la vez para reflejar cada pincelada en tiempo real.',
          'Activa el Modo Tiled en eje X, eje Y o ambos ejes: el lienzo muestra repeticiones adyacentes y cualquier pincelada que cruce un borde envuelve automáticamente al lado opuesto.',
        ],
      },
    ],
    workflowTitle: 'Cómo crear un tile sin costuras en segundos',
    workflowSteps: [
      'Activa Modo Tiled = Ambos (X + Y) en la barra del lienzo.',
      'Dibuja libremente cruzando los bordes del lienzo: los trazos aparecerán envueltos en el lado opuesto.',
      'Revisa la vista repetida para detectar patrones repetitivos y ajusta detalles con el pincel de Dithering.',
    ],
    tips: [
      'El modo Global del bote de pintura es ideal para recolorar sombras o líneas sin tocar el resto del sprite.',
      'Combina Simetría X con Lápiz Pixel-Perfect para diseñar armaduras, caras y escudos en la mitad de tiempo.',
    ],
  },
  {
    id: 'brushes-transforms',
    number: '03',
    title: 'Pinceles Artísticos y Transformaciones',
    shortTitle: 'Pinceles y RotSprite',
    icon: 'sparkles',
    intro:
      'Más allá del trazo sólido, Spritarium incluye herramientas especializadas de Pixel Art para texturizar con tramado retro, sombrear respetando la paleta, estampar pinceles propios y rotar sin destruir el pixelado.',
    cards: [
      {
        title: 'Pincel de Dithering (Bayer y Checker)',
        summary: 'Mezcla color primario y secundario con patrones ordenados clásicos.',
        details: [
          'Selecciona entre matriz Bayer 2×2, Bayer 4×4 y patrón Checker (tablero) según la densidad de transición deseada.',
          'El patrón queda alineado a la cuadrícula global del lienzo para que múltiples pinceladas encajen sin cortes.',
          'Totalmente compatible con Alpha Lock y Modo Tiled.',
        ],
        shortcuts: [{ keys: 'D', label: 'Pincel Dither' }],
      },
      {
        title: 'Pincel de Shading (Iluminación y Sombreado)',
        summary: 'Aclara u oscurece píxeles existentes siguiendo tu paleta activa.',
        details: [
          'Elige modo Lighten (iluminar) o Darken (sombrear) para dar volumen rápidamente.',
          'Cuando el píxel pertenece a la paleta del proyecto, avanza al siguiente tono más claro u oscuro por luminancia; si no está en la paleta, aplica un ajuste sutil con desplazamiento de tono.',
          'Un registro interno por trazo evita sombrear dos veces el mismo píxel mientras mantienes el botón pulsado.',
        ],
        shortcuts: [{ keys: 'S', label: 'Pincel Shading' }],
      },
      {
        title: 'Pincel Personalizado (Custom Brush)',
        summary: 'Convierte cualquier recorte del lienzo en una estampa reutilizable.',
        details: [
          'Selecciona un área del sprite (hojas, grietas, ladrillos, chispas) y guárdala como Pincel Personalizado.',
          'Pinta manteniendo la transparencia exacta de la muestra y compatibilidad con Alpha Lock y Tiled.',
        ],
        shortcuts: [{ keys: 'U', label: 'Pincel Personalizado' }],
      },
      {
        title: 'Rotación RotSprite',
        summary: 'Rota selecciones o sprites a ángulos arbitrarios conservando contornos limpios.',
        details: [
          'En ángulos de 0°, 90°, 180° y 270° aplica rotación exacta sin pérdida de información.',
          'Para ángulos intermedios utiliza el algoritmo RotSprite (escalado EPX/Scale2x, rotación inversa por vecino más cercano y muestreo limpio) para evitar el borroneado.',
        ],
      },
    ],
    workflowTitle: 'Sombreado rápido con Shading + Dithering',
    workflowSteps: [
      'Bloquea los colores planos del personaje y activa Alpha Lock en la capa.',
      'Aplica volúmenes generales con el pincel de Shading en modo Darken y Lighten.',
      'Suaviza la transición entre zonas grandes usando Dithering Bayer 2×2 o Checker con los dos tonos adyacentes.',
    ],
    tips: [
      'Crea una rampa con Hue Shifting en la paleta antes de usar el pincel de Shading para obtener sombras ricas automáticamente.',
      'Usa RotSprite para animar espadas o proyectiles giratorios y luego limpia manualmente los últimos píxeles del contorno.',
    ],
  },
  {
    id: 'selections-history',
    number: '04',
    title: 'Selecciones e Historial',
    shortTitle: 'Selecciones e Historial',
    icon: 'select',
    intro:
      'Aísla cualquier región rectangular o irregular para moverla, duplicarla, transformarla o convertirla en componente. Además, navega visualmente por todo el historial de 100 pasos.',
    cards: [
      {
        title: 'Rectángulo, Lazo Poligonal y Varita Mágica',
        summary: 'Tres formas precisas de construir máscaras de selección píxel a píxel.',
        details: [
          'Selección Rectangular (M): arrastra para encuadrar una región exacta o mover instancias de componentes.',
          'Lazo Poligonal (Q): traza siluetas orgánicas o diagonales para rasterizar una máscara exacta.',
          'Varita Mágica (W): selecciona píxeles de color similar tanto en modo contiguo como global.',
        ],
        shortcuts: [
          { keys: 'M', label: 'Selección rectangular' },
          { keys: 'Q', label: 'Lazo poligonal' },
          { keys: 'W', label: 'Varita mágica' },
        ],
      },
      {
        title: 'Selección flotante y barra de transformación',
        summary: 'Mueve, duplica, voltea o rota sin dañar el contenido subyacente hasta confirmar.',
        details: [
          'Arrastra dentro de una selección activa para convertirla en selección flotante y reubicarla libremente.',
          'Copia (Ctrl+C), pega (Ctrl+V), elimina (Supr), voltea o aplica RotSprite desde la barra flotante de transformación.',
          'Promueve la selección directamente a Componente Maestro o a Pincel Personalizado.',
        ],
        shortcuts: [
          { keys: 'Ctrl + C / V', label: 'Copiar / Pegar' },
          { keys: 'Supr', label: 'Borrar selección' },
          { keys: 'Esc', label: 'Confirmar / Deseleccionar' },
        ],
      },
      {
        title: 'Historial visual de Undo / Redo (100 pasos)',
        summary: 'Inspecciona cada paso y salta a cualquier punto sin pulsar Ctrl+Z decenas de veces.',
        details: [
          'Abre la pestaña Historial en el panel derecho para ver la lista cronológica con el nombre de cada acción y su hora.',
          'Haz clic en cualquier entrada para retroceder o avanzar instantáneamente.',
          'El estado limpio de guardado se sincroniza con el historial.',
        ],
        shortcuts: [
          { keys: 'Ctrl + Z', label: 'Deshacer' },
          { keys: 'Ctrl + Y', label: 'Rehacer' },
        ],
      },
    ],
    workflowTitle: 'Recolocar y clonar partes entre fotogramas',
    workflowSteps: [
      'Selecciona una extremidad o accesorio con el Lazo Poligonal (Q) o la Varita Mágica (W).',
      'Copia con Ctrl+C, cambia al siguiente fotograma con (.) y pega con Ctrl+V.',
      'Desplaza la selección flotante o rótala con RotSprite y pulsa Esc para fijarla en la capa.',
    ],
    tips: [
      'Promueve cualquier selección enmascarada directamente a Componente Maestro o Pincel Personalizado.',
      'Revisa la pestaña Historial antes de ramificar un experimento grande para localizar tu punto de retorno.',
    ],
  },
  {
    id: 'layers-composition',
    number: '05',
    title: 'Capas y Composición Avanzada',
    shortTitle: 'Capas y Fusión',
    icon: 'layers',
    intro:
      'Construye sprites complejos de forma no destructiva usando jerarquías de grupos, bloqueos de transparencia, 7 modos de fusión profesionales y máscaras de recorte.',
    cards: [
      {
        title: 'Gestión de capas, Drag & Drop y Alpha Lock',
        summary: 'Control individual sobre visibilidad, opacidad, orden y transparencia.',
        details: [
          'Añade, duplica, renombra, fusiona hacia abajo y reordena capas mediante arrastrar y soltar (drag & drop).',
          'Activa Alpha Lock para pintar luces, sombras o texturas exclusivamente sobre los píxeles ya opacos.',
        ],
      },
      {
        title: 'Grupos / Carpetas de capas',
        summary: 'Agrupa partes de un personaje (Cabeza, Arma, FX) y contrólalas como una unidad.',
        details: [
          'Crea carpetas y anida capas en su interior para mantener limpio el árbol de capas; pliégales o despliégalas según necesites.',
          'Ocultar un grupo oculta automáticamente sus capas hijas, y su opacidad se multiplica con la opacidad de cada capa contenida.',
        ],
      },
      {
        title: '7 Modos de fusión (Blend Modes)',
        summary: 'Iluminación, sombras y efectos mágicos sin alterar los colores base.',
        details: [
          'Normal: composición alfa estándar.',
          'Multiply y Darken: ideales para sombras proyectadas y oclusión ambiental con tonos fríos.',
          'Screen, Add y Lighten: perfectos para resplandores, fuego, láseres y brillos especulares.',
          'Overlay: aumenta contraste y saturación integrando tintes atmosféricos.',
        ],
      },
      {
        title: 'Máscaras de recorte (Clipping Masks)',
        summary: 'Recorta una capa superior exactamente a la silueta de la capa inferior.',
        details: [
          'Activa Máscara de recorte en cualquier capa para restringir su dibujado a la silueta alfa de la capa base inmediatamente inferior dentro del mismo grupo.',
          'Las capas de Metadatos organizan colisiones del juego sin alterar el renderizado final del sprite.',
        ],
      },
    ],
    workflowTitle: 'Iluminación no destructiva con Clipping Mask + Multiply',
    workflowSteps: [
      'Crea una capa base con la silueta sólida del personaje.',
      'Añade una capa encima, activa Máscara de recorte y selecciona modo Multiply al 40 % de opacidad.',
      'Pinta las sombras con un azul-violeta desaturado: nunca se saldrán de la silueta.',
    ],
    tips: [
      'Agrupa los efectos visuales (partículas, brillos) en una carpeta con modo Add para apagarlos o encenderlos en un clic.',
      'Arrastra capas directamente en la lista del panel derecho para reordenar su profundidad.',
    ],
  },
  {
    id: 'animation-timeline',
    number: '06',
    title: 'Animación y Línea de Tiempo',
    shortTitle: 'Animación y Timeline',
    icon: 'play',
    intro:
      'Cada clip de animación (Idle, Walk, Jump, Attack) tiene su propia lista independiente de fotogramas compartiendo capas, paleta y componentes. Combina papel cebolla, miniaturas, drag & drop, celdas enlazadas y acciones en lote.',
    cards: [
      {
        title: 'Tira de Animaciones y Reproducción por Clip',
        summary: 'Cambia, crea, edita, duplica, elimina o reordena animaciones arrastrándolas.',
        details: [
          'Cada animación empieza en F1 con su propio nombre, color y modo de reproducción (Adelante, Ping-Pong o Reversa).',
          'Haz doble clic en cualquier pestaña (o pulsa el icono de editar) para renombrarla, cambiar su color o su dirección.',
          'Usa la barra de lote para copiar o mover fotogramas seleccionados entre animaciones.',
        ],
      },
      {
        title: 'Matriz Capas × Fotogramas, Miniaturas y FPS',
        summary: 'Edita cada celda individualmente y reorganiza el ritmo arrastrando encabezados.',
        details: [
          'Activa Miniaturas para previsualizar el sprite en la cabecera de cada fotograma.',
          'Reordena fotogramas arrastrando sus cabeceras dentro de la animación activa.',
          'Ajusta la duración en milisegundos por fotograma, consulta el FPS aproximado o aplica la duración a todos los fotogramas de la animación.',
        ],
        shortcuts: [
          { keys: 'Enter', label: 'Reproducir / Pausar' },
          { keys: ', / .', label: 'Fotograma anterior / siguiente' },
        ],
      },
      {
        title: 'Papel cebolla (Onion Skin)',
        summary: 'Superpone fotogramas vecinos dentro de la animación activa.',
        details: [
          'Configura cuántos fotogramas anteriores/siguientes ver, su opacidad, posición encima/detrás y bucle.',
        ],
      },
      {
        title: 'Celdas Enlazadas (Linked Cels)',
        summary: 'Comparte el mismo búfer de píxeles entre múltiples fotogramas.',
        details: [
          'Selecciona un rango de fotogramas (Shift+clic en encabezados) y pulsa Enlazar celdas: editar cualquiera actualiza todas las del grupo.',
          'Las celdas enlazadas muestran una insignia de cadena con color por grupo; desenlaza una celda cuando necesites una variación puntual.',
        ],
      },
      {
        title: 'Selección de rango y acciones en lote',
        summary: 'Transforma secuencias completas con un solo clic.',
        details: [
          'Haz Shift+clic en los encabezados de fotograma o abre la barra Acciones en lote.',
          'Invierte el orden de un rango, escala tiempos (0.5×, 1.5×, 2×), duplica rangos o limpia celdas en bloque.',
        ],
      },
    ],
    workflowTitle: 'Crear un ciclo de personaje con múltiples estados',
    workflowSteps: [
      'Crea una animación independiente para cada estado (Idle, Walk, Attack).',
      'Enlaza las celdas estáticas (fondo o torso) para evitar duplicar trabajo.',
      'Activa Papel cebolla, ajusta las duraciones clave e invierte rangos duplicados para bucles suaves.',
    ],
    tips: [
      'Haz clic derecho sobre cualquier celda de la matriz para limpiar sus píxeles rápidamente.',
      'Usa Shift+clic entre dos encabezados para activar Enlazar celdas, Invertir y Escalar tiempos en la barra de lote.',
    ],
  },
  {
    id: 'components-library',
    number: '07',
    title: 'Componentes Reutilizables, Animados y Librería Global',
    shortTitle: 'Componentes y Librería',
    icon: 'component',
    intro:
      'Convierte armas, partículas, piezas de escenario o accesorios en Componentes Maestros reutilizables —incluso animados— y compártelos entre todos tus proyectos mediante la Librería Global.',
    cards: [
      {
        title: 'Componentes Maestros e Instancias vivas',
        summary: 'Edita una vez y propaga el cambio a todas las copias de tu animación.',
        details: [
          'Crea un componente desde la capa actual o desde una selección activa.',
          'Inserta múltiples instancias en un fotograma o en todos: cada instancia conserva posición X/Y, volteo X/Y y capa.',
          'Rasteriza una instancia cuando necesites pintar detalles únicos sobre ella.',
        ],
      },
      {
        title: 'Componentes Animados y Mini-Timeline del Maestro',
        summary: 'Anima un destello, antorcha o arma encantada dentro de su propio ciclo.',
        details: [
          'Abre el modo Edición de Maestro para transformar la línea de tiempo en una Mini-Timeline dedicada al componente.',
          'Añade, duplica, elimina y ajusta duraciones por fotograma; el fotograma 0 se sincroniza siempre como vista base.',
          'Configura Desfase de fotograma (frameOffset) y Animado por instancia para evitar parpadeos sincronizados.',
        ],
        shortcuts: [{ keys: 'Esc', label: 'Salir de edición de componente' }],
      },
      {
        title: 'Carpetas, etiquetas y Librería Global entre proyectos',
        summary: 'Construye tu propio banco persistente de assets pixel art.',
        details: [
          'Organiza componentes con carpetas y etiquetas y fíltralos al instante con el buscador.',
          'Guarda cualquier componente en la Librería Global (IndexedDB) e impórtalo en futuros proyectos con un clic.',
        ],
      },
    ],
    workflowTitle: 'Arma encantada reutilizable en varios proyectos',
    workflowSteps: [
      'Dibuja tu espada, selecciónala y crea un Componente Maestro.',
      'Edita el maestro, añade 2 o 3 fotogramas de brillo en su Mini-Timeline y pulsa Esc para volver a la escena.',
      'Asigna carpeta Armas y guárdalo en la Librería Global para reutilizarlo en cualquier otro sprite.',
    ],
    tips: [
      'Usa frameOffset distintos (0, 1, 2) en instancias repetidas para romper la sincronía artificial en llamas o estrellas.',
      'Desactiva Animado en una instancia concreta si quieres congelarla en un fotograma específico.',
    ],
  },
  {
    id: 'references-board',
    number: '08',
    title: 'Tablero de Referencias',
    shortTitle: 'Referencias',
    icon: 'reference',
    intro:
      'Mantén bocetos, hojas de proporciones, paletas de inspiración o poses clave siempre a la vista sin cambiar de ventana gracias al Tablero de Referencias y el visor flotante.',
    cards: [
      {
        title: 'Cargar imágenes o capturar fotogramas',
        summary: 'Importa arte externo o congela un frame del propio proyecto como guía.',
        details: [
          'Abre la pestaña Referencias en el panel derecho para añadir imágenes PNG/JPG/WebP desde tu equipo.',
          'Captura el fotograma actual del lienzo como referencia instantánea para mantener proporciones coherentes entre animaciones.',
        ],
      },
      {
        title: 'Cuentagotas directo y Superposición en lienzo',
        summary: 'Muestrea colores o calca proporciones con transparencia ajustable.',
        details: [
          'Haz clic sobre cualquier referencia para muestrear el color exacto hacia tu pincel.',
          'Activa Superponer en lienzo para proyectar la imagen sobre tu sprite ajustando Opacidad, Escala, Desplazamiento X/Y y Volteo H.',
        ],
      },
      {
        title: 'Visor flotante tipo PureRef',
        summary: 'Ventana desacoplada y siempre visible sobre el área de trabajo.',
        details: [
          'Despliega la ventana flotante para colocar referencias junto al lienzo con zoom, volteo H, opacidad y cuentagotas directo.',
        ],
      },
    ],
    workflowTitle: 'Mantener proporciones consistentes entre animaciones',
    workflowSteps: [
      'Captura tu fotograma Idle #1 en el Tablero de Referencias.',
      'Abre el visor flotante o superpón la referencia al 30 % de opacidad mientras bloqueas la carrera.',
      'Usa el cuentagotas directo sobre la referencia para conservar exactamente los mismos tonos.',
    ],
    tips: [
      'Las referencias son ayudas visuales del estudio y nunca se incluyen en los archivos exportados.',
      'Usa Volteo H en la referencia para comprobar el equilibrio de siluetas al instante.',
    ],
  },
  {
    id: 'color-palettes',
    number: '09',
    title: 'Color y Paletas',
    shortTitle: 'Color y Paletas',
    icon: 'eyedropper',
    intro:
      'Domina el color con paletas clásicas listas para usar, intercambio con formatos estándar de la industria, extracción automática desde imágenes, rampas con Hue Shifting y modo indexado en vivo.',
    cards: [
      {
        title: 'Presets y reordenamiento drag & drop',
        summary: 'Organiza tu paleta visualmente por rampas de luz y sombra.',
        details: [
          'Cambia al instante entre presets integrados: Sweetie 16, PICO-8, Endesga 32, Game Boy y Spritarium 16.',
          'Arrastra y suelta muestras en la paleta para agrupar tus rampas en filas coherentes.',
        ],
      },
      {
        title: 'Importar/Exportar (.gpl, .pal, .hex) y Extraer desde imagen',
        summary: 'Compatibilidad directa con Lospec, Aseprite, GIMP y referencias.',
        details: [
          'Importa archivos GIMP Palette (.gpl), JASC-PAL (.pal) y Lospec (.hex) con autodetección y deduplicación automática.',
          'Exporta la paleta actual a .gpl o .hex para compartirla.',
          'Extraer desde imagen analiza los píxeles opacos por frecuencia y distancia RGB para generar una paleta limpia.',
        ],
      },
      {
        title: 'Generador de rampas Hue Shifting',
        summary: 'Rampas vibrantes con sombras frías y luces cálidas en un clic.',
        details: [
          'A partir del color primario genera automáticamente una rampa ordenada de oscuro a claro desplazando las sombras hacia azul-violeta (~250°) con más saturación y las luces hacia amarillo (~55°).',
        ],
      },
      {
        title: 'Modo Color Indexado (Recolor en vivo)',
        summary: 'Cambia variantes de equipo o skins modificando un único swatch.',
        details: [
          'Activa Modo Indexado en la sección Paleta o en Configuración.',
          'Al editar un color de la paleta, todos los píxeles asociados se recoloran instantáneamente en todos los fotogramas y componentes sin afectar transparencias.',
        ],
      },
    ],
    workflowTitle: 'Crear variantes de color (skins) con Modo Indexado',
    workflowSteps: [
      'Construye tu paleta base generando rampas con Hue Shifting para piel, armadura y capa.',
      'Activa Modo Color Indexado y guarda una copia para tu variante.',
      'Edita los swatches de la armadura en la paleta: todo el sprite se recolorará en vivo.',
    ],
    tips: [
      'El Hue Shifting evita sombras grises apagadas y luces lavadas, logrando el aspecto vibrante del pixel art moderno.',
      'Al extraer una paleta desde una referencia, 8–16 colores suelen ofrecer la mejor cohesión estética.',
    ],
  },
  {
    id: 'game-pipeline-export',
    number: '10',
    title: 'Pipeline de Videojuegos y Exportación',
    shortTitle: 'Pipeline y Exportación',
    icon: 'export',
    intro:
      'Prepara sprites listos para importar en Godot, Unity, Phaser, Love2D o motores propios con metadatos de colisión, pivotes, sockets, 9-slice y exportación multipaquete.',
    cards: [
      {
        title: 'Pivote, Hitboxes, Hurtboxes, Sockets y 9-Slice',
        summary: 'Herramienta interactiva de Metadatos (K) + inspector en el panel derecho.',
        details: [
          'Pivote / Origen: coloca el punto de anclaje del sprite (por defecto centro inferior) para alinearlo en tu motor.',
          'Hitboxes y Hurtboxes por fotograma: dibuja cajas de daño y vulnerabilidad con nombre y color.',
          'Sockets: marca coordenadas exactas por fotograma (Mano_Arma, Boca_Disparo) para acoplar armas o partículas.',
          '9-Slice: establece márgenes izquierdo, derecho, superior e inferior para paneles UI escalables sin deformar esquinas.',
        ],
        shortcuts: [{ keys: 'K', label: 'Metadatos de juego' }],
      },
      {
        title: 'Sprite Sheet + JSON con Metadatos',
        summary: 'Hoja de sprites escalada por enteros con manifiesto JSON completo.',
        details: [
          'Exporta tiras horizontales, verticales o cuadrículas compactas a escala entera (1×, 2×, 4×…).',
          'Activa Incluir metadatos para incrustar pivote, 9-slices, rangos y dirección de cada animación, duraciones, hitboxes, hurtboxes y sockets escalados en el JSON.',
        ],
      },
      {
        title: 'GIF animado, PNG individual y Secuencia de PNGs',
        summary: 'El formato adecuado para cada destino: motor, portfolio o redes.',
        details: [
          'GIF animado respeta las duraciones exactas por fotograma y la transparencia.',
          'PNG individual exporta el fotograma activo; Secuencia de PNGs genera archivos numerados independientes.',
        ],
      },
      {
        title: 'Exportación separada por Animaciones y por Capas',
        summary: 'Automatiza paquetes listos para el sistema de recursos de tu juego.',
        details: [
          'Separar por animaciones exporta archivos independientes por cada clip (Idle, Walk, Attack).',
          'Separar por capas exporta cada capa de píxeles visible por separado para equipamiento intercambiable.',
        ],
      },
    ],
    workflowTitle: 'Del lienzo a tu motor de videojuegos en 3 pasos',
    workflowSteps: [
      'Activa Metadatos (K), coloca el Pivote en los pies y dibuja Hitboxes, Hurtboxes y Sockets en los fotogramas clave.',
      'Organiza cada estado en su propia Animación dentro de la línea de tiempo.',
      'Abre Exportar, elige Sprite Sheet (PNG + JSON) con Incluir metadatos activado (y Separar por animaciones si tu motor usa una hoja por estado).',
    ],
    tips: [
      'Exporta a escala 1× para motores de videojuegos y a 4× u 8× para compartir GIFs nítidos en redes.',
      'Desactiva la superposición de metadatos en la barra superior cuando quieras revisar el arte sin cajas.',
    ],
  },
];

const SECTIONS_BY_LANG: Record<AppLanguage, readonly HelpSection[]> = {
  en: EN_HELP_SECTIONS,
  es: ES_HELP_SECTIONS,
};

@Component({
  selector: 'app-help-guide-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="studio-dialog help-dialog"
      aria-labelledby="help-guide-title"
      (pointerdown)="onBackdropPointerDown($event)"
      (pointerup)="onBackdropPointerUp($event)"
    >
      <header class="dlg-header">
        <div class="header-title-wrap">
          <span class="guide-badge">{{ ui().badge }}</span>
          <h1 id="help-guide-title" class="dlg-title">{{ ui().dialogTitle }}</h1>
          <span class="shortcut-pill">F1</span>
        </div>

        <div class="header-actions">
          <div class="search-box">
            <input
              #searchInput
              type="search"
              class="search-input"
              [placeholder]="ui().searchPlaceholder"
              [attr.aria-label]="ui().searchAria"
              [value]="searchQuery()"
              (input)="onSearchInput($event)"
            />
            @if (searchQuery().trim()) {
              <button
                type="button"
                class="search-clear"
                [attr.aria-label]="ui().clearSearch"
                (click)="clearSearch()"
              >
                <app-icon name="close" [size]="12" />
              </button>
            }
          </div>

          <button
            type="button"
            class="close-btn"
            [attr.aria-label]="i18n.t('common.close')"
            (click)="close()"
          >
            <app-icon name="close" [size]="16" />
          </button>
        </div>
      </header>

      <div class="help-layout">
        <nav class="help-sidebar studio-scroll" [attr.aria-label]="ui().topicsAria">
          @if (isSearching()) {
            <div class="sidebar-search-meta">
              <span>{{ ui().matchesSummary(totalSearchMatches(), filteredResults().length) }}</span>
              <button type="button" class="link-btn" (click)="clearSearch()">
                {{ ui().viewAll }}
              </button>
            </div>
          }

          @for (item of sidebarItems(); track item.section.id) {
            <button
              type="button"
              class="nav-item"
              [class.active]="!isSearching() && activeSectionId() === item.section.id"
              [class.dimmed]="isSearching() && item.matchCount === 0"
              [disabled]="isSearching() && item.matchCount === 0"
              (click)="selectSection(item.section.id)"
            >
              <span class="nav-num">{{ item.section.number }}</span>
              <app-icon [name]="item.section.icon" [size]="15" />
              <span class="nav-label">{{ item.section.shortTitle }}</span>
              @if (isSearching() && item.matchCount > 0) {
                <span class="match-badge">{{ item.matchCount }}</span>
              }
            </button>
          }
        </nav>

        <main #contentEl class="help-content studio-scroll">
          @if (isSearching()) {
            @if (filteredResults().length === 0) {
              <div class="empty-search">
                <p class="empty-title">{{ ui().noResultsTitle(searchQuery().trim()) }}</p>
                <p class="empty-desc">
                  {{ ui().noResultsPrefix }} <code>pixel-perfect</code>, <code>dithering</code>,
                  <code>rotsprite</code>, <code>clipping</code>, <code>hue shifting</code>,
                  <code>hitbox</code> {{ ui().noResultsOr }} <code>json</code>.
                </p>
                <button type="button" class="btn-secondary" (click)="clearSearch()">
                  {{ ui().resetSearch }}
                </button>
              </div>
            } @else {
              <div class="search-results-stack">
                @for (res of filteredResults(); track res.section.id) {
                  <section class="search-section-block">
                    <div class="search-section-head">
                      <span class="section-num-pill">{{ res.section.number }}</span>
                      <app-icon [name]="res.section.icon" [size]="16" />
                      <h2>{{ res.section.title }}</h2>
                      <button
                        type="button"
                        class="link-btn open-full-btn"
                        (click)="openSectionFromSearch(res.section.id)"
                      >
                        {{ ui().openFullTopic }}
                      </button>
                    </div>

                    @if (res.matchesIntroOrWorkflow && res.cards.length === 0) {
                      <p class="section-intro">{{ res.section.intro }}</p>
                    }

                    <div class="cards-grid">
                      @for (card of res.cards; track card.title) {
                        <article class="feature-card">
                          <h3>{{ card.title }}</h3>
                          <p class="card-summary">{{ card.summary }}</p>
                          <ul class="card-list">
                            @for (detail of card.details; track detail) {
                              <li>{{ detail }}</li>
                            }
                          </ul>
                          @if (card.shortcuts && card.shortcuts.length > 0) {
                            <div class="card-shortcuts">
                              @for (sc of card.shortcuts; track sc.keys) {
                                <span class="sc-chip">
                                  <kbd>{{ sc.keys }}</kbd>
                                  <span>{{ sc.label }}</span>
                                </span>
                              }
                            </div>
                          }
                        </article>
                      }
                    </div>
                  </section>
                }
              </div>
            }
          } @else {
            @let sec = activeSection();
            <article class="topic-view">
              <div class="topic-hero">
                <div class="topic-kicker">
                  <span class="section-num-pill">
                    {{ ui().topicCounter(sec.number, sections().length) }}
                  </span>
                  <app-icon [name]="sec.icon" [size]="16" />
                </div>
                <h2 class="topic-title">{{ sec.title }}</h2>
                <p class="section-intro">{{ sec.intro }}</p>
              </div>

              <div class="cards-grid">
                @for (card of sec.cards; track card.title) {
                  <section class="feature-card">
                    <h3>{{ card.title }}</h3>
                    <p class="card-summary">{{ card.summary }}</p>
                    <ul class="card-list">
                      @for (detail of card.details; track detail) {
                        <li>{{ detail }}</li>
                      }
                    </ul>
                    @if (card.shortcuts && card.shortcuts.length > 0) {
                      <div class="card-shortcuts">
                        @for (sc of card.shortcuts; track sc.keys) {
                          <span class="sc-chip">
                            <kbd>{{ sc.keys }}</kbd>
                            <span>{{ sc.label }}</span>
                          </span>
                        }
                      </div>
                    }
                  </section>
                }
              </div>

              <section class="workflow-box">
                <div class="box-label">{{ ui().workflowLabel }}</div>
                <h3>{{ sec.workflowTitle }}</h3>
                <ol class="workflow-steps">
                  @for (step of sec.workflowSteps; track step) {
                    <li>{{ step }}</li>
                  }
                </ol>
              </section>

              <section class="tips-box">
                <div class="box-label tips-label">{{ ui().tipsLabel }}</div>
                <ul class="tips-list">
                  @for (tip of sec.tips; track tip) {
                    <li>{{ tip }}</li>
                  }
                </ul>
              </section>
            </article>
          }
        </main>
      </div>

      <footer class="dlg-footer">
        <div class="footer-hint">
          <app-icon name="keyboard" [size]="14" />
          <span>
            <kbd>Esc</kbd> {{ ui().footerEsc }} · <kbd>F1</kbd> {{ ui().footerF1 }}
          </span>
        </div>

        <div class="footer-controls">
          @if (!isSearching()) {
            <button
              type="button"
              class="btn-secondary"
              [disabled]="!prevSection()"
              (click)="goToPrev()"
            >
              {{ ui().prevBtn }}
            </button>
            <button
              type="button"
              class="btn-secondary"
              [disabled]="!nextSection()"
              (click)="goToNext()"
            >
              {{ ui().nextBtn }}
            </button>
          }
          <button type="button" class="btn-close-footer" (click)="close()">
            {{ i18n.t('common.close') }}
          </button>
        </div>
      </footer>
    </dialog>
  `,
  styles: [`
    .help-dialog {
      max-width: min(94vw, 980px);
      height: min(88vh, 740px);
      overflow: hidden;
    }

    .dlg-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      flex-shrink: 0;
    }

    .header-title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .guide-badge {
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--accent-dim);
      border: 1px solid var(--accent-border);
      color: var(--accent-hover);
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.05em;
      flex-shrink: 0;
    }

    .dlg-title {
      margin: 0;
      font-size: 14.5px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .shortcut-pill {
      font-family: var(--font-mono);
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 4px;
      background: var(--bg-surface);
      border: 1px solid var(--border-strong);
      color: var(--text-secondary);
      flex-shrink: 0;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    .search-box {
      position: relative;
      display: flex;
      align-items: center;
    }

    .search-input {
      width: 240px;
      height: 30px;
      padding: 0 28px 0 10px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 12px;
    }

    .search-input::placeholder {
      color: var(--text-muted);
    }

    .search-input:focus {
      border-color: var(--accent);
      outline: none;
    }

    .search-clear {
      position: absolute;
      right: 5px;
      width: 20px;
      height: 20px;
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    }

    .search-clear:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .close-btn {
      width: 28px;
      height: 28px;
      border-radius: var(--radius-sm);
      border: none;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .close-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .help-layout {
      display: grid;
      grid-template-columns: 246px 1fr;
      flex: 1;
      min-height: 0;
      overflow: hidden;
      background: var(--bg-app);
    }

    .help-sidebar {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 12px 10px;
      border-right: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      overflow-y: auto;
    }

    .sidebar-search-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 8px;
      margin-bottom: 4px;
      border-radius: var(--radius-md);
      background: var(--info-dim);
      border: 1px solid var(--info-border);
      font-size: 11px;
      color: var(--info);
    }

    .nav-item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 8px 9px;
      border-radius: var(--radius-md);
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      text-align: left;
      font-size: 12.5px;
      transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
    }

    .nav-item:hover:not(:disabled) {
      background: var(--bg-surface);
      color: var(--text-primary);
    }

    .nav-item.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--text-primary);
      font-weight: 600;
    }

    .nav-item.dimmed {
      opacity: 0.35;
      cursor: default;
    }

    .nav-num {
      font-family: var(--font-mono);
      font-size: 10.5px;
      color: var(--text-muted);
      width: 18px;
      flex-shrink: 0;
    }

    .nav-item.active .nav-num {
      color: var(--accent-hover);
    }

    .nav-label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .match-badge {
      font-family: var(--font-mono);
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 10px;
      background: var(--accent-dim);
      color: var(--accent-hover);
      border: 1px solid var(--accent-border);
    }

    .help-content {
      padding: 20px 24px 28px;
      overflow-y: auto;
      user-select: text;
    }

    .topic-view {
      display: flex;
      flex-direction: column;
      gap: 18px;
      max-width: 680px;
    }

    .topic-hero {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border-subtle);
    }

    .topic-kicker {
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--accent);
    }

    .section-num-pill {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border-strong);
      color: var(--accent-hover);
    }

    .topic-title {
      margin: 0;
      font-size: 19px;
      font-weight: 700;
      color: var(--text-primary);
      letter-spacing: -0.01em;
    }

    .section-intro {
      margin: 0;
      font-size: 13px;
      line-height: 1.55;
      color: var(--text-secondary);
    }

    .cards-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 12px;
    }

    .feature-card {
      padding: 14px 16px;
      border-radius: var(--radius-md);
      background: var(--bg-panel);
      border: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .feature-card h3 {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
      color: var(--text-primary);
    }

    .card-summary {
      margin: 0;
      font-size: 12.5px;
      color: var(--accent-hover);
    }

    .card-list {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      color: var(--text-secondary);
      font-size: 12.5px;
      line-height: 1.5;
    }

    .card-shortcuts {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding-top: 4px;
    }

    .sc-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 8px;
      border-radius: var(--radius-sm);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      font-size: 11.5px;
      color: var(--text-secondary);
    }

    kbd {
      font-family: var(--font-mono);
      font-size: 11px;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--bg-app);
      border: 1px solid var(--border-strong);
      color: var(--text-primary);
    }

    .workflow-box,
    .tips-box {
      padding: 14px 16px;
      border-radius: var(--radius-md);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .workflow-box {
      background: var(--info-dim);
      border: 1px solid var(--info-border);
    }

    .tips-box {
      background: var(--amber-dim);
      border: 1px solid rgba(245, 158, 11, 0.36);
    }

    .box-label {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--info);
    }

    .tips-label {
      color: var(--amber);
    }

    .workflow-box h3 {
      margin: 0;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--text-primary);
    }

    .workflow-steps,
    .tips-list {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12.5px;
      line-height: 1.5;
      color: var(--text-primary);
    }

    .search-results-stack {
      display: flex;
      flex-direction: column;
      gap: 20px;
      max-width: 680px;
    }

    .search-section-block {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .search-section-head {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border-subtle);
      color: var(--accent);
    }

    .search-section-head h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
      color: var(--text-primary);
      flex: 1;
    }

    .link-btn {
      border: none;
      background: transparent;
      color: var(--accent-hover);
      font-size: 11.5px;
      font-weight: 500;
      padding: 2px 4px;
      border-radius: var(--radius-sm);
    }

    .link-btn:hover {
      background: var(--accent-dim);
    }

    .open-full-btn {
      flex-shrink: 0;
    }

    .empty-search {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 10px;
      padding: 48px 20px;
    }

    .empty-title {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
      color: var(--text-primary);
    }

    .empty-desc {
      margin: 0;
      max-width: 460px;
      font-size: 12.5px;
      line-height: 1.55;
      color: var(--text-secondary);
    }

    .empty-desc code {
      font-family: var(--font-mono);
      font-size: 11.5px;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--bg-surface);
      color: var(--accent-hover);
    }

    .dlg-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 16px;
      border-top: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      flex-shrink: 0;
    }

    .footer-hint {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      color: var(--text-secondary);
    }

    .footer-controls {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .btn-secondary,
    .btn-close-footer {
      height: 30px;
      padding: 0 12px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 12px;
      font-weight: 500;
    }

    .btn-secondary:hover:not(:disabled),
    .btn-close-footer:hover {
      background: var(--bg-surface-hover);
    }

    .btn-secondary:disabled {
      opacity: 0.4;
      cursor: default;
    }

    .btn-close-footer {
      border-color: var(--accent-border);
      background: var(--accent-dim);
      color: var(--accent-hover);
    }

    .btn-close-footer:hover {
      background: rgba(56, 217, 169, 0.24);
    }

    @media (max-width: 720px) {
      .dlg-header {
        flex-wrap: wrap;
      }

      .search-input {
        width: 180px;
      }

      .help-layout {
        grid-template-columns: 1fr;
        grid-template-rows: auto 1fr;
      }

      .help-sidebar {
        flex-direction: row;
        overflow-x: auto;
        overflow-y: hidden;
        border-right: none;
        border-bottom: 1px solid var(--border-subtle);
        padding: 8px 10px;
      }

      .nav-item {
        width: auto;
        flex-shrink: 0;
      }

      .footer-hint {
        display: none;
      }
    }
  `],
})
export class HelpGuideModalComponent {
  readonly i18n = inject(I18nService);
  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');
  private readonly contentRef = viewChild<ElementRef<HTMLElement>>('contentEl');

  readonly activeSectionId = signal<string>(EN_HELP_SECTIONS[0].id);
  readonly searchQuery = signal<string>('');

  private pressedOutside = false;

  readonly ui = computed(() => UI_STRINGS[this.i18n.language()] ?? UI_STRINGS.en);
  readonly sections = computed<readonly HelpSection[]>(
    () => SECTIONS_BY_LANG[this.i18n.language()] ?? EN_HELP_SECTIONS
  );

  readonly isSearching = computed(() => this.searchQuery().trim().length > 0);

  readonly activeSectionIndex = computed(() => {
    const id = this.activeSectionId();
    const list = this.sections();
    const idx = list.findIndex((section) => section.id === id);
    return idx >= 0 ? idx : 0;
  });

  readonly activeSection = computed(() => this.sections()[this.activeSectionIndex()]);

  readonly prevSection = computed<HelpSection | null>(() => {
    const idx = this.activeSectionIndex();
    return idx > 0 ? this.sections()[idx - 1] : null;
  });

  readonly nextSection = computed<HelpSection | null>(() => {
    const idx = this.activeSectionIndex();
    const list = this.sections();
    return idx < list.length - 1 ? list[idx + 1] : null;
  });

  private readonly searchEvaluation = computed<FilteredSectionResult[]>(() => {
    const list = this.sections();
    const tokens = normalizeSearchText(this.searchQuery())
      .split(/\s+/)
      .filter((token) => token.length > 0);

    if (tokens.length === 0) {
      return list.map((section) => ({
        section,
        cards: section.cards,
        matchesIntroOrWorkflow: true,
        matchCount: section.cards.length,
      }));
    }

    const matchesTokens = (text: string): boolean => {
      const normalized = normalizeSearchText(text);
      return tokens.every((token) => normalized.includes(token));
    };

    return list.map((section) => {
      const sectionMetaText = [
        section.title,
        section.shortTitle,
        section.intro,
        section.workflowTitle,
        ...section.workflowSteps,
        ...section.tips,
      ].join(' ');
      const matchesIntroOrWorkflow = matchesTokens(sectionMetaText);

      const matchingCards = section.cards.filter((card) => {
        const cardText = [
          section.title,
          card.title,
          card.summary,
          ...card.details,
          ...(card.shortcuts?.map((sc) => `${sc.keys} ${sc.label}`) ?? []),
        ].join(' ');
        return matchesTokens(cardText);
      });

      const cardsToShow =
        matchingCards.length > 0 ? matchingCards : matchesIntroOrWorkflow ? section.cards : [];
      const matchCount =
        matchingCards.length > 0 ? matchingCards.length : matchesIntroOrWorkflow ? 1 : 0;

      return {
        section,
        cards: cardsToShow,
        matchesIntroOrWorkflow,
        matchCount,
      };
    });
  });

  readonly sidebarItems = computed(() => this.searchEvaluation());

  readonly filteredResults = computed(() =>
    this.searchEvaluation().filter((entry) => entry.matchCount > 0)
  );

  readonly totalSearchMatches = computed(() =>
    this.filteredResults().reduce((sum, entry) => sum + entry.matchCount, 0)
  );

  open(initialSectionId?: string): void {
    if (initialSectionId) {
      const exists = this.sections().some((section) => section.id === initialSectionId);
      if (exists) {
        this.activeSectionId.set(initialSectionId);
        this.searchQuery.set('');
      }
    }
    const dlg = this.dialogRef().nativeElement;
    if (!dlg.open) {
      dlg.showModal();
    }
    this.scrollContentToTop();
  }

  close(): void {
    const dlg = this.dialogRef().nativeElement;
    if (dlg.open) {
      dlg.close();
    }
  }

  selectSection(sectionId: string): void {
    this.activeSectionId.set(sectionId);
    if (this.isSearching()) {
      this.searchQuery.set('');
    }
    this.scrollContentToTop();
  }

  openSectionFromSearch(sectionId: string): void {
    this.activeSectionId.set(sectionId);
    this.searchQuery.set('');
    this.scrollContentToTop();
  }

  goToPrev(): void {
    const prev = this.prevSection();
    if (prev) {
      this.selectSection(prev.id);
    }
  }

  goToNext(): void {
    const next = this.nextSection();
    if (next) {
      this.selectSection(next.id);
    }
  }

  onSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    this.searchQuery.set(target?.value ?? '');
    this.scrollContentToTop();
  }

  clearSearch(): void {
    this.searchQuery.set('');
    this.scrollContentToTop();
  }

  onBackdropPointerDown(e: PointerEvent): void {
    const d = this.dialogRef().nativeElement;
    const r = d.getBoundingClientRect();
    this.pressedOutside =
      e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  }

  onBackdropPointerUp(e: PointerEvent): void {
    const d = this.dialogRef().nativeElement;
    const r = d.getBoundingClientRect();
    const outside =
      e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (this.pressedOutside && outside) {
      d.close();
    }
    this.pressedOutside = false;
  }

  private scrollContentToTop(): void {
    const el = this.contentRef()?.nativeElement;
    if (el) {
      el.scrollTop = 0;
    }
  }
}
