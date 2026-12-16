import { BlendMode, LineCapStyle, PDFDocument, PDFFont, PDFPage, StandardFonts, degrees, rgb } from 'pdf-lib';
import {
  Ann,
  FontFamily,
  MARKS_ATTACHMENT,
  MarksFile,
  ORIGINAL_ATTACHMENT,
  TextAnn,
} from '../types';
import { BASELINE, LINE_HEIGHT, arrowGeom, ellipsePoints, fontCss, textSize } from './geometry';

const hexColor = (c: string) => {
  const n = parseInt(c.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const FONT_MAP: Record<FontFamily, [StandardFonts, StandardFonts]> = {
  helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold],
};

type Pt = [number, number];

/** Maps a point from the on-screen page space (top-left origin, rotation applied) to PDF user space. */
function pageMapper(page: PDFPage) {
  const box = page.getCropBox();
  const { x: ox, y: oy, width: W, height: H } = box;
  const r = ((Math.round(page.getRotation().angle) % 360) + 360) % 360;
  const map = (vx: number, vy: number): Pt => {
    switch (r) {
      case 90:
        return [ox + vy, oy + vx];
      case 180:
        return [ox + W - vx, oy + vy];
      case 270:
        return [ox + W - vy, oy + H - vx];
      default:
        return [ox + vx, oy + H - vy];
    }
  };
  return { map, rotation: r };
}

export async function textToPng(a: TextAnn, scale = 3): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  const size = textSize(a);
  const canvas = document.createElement('canvas');
  const w = Math.ceil(size.w + 4);
  const h = Math.ceil(size.h + 2);
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.font = `${a.bold ? 'bold ' : ''}${a.fontSize}px ${fontCss(a.font)}`;
  ctx.fillStyle = a.color;
  ctx.textBaseline = 'alphabetic';
  a.text.split('\n').forEach((line, i) => {
    ctx.fillText(line, 0, (BASELINE + i * LINE_HEIGHT) * a.fontSize);
  });
  const blob: Blob = await new Promise((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not render text'))), 'image/png'),
  );
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h };
}

export interface BuildOptions {
  /** Keep the original + marks inside the file so marks can be removed after reopening. */
  keepEditable: boolean;
}

export async function buildPdf(original: Uint8Array, anns: Ann[], opts: BuildOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original, { ignoreEncryption: true, updateMetadata: false });
  const pages = doc.getPages();
  const fontCache = new Map<string, PDFFont>();
  const getFont = async (family: FontFamily, bold: boolean) => {
    const key = family + (bold ? '-b' : '');
    let f = fontCache.get(key);
    if (!f) {
      f = await doc.embedFont(FONT_MAP[family][bold ? 1 : 0]);
      fontCache.set(key, f);
    }
    return f;
  };

  for (const a of anns) {
    const page = pages[a.page];
    if (!page) continue;
    const { map, rotation } = pageMapper(page);

    const pathOf = (pts: Pt[], close: boolean) =>
      pts
        .map(([vx, vy], i) => {
          const [ux, uy] = map(vx, vy);
          // drawSvgPath works in a y-down system anchored at (0,0), so feed it -y
          return `${i ? 'L' : 'M'}${ux.toFixed(3)} ${(-uy).toFixed(3)}`;
        })
        .join(' ') + (close ? ' Z' : '');

    const fill = (pts: Pt[], color: string, opacity = 1, blend?: BlendMode) =>
      page.drawSvgPath(pathOf(pts, true), {
        x: 0,
        y: 0,
        color: hexColor(color),
        opacity,
        ...(blend ? { blendMode: blend } : {}),
      });

    const stroke = (pts: Pt[], close: boolean, color: string, width: number, opacity = 1) =>
      page.drawSvgPath(pathOf(pts, close), {
        x: 0,
        y: 0,
        borderColor: hexColor(color),
        borderWidth: width,
        borderOpacity: opacity,
        borderLineCap: LineCapStyle.Round,
      });

    switch (a.type) {
      case 'highlight': {
        const pts: Pt[] = [
          [a.x, a.y],
          [a.x + a.w, a.y],
          [a.x + a.w, a.y + a.h],
          [a.x, a.y + a.h],
        ];
        fill(pts, a.color, a.opacity, BlendMode.Multiply);
        break;
      }
      case 'hide': {
        if (a.hidden === false) break; // revealed boxes are not painted
        fill(
          [
            [a.x, a.y],
            [a.x + a.w, a.y],
            [a.x + a.w, a.y + a.h],
            [a.x, a.y + a.h],
          ],
          a.color,
        );
        break;
      }
      case 'rect':
        stroke(
          [
            [a.x, a.y],
            [a.x + a.w, a.y],
            [a.x + a.w, a.y + a.h],
            [a.x, a.y + a.h],
          ],
          true,
          a.color,
          a.strokeWidth,
          a.opacity,
        );
        break;
      case 'ellipse':
        stroke(ellipsePoints(a.x, a.y, a.w, a.h), true, a.color, a.strokeWidth, a.opacity);
        break;
      case 'line':
        stroke(
          [
            [a.x1, a.y1],
            [a.x2, a.y2],
          ],
          false,
          a.color,
          a.strokeWidth,
        );
        break;
      case 'arrow': {
        const g = arrowGeom(a);
        stroke(
          [
            [a.x1, a.y1],
            g.shaftEnd,
          ],
          false,
          a.color,
          a.strokeWidth,
        );
        fill(g.head, a.color);
        break;
      }
      case 'pen': {
        const pts: Pt[] = [];
        for (let i = 0; i < a.points.length; i += 2) pts.push([a.points[i], a.points[i + 1]]);
        if (pts.length === 1) pts.push([pts[0][0] + 0.01, pts[0][1]]);
        if (pts.length > 1) stroke(pts, false, a.color, a.strokeWidth, a.opacity);
        break;
      }
      case 'text': {
        if (!a.text.trim()) break;
        const lines = a.text.replace(/\t/g, '    ').split('\n');
        const font = await getFont(a.font, a.bold);
        let encodable = true;
        for (const l of lines) {
          try {
            font.encodeText(l);
          } catch {
            encodable = false;
            break;
          }
        }
        if (encodable) {
          lines.forEach((line, i) => {
            if (!line) return;
            const [ux, uy] = map(a.x, a.y + (BASELINE + i * LINE_HEIGHT) * a.fontSize);
            page.drawText(line, {
              x: ux,
              y: uy,
              size: a.fontSize,
              font,
              color: hexColor(a.color),
              rotate: degrees(rotation),
            });
          });
        } else {
          // Characters outside the standard PDF fonts (Bangla, Arabic, emoji...): embed as an image
          const img = await textToPng(a);
          const png = await doc.embedPng(img.bytes);
          const [ux, uy] = map(a.x, a.y + img.h);
          page.drawImage(png, { x: ux, y: uy, width: img.w, height: img.h, rotate: degrees(rotation) });
        }
        break;
      }
    }
  }

  if (opts.keepEditable) {
    const marks: MarksFile = { app: 'pdf-studio', version: 1, annotations: anns };
    const now = new Date();
    await doc.attach(original, ORIGINAL_ATTACHMENT, {
      mimeType: 'application/pdf',
      description: 'PDF Studio: original file without marks',
      creationDate: now,
      modificationDate: now,
    });
    await doc.attach(new TextEncoder().encode(JSON.stringify(marks)), MARKS_ATTACHMENT, {
      mimeType: 'application/json',
      description: 'PDF Studio: editable marks',
      creationDate: now,
      modificationDate: now,
    });
  }

  return doc.save({ useObjectStreams: true });
}
