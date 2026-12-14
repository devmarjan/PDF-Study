# PDF Editor (study project)

A simple PDF editor that runs 100% in the browser. No server, no database, no limits
on the number or size of files (only your device memory).

## Features
- Open any PDF (button or drag & drop)
- **Text**: click anywhere on any page and type (Bangla/English both work)
- **Highlight**: drag to highlight with any color
- **Hide**: drag a box over text to cover it; **Show/Hide** it again any time
  (double-click the box, or use the "Hidden boxes" list on the right, or Show all / Hide all)
- Move / resize / delete / change color and size, Undo / Redo (Ctrl+Z / Ctrl+Y)
- **Save** (Ctrl+S)
  - Chrome / Edge: you choose the file once, then every Save **overwrites that same file** (no new copies)
  - Other browsers: downloads a PDF with the same file name
- Hide boxes are stored inside the saved PDF, so when you open the saved PDF again
  you can still show the hidden text.

## Deploy
1. Push this folder to GitHub.
2. On vercel.com: **Add New → Project →** import the repo.
3. Framework Preset: **Other**. Leave Build Command and Output Directory empty. Deploy.

It is a plain static site (`index.html`, `style.css`, `app.js`). pdf.js and pdf-lib load from a CDN.

## Notes
- A hide box only covers text visually; the text still exists under it in the PDF file.
  Don't use it for real secrets.
- Added text is saved as an image, so it is not selectable in the saved PDF.
- Pages with a rotation set in the PDF may place edits wrongly.
- The saved file is larger than the original because the original is embedded inside it.
