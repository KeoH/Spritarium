import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconName =
  | 'pencil'
  | 'eraser'
  | 'bucket'
  | 'eyedropper'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'select'
  | 'pan'
  | 'undo'
  | 'redo'
  | 'grid'
  | 'mirrorX'
  | 'mirrorY'
  | 'onion'
  | 'play'
  | 'pause'
  | 'prev'
  | 'next'
  | 'first'
  | 'last'
  | 'plus'
  | 'copy'
  | 'trash'
  | 'eye'
  | 'eyeOff'
  | 'lock'
  | 'unlock'
  | 'layers'
  | 'component'
  | 'reference'
  | 'export'
  | 'save'
  | 'folder'
  | 'filePlus'
  | 'flipH'
  | 'flipV'
  | 'tag'
  | 'keyboard'
  | 'zoomIn'
  | 'zoomOut'
  | 'fit'
  | 'arrowUp'
  | 'arrowDown'
  | 'merge'
  | 'edit'
  | 'sparkles'
  | 'close'
  | 'swap'
  | 'lasso'
  | 'wand'
  | 'dither'
  | 'shading'
  | 'stamp'
  | 'collision'
  | 'pivot'
  | 'slice'
  | 'tiled'
  | 'rotate'
  | 'folderOpen'
  | 'link'
  | 'unlink'
  | 'clipMask'
  | 'history'
  | 'help'
  | 'globe'
  | 'import'
  | 'palette'
  | 'windowFloat'
  | 'panelCollapse'
  | 'reverse';

