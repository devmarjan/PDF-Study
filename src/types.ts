export type Tool =
  | 'select'
  | 'text'
  | 'highlight'
  | 'pen'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'hide';

export type FontFamily = 'helvetica' | 'times' | 'courier';

interface Base {
  id: string;
  /** zero based page index */
  page: number;
  color: string;
}

export interface TextAnn extends Base {
  type: 'text';
  x: number;
  y: number;
  text: string;
  fontSize: number;
  font: FontFamily;
  bold: boolean;
}

export interface BoxAnn extends Base {
  type: 'highlight' | 'rect' | 'ellipse' | 'hide';
  x: number;
  y: number;
  w: number;
  h: number;
  strokeWidth: number;
  opacity: number;
  /** only for "hide": true = covered, false = revealed */
  hidden?: boolean;
}

export interface LineAnn extends Base {
  type: 'line' | 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeWidth: number;
}

export interface PenAnn extends Base {
  type: 'pen';
  /** flat list: x0,y0,x1,y1,... */
  points: number[];
  strokeWidth: number;
  opacity: number;
}

export type Ann = TextAnn | BoxAnn | LineAnn | PenAnn;

export interface Style {
  color: string;
  strokeWidth: number;
  opacity: number;
  fontSize: number;
  font: FontFamily;
  bold: boolean;
}

export interface PageSize {
  w: number;
  h: number;
}

export interface MarksFile {
  app: 'pdf-studio';
  version: 1;
  annotations: Ann[];
}

export const ORIGINAL_ATTACHMENT = 'pdfstudio-original.pdf';
export const MARKS_ATTACHMENT = 'pdfstudio-marks.json';
