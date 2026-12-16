import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Ann, MARKS_ATTACHMENT, MarksFile, ORIGINAL_ATTACHMENT, PageSize } from '../types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface LoadedPdf {
  pdf: PDFDocumentProxy;
  /** bytes of the file without PDF Studio marks (the real original) */
  bytes: Uint8Array;
  pages: PageSize[];
  /** marks restored from a file previously saved with this app */
  restored: Ann[];
}

async function open(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  // pdf.js transfers the buffer to its worker, so always hand it a copy
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false });
  return task.promise;
}

export async function loadPdf(input: Uint8Array): Promise<LoadedPdf> {
  let bytes = input;
  let pdf = await open(bytes);
  let restored: Ann[] = [];

  try {
    const att = (await pdf.getAttachments()) as Record<string, { content: Uint8Array }> | null;
    if (att && att[ORIGINAL_ATTACHMENT] && att[MARKS_ATTACHMENT]) {
      const marks = JSON.parse(new TextDecoder().decode(att[MARKS_ATTACHMENT].content)) as MarksFile;
      if (marks.app === 'pdf-studio' && Array.isArray(marks.annotations)) {
        const original = new Uint8Array(att[ORIGINAL_ATTACHMENT].content);
        await pdf.destroy();
        bytes = original;
        pdf = await open(bytes);
        restored = marks.annotations;
      }
    }
  } catch {
    /* no usable embedded data - treat as a normal PDF */
  }

  const pages: PageSize[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    pages.push({ w: vp.width, h: vp.height });
  }
  return { pdf, bytes, pages, restored };
}
