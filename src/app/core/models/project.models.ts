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
  | 'pan';

export type PlaybackMode = 'forward' | 'reverse' | 'pingpong';

export type RightDockTab = 'layers' | 'components' | 'references';

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  alphaLock: boolean;
  opacity: number; // 0..1
}

export interface ComponentMaster {
  id: string;
  name: string;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  createdAt: number;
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
}

export interface Frame {
  id: string;
  durationMs: number;
  /** Map from layerId -> RGBA Uint8ClampedArray of length width * height * 4 */
  cels: Record<string, Uint8ClampedArray>;
  /** Reusable component instances placed on this frame */
  instances: ComponentInstance[];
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
  frames: Frame[];
  tags: AnimationTag[];
  components: ComponentMaster[];
  references: ReferenceItem[];
  palette: string[];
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
}

export interface ExportOptions {
  format: 'spritesheet' | 'gif' | 'png';
  layout: 'horizontal' | 'vertical' | 'grid';
  scale: 1 | 2 | 4 | 8;
  padding: number;
  includeJson: boolean;
  tagId: string | null; // null = all frames
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