@Component({
  selector: 'app-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      @switch (name()) {
        @case ('pencil') {
          <path d="M13.5 3.5l3 3-9.5 9.5H4v-3l9.5-9.5z" />
          <path d="M11.5 5.5l3 3" />
        }
        @case ('eraser') {
          <path d="M12.5 4.5l4 4-7.5 7.5H5l-2.5-2.5 10-9z" />
          <path d="M8.5 8.5l4 4" />
          <path d="M10 16h7" />
        }
        @case ('bucket') {
          <path d="M4.5 11.5L10 6l5 5-5.5 5.5a2 2 0 0 1-2.8 0l-2.2-2.2a2 2 0 0 1 0-2.8z" />
          <path d="M8 4l2 2" />
          <path d="M16.5 13.5c0 1.4-1 2.5-1.5 2.5s-1.5-1.1-1.5-2.5c0-.8.8-1.7 1.5-2.5.7.8 1.5 1.7 1.5 2.5z" fill="currentColor" stroke="none" />
        }
        @case ('eyedropper') {
          <path d="M14.5 3.5l2 2-2.5 2.5 1 1-1.5 1.5-1-1-5.5 5.5H4v-3l5.5-5.5-1-1L10 4l1 1 3.5-1.5z" />
        }
        @case ('line') {
          <line x1="4" y1="16" x2="16" y2="4" />
          <circle cx="4" cy="16" r="1.5" fill="currentColor" />
          <circle cx="16" cy="4" r="1.5" fill="currentColor" />
        }
        @case ('rect') {
          <rect x="3.5" y="4.5" width="13" height="11" rx="1" />
        }
        @case ('ellipse') {
          <ellipse cx="10" cy="10" rx="6.5" ry="5" />
        }
        @case ('select') {
          <path d="M4 7V4h3M13 4h3v3M16 13v3h-3M7 16H4v-3" />
          <path d="M9 4h2M16 9v2M9 16h2M4 9v2" />
        }
        @case ('pan') {
          <path d="M10 3v14M3 10h14" />
          <path d="M7.5 5.5L10 3l2.5 2.5M7.5 14.5L10 17l2.5-2.5M5.5 7.5L3 10l2.5 2.5M14.5 7.5L17 10l-2.5 2.5" />
        }
        @case ('undo') {
          <path d="M6.5 7.5H13a3.5 3.5 0 0 1 0 7H9" />
          <path d="M8.5 5L5.5 7.5 8.5 10" />
        }
        @case ('redo') {
          <path d="M13.5 7.5H7a3.5 3.5 0 0 0 0 7h4" />
          <path d="M11.5 5l3 2.5-3 2.5" />
        }
        @case ('grid') {
          <rect x="3" y="3" width="14" height="14" rx="1" />
          <path d="M7.6 3v14M12.3 3v14M3 7.6h14M3 12.3h14" />
        }
        @case ('mirrorX') {
          <path d="M10 3v14" stroke-dasharray="2 2" />
          <path d="M7.5 6L3.5 10l4 4V6z" />
          <path d="M12.5 6l4 4-4 4V6z" fill="currentColor" />
        }
        @case ('mirrorY') {
          <path d="M3 10h14" stroke-dasharray="2 2" />
          <path d="M6 7.5L10 3.5l4 4H6z" />
          <path d="M6 12.5l4 4 4-4H6z" fill="currentColor" />
        }
        @case ('onion') {
          <circle cx="8" cy="10" r="4.5" opacity="0.45" />
          <circle cx="12" cy="10" r="4.5" />
        }
        @case ('play') {
          <polygon points="6,4.5 16,10 6,15.5" fill="currentColor" stroke="none" />
        }
        @case ('pause') {
          <rect x="5" y="4.5" width="3.5" height="11" rx="0.8" fill="currentColor" stroke="none" />
          <rect x="11.5" y="4.5" width="3.5" height="11" rx="0.8" fill="currentColor" stroke="none" />
        }
        @case ('prev') {
          <path d="M12.5 5l-5 5 5 5" />
        }
        @case ('next') {
          <path d="M7.5 5l5 5-5 5" />
        }
        @case ('first') {
          <path d="M5 5v10M14 5l-5 5 5 5" />
        }
        @case ('last') {
          <path d="M15 5v10M6 5l5 5-5 5" />
        }
        @case ('plus') {
          <path d="M10 4v12M4 10h12" />
        }
        @case ('copy') {
          <rect x="7" y="7" width="9" height="9" rx="1.2" />
          <path d="M4.5 13V5.5A1.5 1.5 0 0 1 6 4h7.5" />
        }
        @case ('trash') {
          <path d="M4.5 6h11M8 6V4.2h4V6M6.5 6l.7 10h5.6l.7-10" />
        }
        @case ('eye') {
          <path d="M2.5 10s3-5 7.5-5 7.5 5 7.5 5-3 5-7.5 5-7.5-5-7.5-5z" />
          <circle cx="10" cy="10" r="2" />
        }
        @case ('eyeOff') {
          <path d="M3 3l14 14M8.5 5.2A7 7 0 0 1 10 5c4.5 0 7.5 5 7.5 5a13 13 0 0 1-2.5 3M5.3 6.7A13 13 0 0 0 2.5 10s3 5 7.5 5c1 0 2-.2 2.8-.6" />
        }
        @case ('lock') {
          <rect x="4.5" y="9" width="11" height="7.5" rx="1.5" />
          <path d="M7 9V6.8a3 3 0 0 1 6 0V9" />
        }
        @case ('unlock') {
          <rect x="4.5" y="9" width="11" height="7.5" rx="1.5" />
          <path d="M7 9V6.8a3 3 0 0 1 5.6-1.4" />
        }
        @case ('layers') {
          <polygon points="10,3.5 17,7.5 10,11.5 3,7.5" />
          <path d="M3 11.2l7 4 7-4M3 14.5l7 3.5 7-3.5" />
        }
        @case ('component') {
          <polygon points="10,2.5 13.2,5.7 10,8.9 6.8,5.7" />
          <polygon points="14.3,6.8 17.5,10 14.3,13.2 11.1,10" />
          <polygon points="5.7,6.8 8.9,10 5.7,13.2 2.5,10" />
          <polygon points="10,11.1 13.2,14.3 10,17.5 6.8,14.3" />
        }
        @case ('reference') {
          <rect x="3" y="4" width="14" height="12" rx="1.5" />
          <circle cx="7.2" cy="8" r="1.2" fill="currentColor" stroke="none" />
          <path d="M3.5 14l4-4 3 3 2.5-2.5 3.5 3.5" />
        }
        @case ('export') {
          <path d="M10 12V3.5M6.8 6.5L10 3.2l3.2 3.3" />
          <path d="M4 12.5v3a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-3" />
        }
        @case ('save') {
          <path d="M4.5 3.5h9l2.5 2.5v10a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-12a1 1 0 0 1 .5-.5z" />
          <path d="M7 3.5v4h5v-4M7 16.5v-5h6v5" />
        }
        @case ('folder') {
          <path d="M3 5.5A1.5 1.5 0 0 1 4.5 4H8l1.6 1.8h5.9A1.5 1.5 0 0 1 17 7.3v7.2a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5v-9z" />
        }
        @case ('filePlus') {
          <path d="M5 3.5h6.5L15 7v9.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1z" />
          <path d="M10 9.5v4M8 11.5h4" />
        }
        @case ('flipH') {
          <path d="M10 3.5v13M7 6.5L3.5 10 7 13.5V6.5zM13 6.5L16.5 10 13 13.5V6.5z" />
        }
        @case ('flipV') {
          <path d="M3.5 10h13M6.5 7L10 3.5 13.5 7H6.5zM6.5 13L10 16.5 13.5 13H6.5z" />
        }
        @case ('tag') {
          <path d="M3.5 10.5V4.5a1 1 0 0 1 1-1h6l6.2 6.2a1 1 0 0 1 0 1.4l-5.6 5.6a1 1 0 0 1-1.4 0L3.5 10.5z" />
          <circle cx="7.2" cy="7.2" r="1" fill="currentColor" stroke="none" />
        }
        @case ('keyboard') {
          <rect x="2.5" y="5" width="15" height="10" rx="1.5" />
          <path d="M5.5 8.5h1M8.5 8.5h1M11.5 8.5h1M14.5 8.5h0M6.5 12h7" />
        }
        @case ('zoomIn') {
          <circle cx="9" cy="9" r="5" />
          <path d="M13 13l3.5 3.5M9 6.8v4.4M6.8 9h4.4" />
        }
        @case ('zoomOut') {
          <circle cx="9" cy="9" r="5" />
          <path d="M13 13l3.5 3.5M6.8 9h4.4" />
        }
        @case ('fit') {
          <path d="M4 7.5V4h3.5M12.5 4H16v3.5M16 12.5V16h-3.5M7.5 16H4v-3.5" />
        }
        @case ('arrowUp') {
          <path d="M10 15V5M6 9l4-4 4 4" />
        }
        @case ('arrowDown') {
          <path d="M10 5v10M6 11l4 4 4-4" />
        }
        @case ('merge') {
          <path d="M6 4v5l4 4 4-4V4M10 13v3.5" />
        }
        @case ('edit') {
          <path d="M12.8 4.2l3 3-7.8 7.8H5v-3l7.8-7.8z" />
        }
        @case ('sparkles') {
          <path d="M10 3l1.4 4.2L15.6 8.6l-4.2 1.4L10 14.2 8.6 10 4.4 8.6l4.2-1.4L10 3z" />
          <path d="M15.5 13l.6 1.8 1.8.6-1.8.6-.6 1.8-.6-1.8-1.8-.6 1.8-.6.6-1.8z" />
        }
        @case ('close') {
          <path d="M5 5l10 10M15 5L5 15" />
        }
        @case ('swap') {
          <path d="M5 7h10l-2.5-2.5M15 13H5l2.5 2.5" />
        }
        @case ('lasso') {
          <path d="M5 12.2C3.5 10.2 4 6.8 7 5.2c3-1.7 7.4-1.3 8.8 1.3 1.3 2.4-.2 5.8-3.1 7-2.5 1-5.7.5-7.7-1.3z" />
          <circle cx="7.5" cy="14" r="1.4" />
          <path d="M8.2 15.3c.8 1.1 2 1.7 3.3 1.7" />
        }
        @case ('wand') {
          <path d="M4 16l8.5-8.5" />
          <path d="M10.5 6.5l3 3" />
          <path d="M14.5 3v3M13 4.5h3" />
          <path d="M16.5 8.5v2M15.5 9.5h2" />
          <path d="M8.5 3.5v2M7.5 4.5h2" />
        }
        @case ('dither') {
          <rect x="3" y="3" width="3.5" height="3.5" fill="currentColor" stroke="none" />
          <rect x="10" y="3" width="3.5" height="3.5" fill="currentColor" stroke="none" />
          <rect x="6.5" y="6.5" width="3.5" height="3.5" fill="currentColor" stroke="none" />
          <rect x="13.5" y="6.5" width="3.5" height="3.5" fill="currentColor" stroke="none" />
          <rect x="3" y="10" width="3.5" height="3.5" fill="currentColor" stroke="none" />
          <rect x="10" y="10" width="3.5" height="3.5" fill="currentColor" stroke="none" />
          <rect x="6.5" y="13.5" width="3.5" height="3.5" fill="currentColor" stroke="none" />
          <rect x="13.5" y="13.5" width="3.5" height="3.5" fill="currentColor" stroke="none" />
        }
        @case ('shading') {
          <circle cx="10" cy="10" r="6.5" />
          <path d="M10 3.5a6.5 6.5 0 0 1 0 13V3.5z" fill="currentColor" stroke="none" />
        }
        @case ('stamp') {
          <path d="M8 10V7.2a2 2 0 1 1 4 0V10" />
          <rect x="4" y="10" width="12" height="3.5" rx="1" />
          <path d="M5 16.5h10" />
        }
        @case ('collision') {
          <rect x="4" y="4" width="12" height="12" rx="1" stroke-dasharray="2.5 2" />
          <circle cx="10" cy="10" r="2.2" />
          <path d="M10 2.5v3M10 14.5v3M2.5 10h3M14.5 10h3" />
        }
        @case ('pivot') {
          <circle cx="10" cy="10" r="3.5" />
          <circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none" />
          <path d="M10 2.5v4M10 13.5v4M2.5 10h4M13.5 10h4" />
        }
        @case ('slice') {
          <rect x="3" y="3" width="14" height="14" rx="1.2" />
          <path d="M7 3v14M13 3v14M3 7h14M3 13h14" stroke-dasharray="2 1.5" />
        }
        @case ('tiled') {
          <rect x="3" y="3" width="6" height="6" rx="0.8" />
          <rect x="11" y="3" width="6" height="6" rx="0.8" />
          <rect x="3" y="11" width="6" height="6" rx="0.8" />
          <rect x="11" y="11" width="6" height="6" rx="0.8" />
        }
        @case ('rotate') {
          <path d="M15.8 10a5.8 5.8 0 1 1-1.7-4.1" />
          <path d="M16 3.5v3.2h-3.2" />
        }
        @case ('folderOpen') {
          <path d="M3 6A1.5 1.5 0 0 1 4.5 4.5H8l1.4 1.6H15A1.5 1.5 0 0 1 16.5 7.6V9" />
          <path d="M3 14.8l1.6-5.8h12.6l-1.7 5.8a1.2 1.2 0 0 1-1.2.9H4.2A1.2 1.2 0 0 1 3 14.8z" />
        }
        @case ('link') {
          <path d="M8.5 11.5l3-3" />
          <path d="M6.8 9.2L5 11a3 3 0 1 0 4.2 4.2l1.8-1.8" />
          <path d="M13.2 10.8L15 9a3 3 0 1 0-4.2-4.2L9 6.6" />
        }
        @case ('unlink') {
          <path d="M6.8 9.2L5 11a3 3 0 1 0 4.2 4.2l1.8-1.8" />
          <path d="M13.2 10.8L15 9a3 3 0 1 0-4.2-4.2L9 6.6" />
          <path d="M4.5 4.5l2 2M13.5 13.5l2 2" />
        }
        @case ('clipMask') {
          <path d="M5 4v5.5a1.5 1.5 0 0 0 1.5 1.5H9" />
          <path d="M7.2 8.8L9.5 11l-2.3 2.2" />
          <rect x="11" y="6.5" width="6" height="9" rx="1" />
        }
        @case ('history') {
          <path d="M4.2 10a5.8 5.8 0 1 0 1.7-4.1L4 7.8" />
          <path d="M4 4.5v3.3h3.3" />
          <path d="M10 7v3.2l2.2 1.4" />
        }
        @case ('help') {
          <circle cx="10" cy="10" r="7" />
          <path d="M7.8 7.8a2.2 2.2 0 1 1 3.4 1.9c-.8.5-1.2.9-1.2 1.8" />
          <circle cx="10" cy="14.2" r="0.9" fill="currentColor" stroke="none" />
        }
        @case ('globe') {
          <circle cx="10" cy="10" r="6.8" />
          <ellipse cx="10" cy="10" rx="3.1" ry="6.8" />
          <path d="M3.5 10h13M4.6 6.8h10.8M4.6 13.2h10.8" />
        }
        @case ('import') {
          <path d="M10 3.5V12M6.8 8.8L10 12.1l3.2-3.3" />
          <path d="M4 12.5v3a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-3" />
        }
        @case ('palette') {
          <path d="M10 3.2a6.8 6.8 0 1 0 0 13.6h1.2a1.6 1.6 0 0 0 1.1-2.7 1.6 1.6 0 0 1 1.1-2.7h1.4a2 2 0 0 0 2-2A6.2 6.2 0 0 0 10 3.2z" />
          <circle cx="7" cy="8.2" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="10" cy="6.6" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="13" cy="8.2" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="6.8" cy="11.5" r="0.9" fill="currentColor" stroke="none" />
        }
        @case ('windowFloat') {
          <path d="M11 4h5v5" />
          <path d="M10 10l6-6" />
          <path d="M15.5 12v3a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5h3" />
        }
        @case ('panelCollapse') {
          <rect x="3" y="3.5" width="14" height="13" rx="1.5" />
          <path d="M12.5 3.5v13" />
          <path d="M8.5 7.5L6.2 10l2.3 2.5" />
        }
        @case ('reverse') {
          <path d="M4 7h11.5M12.8 4.5L15.5 7l-2.7 2.5" />
          <path d="M16 13H4.5M7.2 10.5L4.5 13l2.7 2.5" />
        }
      }
    </svg>
  `,
  styles: [`
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      line-height: 0;
    }
  `],
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly size = input<number>(16);
}
