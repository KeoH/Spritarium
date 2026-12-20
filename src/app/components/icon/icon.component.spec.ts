// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { IconComponent, IconName } from './icon.component';

const ALL_ICONS: IconName[] = [
  'pencil', 'eraser', 'bucket', 'eyedropper', 'line', 'rect', 'ellipse', 'select', 'pan',
  'undo', 'redo', 'grid', 'mirrorX', 'mirrorY', 'onion', 'play', 'pause', 'prev', 'next',
  'first', 'last', 'plus', 'copy', 'trash', 'eye', 'eyeOff', 'lock', 'unlock', 'layers',
  'component', 'reference', 'export', 'save', 'folder', 'filePlus', 'flipH', 'flipV', 'tag',
  'keyboard', 'zoomIn', 'zoomOut', 'fit', 'arrowUp', 'arrowDown', 'merge', 'edit', 'sparkles',
  'close', 'swap', 'lasso', 'wand', 'dither', 'shading', 'stamp', 'collision', 'pivot', 'slice',
  'tiled', 'rotate', 'folderOpen', 'link', 'unlink', 'clipMask', 'history', 'help', 'globe',
  'import', 'palette', 'windowFloat', 'panelCollapse', 'reverse',
];

describe('IconComponent', () => {
  it('renders an SVG with primitives for every IconName and respects custom size', () => {
    const fixture = TestBed.createComponent(IconComponent);
    fixture.componentRef.setInput('size', 24);

    for (const name of ALL_ICONS) {
      fixture.componentRef.setInput('name', name);
      fixture.detectChanges();
      const svg = fixture.nativeElement.querySelector('svg') as SVGElement;
      expect(svg, `icon "${name}" should render <svg>`).not.toBeNull();
      expect(svg.getAttribute('width')).toBe('24');
      expect(svg.getAttribute('height')).toBe('24');
      expect(svg.children.length, `icon "${name}" should have SVG shapes`).toBeGreaterThan(0);
    }

    fixture.destroy();
  });
});
