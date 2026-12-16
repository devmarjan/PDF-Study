import type { Ann, FontFamily, TextAnn } from '../types';

export const LINE_HEIGHT = 1.25;
export const BASELINE = 0.97;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function fontCss(font: FontFamily): string {
  switch (font) {
    case 'times':
      return '"Times New Roman", Times, "Noto Serif", serif';
    case 'courier':
      return '"Courier New", Courier, "Liberation Mono", monospace';
    default:
      return 'Arial, Helvetica, "Noto Sans", "Noto Sans Bengali", sans-serif';
  }
}

let measureCtx: CanvasRenderingContext2D | null = null;

export function textSize(a: Pick<TextAnn, 'text' | 'fontSize' | 'font' | 'bold'>): { w: number; h: number } {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const ctx = measureCtx!;
  ctx.font = `${a.bold ? 'bold ' : ''}${a.fontSize}px ${fontCss(a.font)}`;
  const lines = a.text.split('\n');
  let w = 0;
  for (const l of lines) w = Math.max(w, ctx.measureText(l || ' ').width);
  return { w: Math.max(w, a.fontSize * 0.6), h: lines.length * a.fontSize * LINE_HEIGHT };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function bounds(a: Ann): Rect {
  switch (a.type) {
    case 'text': {
      const s = textSize(a);
      return { x: a.x, y: a.y, w: s.w, h: s.h };
    }
    case 'line':
    case 'arrow': {
      const x = Math.min(a.x1, a.x2);
      const y = Math.min(a.y1, a.y2);
      return { x, y, w: Math.abs(a.x2 - a.x1), h: Math.abs(a.y2 - a.y1) };
    }
    case 'pen': {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (let i = 0; i < a.points.length; i += 2) {
        minX = Math.min(minX, a.points[i]);
        maxX = Math.max(maxX, a.points[i]);
        minY = Math.min(minY, a.points[i + 1]);
        maxY = Math.max(maxY, a.points[i + 1]);
      }
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    default:
      return { x: a.x, y: a.y, w: a.w, h: a.h };
  }
}

export function translate(a: Ann, dx: number, dy: number): Ann {
  switch (a.type) {
    case 'text':
      return { ...a, x: a.x + dx, y: a.y + dy };
    case 'line':
    case 'arrow':
      return { ...a, x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy };
    case 'pen':
      return { ...a, points: a.points.map((v, i) => v + (i % 2 === 0 ? dx : dy)) };
    default:
      return { ...a, x: a.x + dx, y: a.y + dy };
  }
}

/** Geometry of an arrow: where the shaft ends and the three points of the head. */
export function arrowGeom(a: { x1: number; y1: number; x2: number; y2: number; strokeWidth: number }) {
  const dx = a.x2 - a.x1;
  const dy = a.y2 - a.y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(Math.max(10, a.strokeWidth * 4.2), len * 0.8);
  const half = head * 0.42;
  const bx = a.x2 - ux * head;
  const by = a.y2 - uy * head;
  return {
    shaftEnd: [bx + ux * head * 0.2, by + uy * head * 0.2] as [number, number],
    head: [
      [a.x2, a.y2],
      [bx - uy * half, by + ux * half],
      [bx + uy * half, by - ux * half],
    ] as [number, number][],
  };
}

export function ellipsePoints(x: number, y: number, w: number, h: number, n = 72): [number, number][] {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push([cx + (w / 2) * Math.cos(t), cy + (h / 2) * Math.sin(t)]);
  }
  return pts;
}

export function snapAngle(x1: number, y1: number, x2: number, y2: number): [number, number] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const step = Math.PI / 12; // 15 degrees
  const ang = Math.round(Math.atan2(dy, dx) / step) * step;
  return [x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len];
}

export function annLabel(a: Ann): string {
  switch (a.type) {
    case 'text':
      return a.text.trim().replace(/\s+/g, ' ').slice(0, 40) || 'Empty text';
    case 'highlight':
      return 'Highlight';
    case 'pen':
      return 'Drawing';
    case 'line':
      return 'Line';
    case 'arrow':
      return 'Arrow';
    case 'rect':
      return 'Rectangle';
    case 'ellipse':
      return 'Ellipse';
    case 'hide':
      return a.hidden === false ? 'Hidden area (revealed)' : 'Hidden area';
  }
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
