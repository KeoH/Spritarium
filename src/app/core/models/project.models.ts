export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ToolType =
  | 'pencil'
  | 'eraser'
  | 'bucket'
  | 'eyedropper'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'select'
  | 'lasso'
  | 'wand'
  | 'dither'
  | 'shading'
  | 'custom-brush'
  | 'collision'
  | 'pan';

export interface SelectionMask {
  width: number;
  height: number;
  /** 1 = selected, 0 = unselected (length width * height) */
  mask: Uint8Array;
}

export type DitherPattern = 'bayer2' | 'bayer4' | 'checker';

export type ShadingMode = 'lighten' | 'darken';

export interface CustomBrush {
  id: string;
  name: string;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

export interface HistorySummaryItem {
  index: number;
  label: string;
  timestamp: number;
  current: boolean;
}

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'add'
  | 'darken'
  | 'lighten';

export type LayerType = 'pixel' | 'group' | 'metadata';

export type ColorMode = 'rgba' | 'indexed';

export type TiledMode = 'none' | 'x' | 'y' | 'both';

export type MetadataBoxKind = 'hitbox' | 'hurtbox';

export type MetadataToolSubmode = 'hitbox' | 'hurtbox' | 'socket' | 'pivot' | 'slice';

export interface MetadataBox {
  id: string;
  name: string;
  kind: MetadataBoxKind;
  x: number;
  y: number;
  w: number;
  h: number;
  color?: string;
}

export interface MetadataSocket {
  id: string;
  name: string;
  x: number;
  y: number;
  color?: string;
}

export interface NineSlice {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type PlaybackMode = 'forward' | 'reverse' | 'pingpong';

export type RightDockTab = 'layers' | 'components' | 'references' | 'history';

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  alphaLock: boolean;
  opacity: number; // 0..1
  type?: LayerType;
  parentId?: string | null;
  collapsed?: boolean;
  blendMode?: BlendMode;
  clippingMask?: boolean;
}

export interface ComponentFrame {
  id: string;
  durationMs: number;
  pixels: Uint8ClampedArray;
}

export interface ComponentMaster {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Base RGBA pixels (kept synced with frames[0].pixels when animated for backwards compatibility) */
  pixels: Uint8ClampedArray;
  createdAt: number;
  frames?: ComponentFrame[];
  folder?: string;
  tags?: string[];
}

export interface ComponentInstance {
  id: string;
  componentId: string;
  layerId: string;
  x: number;
  y: number;
  flipX: boolean;
  flipY: boolean;
  opacity: number; // 0..1
  frameOffset?: number;
  animated?: boolean;
}

export interface GlobalComponentFrameB64 {
  id: string;
  durationMs: number;
  pixelsB64: string;
}

export interface GlobalComponentEntry {
  id: string;
  name: string;
  width: number;
  height: number;
  folder: string;
  tags: string[];
  /** Base64-encoded RGBA pixels for frame 0 (optional backwards-compatible preview/static payload) */
  pixelsB64?: string;
  framesB64: GlobalComponentFrameB64[];
  createdAt: number;
  updatedAt: number;
}

export interface Frame {
  id: string;
  durationMs: number;
  /** Map from layerId -> RGBA Uint8ClampedArray of length width * height * 4 */
  cels: Record<string, Uint8ClampedArray>;
  /** Reusable component instances placed on this frame */
  instances: ComponentInstance[];
  /** Optional linked cel mapping: layerId -> shared cel group ID */
  celLinks?: Record<string, string>;
  hitboxes?: MetadataBox[];
  hurtboxes?: MetadataBox[];
  sockets?: MetadataSocket[];
}

export const ANIMATION_COLOR_PALETTE = [
  '#38d9a9',
  '#ffb347',
  '#5c9dff',
  '#f472b6',
  '#a78bfa',
  '#fb7185',
  '#facc15',
  '#22d3ee',
] as const;

export interface AnimationClip {
  id: string;
  name: string;
  color: string;
  playbackMode: PlaybackMode;
  frames: Frame[];
}

export interface AnimationTag {
  id: string;
  name: string;
  color: string;
  fromFrame: number; // 0-based inclusive
  toFrame: number;   // 0-based inclusive
}

export interface ReferenceItem {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  opacity: number; // 0..1
  flipX: boolean;
  showOnCanvas: boolean;
  canvasOffsetX: number;
  canvasOffsetY: number;
  canvasScale: number;
}

export interface SpriteProject {
  id: string;
  name: string;
  width: number;
  height: number;
  layers: Layer[];
  animations: AnimationClip[];
  components: ComponentMaster[];
  references: ReferenceItem[];
  palette: string[];
  colorMode?: ColorMode;
  tiledMode?: TiledMode;
  pivot?: Point | null;
  slices?: NineSlice[];
}

export function getAllProjectFrames(proj: SpriteProject): Frame[] {
  return proj.animations.flatMap((a) => a.frames);
}

export function getTotalFrameCount(proj: SpriteProject): number {
  return proj.animations.reduce((sum, a) => sum + a.frames.length, 0);
}

export interface FloatingSelection {
  x: number;
  y: number;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

export interface OnionSkinConfig {
  enabled: boolean;
  prevFrames: number;
  nextFrames: number;
  opacity: number;
  tint: boolean;
  allLayers: boolean;
  inFront: boolean;
  loop: boolean;
}

export interface ExportOptions {
  format: 'spritesheet' | 'gif' | 'png' | 'png-sequence';
  layout: 'horizontal' | 'vertical' | 'grid';
  scale: 1 | 2 | 4 | 8;
  padding: number;
  includeJson: boolean;
  animationId: string | null; // null = all animations combined
  splitByAnimation?: boolean;
  splitByLayer?: boolean;
  includeMetadata?: boolean;
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
