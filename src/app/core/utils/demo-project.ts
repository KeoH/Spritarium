import {
  ComponentMaster,
  createId,
  Frame,
  Layer,
  SpriteProject,
} from '../models/project.models';
import { PALETTE_PRESETS } from './palettes';
import { createEmptyPixels, hexToRgba, setPixel } from './pixel-algorithms';

function drawAsciiArt(
  buf: Uint8ClampedArray,
  w: number,
  h: number,
  art: string[],
  colorMap: Record<string, string>,
  offsetX = 0,
  offsetY = 0
): void {
  for (let y = 0; y < art.length; y++) {
    const row = art[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const hex = colorMap[ch];
      if (!hex) continue;
      setPixel(buf, w, h, x + offsetX, y + offsetY, hexToRgba(hex));
    }
  }
}

/**
 * Builds an inviting 32x32 starter project (animated Slime Hero + live Reusable Components)
 * so the user can immediately experience layers, timeline tags, onion skinning, and live components.
 */
export function createStarterProject(): SpriteProject {
  const width = 32;
  const height = 32;

  const layerShadow: Layer = {
    id: createId('layer'),
    name: 'Sombra',
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 0.45,
  };
  const layerBody: Layer = {
    id: createId('layer'),
    name: 'Personaje',
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 1,
  };
  const layerGear: Layer = {
    id: createId('layer'),
    name: 'Accesorios',
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 1,
  };

  // Reusable Component 1: Pixel Sword (9x11)
  const swordPixels = createEmptyPixels(9, 11);
  drawAsciiArt(
    swordPixels,
    9,
    11,
    [
      '....L....',
      '...LSL...',
      '...LSL...',
      '...LSL...',
      '...LSL...',
      '...LSL...',
      '.GGGGGGG.',
      '...GWG...',
      '....H....',
      '....H....',
      '...GGG...',
    ],
    {
      L: '#f4f4f4',
      S: '#94b0c2',
      G: '#ffcd75',
      W: '#ef7d57',
      H: '#5d275d',
    }
  );
  const compSword: ComponentMaster = {
    id: createId('comp'),
    name: 'Espada_Hierro',
    width: 9,
    height: 11,
    pixels: swordPixels,
    createdAt: Date.now(),
  };

  // Reusable Component 2: Sparkle Star (7x7)
  const starPixels = createEmptyPixels(7, 7);
  drawAsciiArt(
    starPixels,
    7,
    7,
    [
      '...Y...',
      '...Y...',
      '..YWY..',
      'YYWWWYY',
      '..YWY..',
      '...Y...',
      '...Y...',
    ],
    {
      Y: '#ffcd75',
      W: '#f4f4f4',
    }
  );
  const compStar: ComponentMaster = {
    id: createId('comp'),
    name: 'Destello',
    width: 7,
    height: 7,
    pixels: starPixels,
    createdAt: Date.now(),
  };

  const slimePalette: Record<string, string> = {
    O: '#1a1c2c',
    D: '#257179',
    M: '#38b764',
    L: '#a7f070',
    H: '#f4f4f4',
    E: '#1a1c2c',
    C: '#ef7d57',
  };

  const slimeIdleA = [
    '....OOOOOOOO....',
    '..OOLLLLMMMMOO..',
    '.OLLLLMMMMMMMMO.',
    '.OLLHMMMMMMMMMO.',
    'OLLMMEEMMMMEEMMO',
    'OMMMMEEMMMMEEMMO',
    'OMMMCMMMMMMMCMMO',
    'OMMMMMMMMMMMMMMO',
    'ODMMMMMMMMMMMMDO',
    '.ODDDDDDDDDDDDO.',
    '..OOOOOOOOOOOO..',
  ];

  const slimeIdleB = [
    '................',
    '...OOOOOOOOOO...',
    '.OOLLLLMMMMMMOO.',
    'OLLLLHMMMMMMMMMO',
    'OLMMMEEMMMMEEMMO',
    'OMMMMEEMMMMEEMMO',
    'OMMMCMMMMMMMCMMO',
    'ODMMMMMMMMMMMMDO',
    'ODDDDDDDDDDDDDDO',
    '.OOOOOOOOOOOOOO.',
  ];

  const slimeJump = [
    '....OOOOOOOO....',
    '...OLLLLMMMMO...',
    '..OLLMHHMMMMMO..',
    '.OLLMMMMMMMMMMO.',
    '.OMMMEEMMMMEEMO.',
    '.OMMMEEMMMMEEMO.',
    '.OMMCMMMMMMCMMO.',
    '.OMMMMMMMMMMMMO.',
    '..ODMMMMMMMMDO..',
    '..ODDDDDDDDDDO..',
    '...OOOOOOOOOO...',
  ];

  const shadowWide = [
    '..OOOOOOOOOO..',
    'OOOOOOOOOOOOOO',
    '..OOOOOOOOOO..',
  ];
  const shadowSmall = [
    '....OOOOOO....',
    '..OOOOOOOOOO..',
    '....OOOOOO....',
  ];

  const frameSpecs = [
    { body: slimeIdleA, bx: 7, by: 16, shadow: shadowWide, sy: 26, sx: 8, swordX: 22, swordY: 13, star: false, ms: 160 },
    { body: slimeIdleB, bx: 7, by: 17, shadow: shadowWide, sy: 26, sx: 8, swordX: 22, swordY: 14, star: false, ms: 160 },
    { body: slimeIdleA, bx: 7, by: 16, shadow: shadowWide, sy: 26, sx: 8, swordX: 22, swordY: 13, star: false, ms: 160 },
    { body: slimeIdleB, bx: 7, by: 17, shadow: shadowWide, sy: 26, sx: 8, swordX: 22, swordY: 14, star: true, ms: 160 },
    // Jump / Hop tag
    { body: slimeIdleB, bx: 7, by: 18, shadow: shadowWide, sy: 26, sx: 8, swordX: 22, swordY: 15, star: false, ms: 100 },
    { body: slimeJump, bx: 7, by: 11, shadow: shadowSmall, sy: 26, sx: 8, swordX: 22, swordY: 8, star: true, ms: 120 },
    { body: slimeJump, bx: 7, by: 8, shadow: shadowSmall, sy: 26, sx: 8, swordX: 22, swordY: 5, star: true, ms: 140 },
    { body: slimeIdleA, bx: 7, by: 15, shadow: shadowWide, sy: 26, sx: 8, swordX: 22, swordY: 12, star: false, ms: 110 },
  ];

  const frames: Frame[] = frameSpecs.map((spec) => {
    const celShadow = createEmptyPixels(width, height);
    const celBody = createEmptyPixels(width, height);
    const celGear = createEmptyPixels(width, height);

    drawAsciiArt(celShadow, width, height, spec.shadow, { O: '#1a1c2c' }, spec.sx, spec.sy);
    drawAsciiArt(celBody, width, height, spec.body, slimePalette, spec.bx, spec.by);

    const instances = [
      {
        id: createId('inst'),
        componentId: compSword.id,
        layerId: layerGear.id,
        x: spec.swordX,
        y: spec.swordY,
        flipX: false,
        flipY: false,
        opacity: 1,
      },
    ];

    if (spec.star) {
      instances.push({
        id: createId('inst'),
        componentId: compStar.id,
        layerId: layerGear.id,
        x: 3,
        y: 5,
        flipX: false,
        flipY: false,
        opacity: 1,
      });
    }

    return {
      id: createId('frame'),
      durationMs: spec.ms,
      cels: {
        [layerShadow.id]: celShadow,
        [layerBody.id]: celBody,
        [layerGear.id]: celGear,
      },
      instances,
    };
  });

  return {
    id: createId('proj'),
    name: 'Heroe_Slime',
    width,
    height,
    layers: [layerShadow, layerBody, layerGear],
    frames,
    tags: [
      { id: createId('tag'), name: 'Idle', color: '#38d9a9', fromFrame: 0, toFrame: 3 },
      { id: createId('tag'), name: 'Salto', color: '#ffb347', fromFrame: 4, toFrame: 7 },
    ],
    components: [compSword, compStar],
    references: [],
    palette: [...PALETTE_PRESETS[0].colors],
  };
}

export function createBlankProject(name: string, width: number, height: number): SpriteProject {
  const baseLayer: Layer = {
    id: createId('layer'),
    name: 'Capa 1',
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 1,
  };
  const frame: Frame = {
    id: createId('frame'),
    durationMs: 120,
    cels: {
      [baseLayer.id]: createEmptyPixels(width, height),
    },
    instances: [],
  };

  return {
    id: createId('proj'),
    name: name.trim() || 'Nuevo_Sprite',
    width,
    height,
    layers: [baseLayer],
    frames: [frame],
    tags: [],
    components: [],
    references: [],
    palette: [...PALETTE_PRESETS[0].colors],
  };
}
