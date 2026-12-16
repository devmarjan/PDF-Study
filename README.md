# PDF Studio

A browser-based PDF editor. Everything runs on the user's device, nothing is uploaded.

## Features

- Open any PDF (button, or drag and drop). No file-count or page limits.
- Tools: select/move/resize, text, highlight, freehand draw, line, arrow, rectangle, ellipse, hide/reveal box.
- Colour, thickness, opacity, font, size and bold controls. Hold Shift to snap lines and arrows to 15 degree steps.
- Hide text with a cover box, then reveal it again with the eye button (editor, marks list or toolbar).
- Undo / redo, keyboard shortcuts, zoom (Ctrl + wheel), page thumbnails, list of all marks.
- Save writes back into the same file in Chromium based browsers (File System Access API). In other browsers it downloads the PDF with the same file name.
- "Keep marks removable" (on by default): the original PDF and the marks are stored inside the saved file. When you open it again, every mark is still editable and removable.
- Text with non-Latin characters (for example Bangla) is saved as an image so it always displays correctly.

## Run locally

```bash
npm install
npm run dev
```

## Build

```bash
npm run build     # output in dist/
npm run preview
```

## Deploy

1. Push this folder to a GitHub repository.
2. In Vercel choose "Add New Project", import the repository.
3. Framework preset: Vite (detected automatically). Build command `npm run build`, output directory `dist`. Deploy.

## Notes

- The hide box is a visual cover. The text underneath is still inside the PDF, so do not rely on it for secure redaction.
- Password protected PDFs are not supported.
- Shortcuts: V select, T text, H highlight, P draw, L line, A arrow, R rectangle, O ellipse, X hide, Ctrl+Z / Ctrl+Y undo / redo, Ctrl+S save, Ctrl+O open, Delete remove selected, arrow keys nudge.

## Tech

React + TypeScript + Vite, PDF.js for rendering, pdf-lib for writing the PDF, lucide-react for icons.
