import type { Style, Tool } from '../types';

const base: Style = { color: '#111827', strokeWidth: 2.5, opacity: 1, fontSize: 16, font: 'helvetica', bold: false };

export const DEFAULT_STYLES: Record<Tool, Style> = {
  select: { ...base },
  text: { ...base, color: '#111827', fontSize: 16 },
  highlight: { ...base, color: '#FFE45C', opacity: 0.55 },
  pen: { ...base, color: '#E11D48', strokeWidth: 2.5 },
  line: { ...base, color: '#2563EB', strokeWidth: 2.5 },
  arrow: { ...base, color: '#E11D48', strokeWidth: 3 },
  rect: { ...base, color: '#2563EB', strokeWidth: 2.5 },
  ellipse: { ...base, color: '#16A34A', strokeWidth: 2.5 },
  hide: { ...base, color: '#111827' },
};

export const SWATCHES = [
  '#111827',
  '#E11D48',
  '#F97316',
  '#FFE45C',
  '#22C55E',
  '#06B6D4',
  '#2563EB',
  '#7C3AED',
  '#EC4899',
  '#FFFFFF',
];

export const TOOL_INFO: { id: Tool; label: string; key: string; hint: string }[] = [
  { id: 'select', label: 'Select', key: 'V', hint: 'Click a mark to select, move or resize it' },
  { id: 'text', label: 'Text', key: 'T', hint: 'Click anywhere on the page and type' },
  { id: 'highlight', label: 'Highlight', key: 'H', hint: 'Drag over text to highlight it' },
  { id: 'pen', label: 'Draw', key: 'P', hint: 'Draw freehand' },
  { id: 'line', label: 'Line', key: 'L', hint: 'Drag to draw a line (hold Shift to snap the angle)' },
  { id: 'arrow', label: 'Arrow', key: 'A', hint: 'Drag to draw an arrow (hold Shift to snap the angle)' },
  { id: 'rect', label: 'Rectangle', key: 'R', hint: 'Drag to draw a rectangle' },
  { id: 'ellipse', label: 'Ellipse', key: 'O', hint: 'Drag to draw an ellipse' },
  { id: 'hide', label: 'Hide', key: 'X', hint: 'Drag over content to cover it. Use the eye button to show it again' },
];
