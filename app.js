'use strict';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

/* ---------- state ---------- */
const $ = (id) => document.getElementById(id);
const S = {
  pdf: null,          // pdf.js document (for display)
  orig: null,         // Uint8Array of the ORIGINAL pdf (no edits baked in)
  name: '',
  handle: null,       // file handle (lets us overwrite the same file)
  objs: [],           // all edit objects, coordinates in PDF points (top-left origin)
  scale: 1.3,
  tool: 'select',
  sel: null,
  pages: [],
  undo: [], redo: [],
  dirty: false,
  colors: { text: '#000000', highlight: '#ffe600', hide: '#334155' },
  size: 16,
};
const ATT_PDF = 'pdfedit-original.pdf';
const ATT_JSON = 'pdfedit-data.json';
const FONT = '"Noto Sans Bengali","Noto Sans",Arial,"Nirmala UI","Segoe UI",sans-serif';
const HL_ALPHA = 0.4;

const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const snap = () => JSON.stringify(S.objs);
const getObj = (id) => S.objs.find((o) => o.id === id);
const selObj = () => (S.sel ? getObj(S.sel) : null);
const elOf = (id) => document.querySelector('.obj[data-id="' + id + '"]');
const pageOf = (o) => S.pages[o.page - 1];

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function hexToRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

/* ---------- opening files ---------- */
async function openFile(file, handle) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    toast('Please choose a PDF file');
    return;
  }
  if (S.dirty && !confirm('You have unsaved changes. Open another file anyway?')) return;
  try {
    toast('Loading…');
    const bytes = new Uint8Array(await file.arrayBuffer());
    await loadBytes(bytes, file.name, handle || null);
  } catch (err) {
    console.error(err);
    toast('Could not open this PDF (' + (err.message || err) + ')');
  }
}

async function loadBytes(bytes, name, handle) {
  let pdf = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  let orig = bytes;
  let objs = [];

  // If this PDF was saved by this editor, restore the original + edit boxes
  try {
    const att = await pdf.getAttachments();
    if (att && att[ATT_PDF] && att[ATT_JSON]) {
      const data = JSON.parse(new TextDecoder().decode(att[ATT_JSON].content));
      const o2 = new Uint8Array(att[ATT_PDF].content);
      const pdf2 = await pdfjsLib.getDocument({ data: o2.slice() }).promise;
      pdf.destroy();
      pdf = pdf2;
      orig = o2;
      objs = data.objs || [];
    }
  } catch (e) {
    console.warn('Could not restore previous edits', e);
  }

  if (S.pdf) S.pdf.destroy();
  Object.assign(S, { pdf, orig, name, handle, objs, sel: null, undo: [], redo: [], dirty: false });
  $('fileName').textContent = name;
  $('drop').style.display = 'none';
  await buildPages();
  $('viewer').scrollTop = 0;
  toast(objs.length ? 'Opened with your earlier edits' : 'PDF opened');
}

/* ---------- page building / lazy rendering ---------- */
let observer = null;

async function buildPages() {
  const host = $('pages');
  host.innerHTML = '';
  S.pages = [];
  for (let i = 1; i <= S.pdf.numPages; i++) {
    const page = await S.pdf.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const el = document.createElement('div');
    el.className = 'page';
    const canvas = document.createElement('canvas');
    const layer = document.createElement('div');
    layer.className = 'layer';
    el.append(canvas, layer);
    host.append(el);
    const p = { num: i, page, w: vp.width, h: vp.height, el, canvas, layer, token: 0, on: false, task: null };
    el.__p = p;
    S.pages.push(p);
    bindLayer(p);
  }
  layout();
  refreshAll();
}

function layout() {
  if (observer) observer.disconnect();
  for (const p of S.pages) {
    p.token++;
    try { p.task && p.task.cancel(); } catch (e) { /* ignore */ }
    p.on = false;
    p.canvas.width = 0;
    p.el.style.width = p.w * S.scale + 'px';
    p.el.style.height = p.h * S.scale + 'px';
  }
  observer = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        const p = en.target.__p;
        if (en.isIntersecting) renderPage(p);
        else unrender(p);
      }
    },
    { root: $('viewer'), rootMargin: '800px 0px' }
  );
  S.pages.forEach((p) => observer.observe(p.el));
  $('zoomLabel').textContent = Math.round(S.scale * 100) + '%';
}

async function renderPage(p) {
  if (p.on) return;
  p.on = true;
  const token = ++p.token;
  const vp = p.page.getViewport({ scale: S.scale });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const c = p.canvas;
  c.width = Math.floor(vp.width * dpr);
  c.height = Math.floor(vp.height * dpr);
  c.style.width = vp.width + 'px';
  c.style.height = vp.height + 'px';
  try {
    p.task = p.page.render({
      canvasContext: c.getContext('2d'),
      viewport: vp,
      transform: [dpr, 0, 0, dpr, 0, 0],
    });
    await p.task.promise;
  } catch (e) {
    if (token === p.token) p.on = false;
  }
}

function unrender(p) {
  if (!p.on) return;
  p.token++;
  try { p.task && p.task.cancel(); } catch (e) { /* ignore */ }
  p.canvas.width = 0;
  p.on = false;
}

/* ---------- drawing the edit objects ---------- */
function makeEl(o) {
  const d = document.createElement('div');
  d.className = 'obj ' + o.type;
  d.dataset.id = o.id;
  const k = S.scale;
  d.style.left = o.x * k + 'px';
  d.style.top = o.y * k + 'px';
  if (o.type === 'text') {
    d.textContent = o.text;
    d.style.fontSize = o.size * k + 'px';
    d.style.color = o.color;
  } else {
    d.style.width = o.w * k + 'px';
    d.style.height = o.h * k + 'px';
    if (o.type === 'highlight') {
      d.style.background = hexToRgba(o.color, HL_ALPHA);
    } else {
      d.style.background = o.color;
      d.classList.toggle('open', !o.covered);
    }
    const h = document.createElement('i');
    h.className = 'h';
    d.append(h);
  }
  if (S.sel === o.id) d.classList.add('sel');
  return d;
}

function refreshPage(p) {
  p.layer.innerHTML = '';
  for (const o of S.objs) if (o.page === p.num) p.layer.append(makeEl(o));
}

function refreshAll() {
  S.pages.forEach(refreshPage);
  renderList();
  syncUI();
}

/* ---------- selection & UI sync ---------- */
function select(id) {
  S.sel = id;
  document.querySelectorAll('.obj.sel').forEach((e) => e.classList.remove('sel'));
  if (id) {
    const e = elOf(id);
    if (e) e.classList.add('sel');
  }
  syncUI();
}

function syncUI() {
  const o = selObj();
  $('saveBtn').disabled = !S.pdf;
  $('delBtn').disabled = !o;
  $('toggleBtn').disabled = !(o && o.type === 'hide');
  $('undoBtn').disabled = !S.undo.length;
  $('redoBtn').disabled = !S.redo.length;
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === S.tool));
  document.body.dataset.tool = S.tool;

  const colorInput = $('color');
  const sizeInput = $('size');
  if (o) {
    colorInput.value = o.color;
    colorInput.disabled = false;
    if (o.type === 'text') sizeInput.value = o.size;
    $('sizeWrap').style.display = o.type === 'text' ? '' : 'none';
  } else {
    colorInput.disabled = S.tool === 'select';
    if (S.colors[S.tool]) colorInput.value = S.colors[S.tool];
    sizeInput.value = S.size;
    $('sizeWrap').style.display = S.tool === 'text' || S.tool === 'select' ? '' : 'none';
    sizeInput.disabled = S.tool === 'select';
  }
  if (o && o.type === 'text') sizeInput.disabled = false;
}

/* ---------- history ---------- */
function commit(before) {
  S.undo.push(before);
  if (S.undo.length > 200) S.undo.shift();
  S.redo = [];
  S.dirty = true;
  syncUI();
}
function afterHistory() {
  if (S.sel && !getObj(S.sel)) S.sel = null;
  S.dirty = true;
  refreshAll();
}
function undo() {
  if (!S.undo.length) return;
  S.redo.push(snap());
  S.objs = JSON.parse(S.undo.pop());
  afterHistory();
}
function redo() {
  if (!S.redo.length) return;
  S.undo.push(snap());
  S.objs = JSON.parse(S.redo.pop());
  afterHistory();
}

/* ---------- pointer helpers ---------- */
function toPt(p, e) {
  const r = p.layer.getBoundingClientRect();
  return {
    x: clamp((e.clientX - r.left) / S.scale, 0, p.w),
    y: clamp((e.clientY - r.top) / S.scale, 0, p.h),
  };
}
function track(onMove, onUp) {
  const mv = (ev) => onMove(ev);
  const up = (ev) => {
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    onUp(ev);
  };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function bindLayer(p) {
  p.layer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest('.obj');
    if (el && el.isContentEditable) return;
    const o = el ? getObj(el.dataset.id) : null;

    if (S.tool === 'select') {
      if (!o) { select(null); return; }
      e.preventDefault();
      select(o.id);
      if (e.target.classList.contains('h')) startResize(p, o, e);
      else startMove(p, o, e);
      return;
    }
    e.preventDefault();
    if (S.tool === 'text') {
      if (o && o.type === 'text') { select(o.id); startEdit(o); }
      else createText(p, toPt(p, e));
      return;
    }
    startCreate(p, toPt(p, e), S.tool);
  });

  p.layer.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.obj');
    if (!el) return;
    const o = getObj(el.dataset.id);
    if (!o) return;
    if (o.type === 'text') { select(o.id); startEdit(o); }
    else if (o.type === 'hide') toggle(o);
  });
}

function startMove(p, o, e) {
  const el = elOf(o.id);
  const sx = e.clientX, sy = e.clientY, ox = o.x, oy = o.y;
  const before = snap();
  let moved = false;
  track(
    (ev) => {
      const dx = (ev.clientX - sx) / S.scale;
      const dy = (ev.clientY - sy) / S.scale;
      if (!moved && Math.hypot(dx, dy) * S.scale < 3) return;
      moved = true;
      o.x = clamp(ox + dx, 0, p.w - 10);
      o.y = clamp(oy + dy, 0, p.h - 10);
      el.style.left = o.x * S.scale + 'px';
      el.style.top = o.y * S.scale + 'px';
    },
    () => { if (moved) commit(before); }
  );
}

function startResize(p, o, e) {
  const el = elOf(o.id);
  const sx = e.clientX, sy = e.clientY, ow = o.w, oh = o.h;
  const before = snap();
  let moved = false;
  track(
    (ev) => {
      moved = true;
      o.w = clamp(ow + (ev.clientX - sx) / S.scale, 6, p.w - o.x);
      o.h = clamp(oh + (ev.clientY - sy) / S.scale, 6, p.h - o.y);
      el.style.width = o.w * S.scale + 'px';
      el.style.height = o.h * S.scale + 'px';
    },
    () => { if (moved) commit(before); }
  );
}

function startCreate(p, pt, type) {
  const o = { id: uid(), type, page: p.num, x: pt.x, y: pt.y, w: 0, h: 0, color: S.colors[type] };
  if (type === 'hide') o.covered = true;
  const el = makeEl(o);
  el.style.pointerEvents = 'none';
  p.layer.append(el);
  const before = snap();
  const x0 = pt.x, y0 = pt.y;
  track(
    (ev) => {
      const q = toPt(p, ev);
      o.x = Math.min(x0, q.x);
      o.y = Math.min(y0, q.y);
      o.w = Math.abs(q.x - x0);
      o.h = Math.abs(q.y - y0);
      el.style.left = o.x * S.scale + 'px';
      el.style.top = o.y * S.scale + 'px';
      el.style.width = o.w * S.scale + 'px';
      el.style.height = o.h * S.scale + 'px';
    },
    () => {
      if (o.w < 4 || o.h < 4) { el.remove(); return; }
      S.objs.push(o);
      commit(before);
      S.sel = o.id;
      refreshPage(p);
      renderList();
      syncUI();
    }
  );
}

/* ---------- text objects ---------- */
function createText(p, pt) {
  const before = snap();
  const o = { id: uid(), type: 'text', page: p.num, x: pt.x, y: pt.y, text: '', size: S.size, color: S.colors.text };
  S.objs.push(o);
  S.sel = o.id;
  refreshPage(p);
  syncUI();
  startEdit(o, before, true);
}

function startEdit(o, before, isNew) {
  before = before || snap();
  const el = elOf(o.id);
  if (!el) return;
  el.contentEditable = 'plaintext-only';
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  el.classList.add('editing');
  el.focus();
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);

  el.addEventListener('paste', (ev) => {
    ev.preventDefault();
    document.execCommand('insertText', false, ev.clipboardData.getData('text/plain'));
  });
  el.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') el.blur();
    ev.stopPropagation();
  });
  const done = () => {
    el.removeEventListener('blur', done);
    el.contentEditable = 'false';
    el.classList.remove('editing');
    const t = el.innerText.replace(/\n+$/, '');
    const pg = pageOf(o);
    if (!t.trim()) {
      S.objs = S.objs.filter((x) => x !== o);
      if (S.sel === o.id) S.sel = null;
      if (!isNew) commit(before);
    } else if (t !== o.text) {
      o.text = t;
      commit(before);
    }
    refreshPage(pg);
    renderList();
    syncUI();
  };
  el.addEventListener('blur', done);
}

/* ---------- actions ---------- */
function toggle(o) {
  const before = snap();
  o.covered = !o.covered;
  commit(before);
  refreshPage(pageOf(o));
  renderList();
}
function removeSel() {
  const o = selObj();
  if (!o) return;
  const before = snap();
  S.objs = S.objs.filter((x) => x !== o);
  S.sel = null;
  commit(before);
  refreshPage(pageOf(o));
  renderList();
  syncUI();
}
function setAllHidden(covered) {
  const hs = S.objs.filter((o) => o.type === 'hide' && o.covered !== covered);
  if (!hs.length) return;
  const before = snap();
  hs.forEach((o) => (o.covered = covered));
  commit(before);
  refreshAll();
}
function goTo(o) {
  select(o.id);
  const e = elOf(o.id);
  if (e) e.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function renderList() {
  const ul = $('hlist');
  ul.innerHTML = '';
  const hs = S.objs
    .filter((o) => o.type === 'hide')
    .sort((a, b) => a.page - b.page || a.y - b.y);
  $('hcount').textContent = hs.length;
  if (!hs.length) {
    ul.innerHTML = '<li class="empty">No hide boxes yet. Pick the Hide tool and drag over some text.</li>';
    return;
  }
  hs.forEach((o, i) => {
    const li = document.createElement('li');
    const lab = document.createElement('button');
    lab.className = 'lab';
    lab.textContent = `Page ${o.page} · #${i + 1}`;
    lab.onclick = () => goTo(o);
    const st = document.createElement('button');
    st.className = 'btn small';
    st.textContent = o.covered ? 'Show' : 'Hide';
    st.onclick = () => toggle(o);
    li.append(lab, st);
    ul.append(li);
  });
}

/* ---------- export / save ---------- */
function textToPng(o) {
  const sc = 3, lh = 1.25;
  const lines = o.text.split('\n');
  const font = `${o.size * sc}px ${FONT}`;
  const m = document.createElement('canvas').getContext('2d');
  m.font = font;
  const w = Math.max(1, Math.ceil(Math.max(...lines.map((l) => m.measureText(l).width)))) + 4;
  const h = Math.max(1, Math.ceil(lines.length * o.size * lh * sc));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.font = font;
  g.fillStyle = o.color;
  g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, 0, (i + 0.5) * o.size * lh * sc));
  return new Promise((res) =>
    c.toBlob(async (b) => res({ bytes: new Uint8Array(await b.arrayBuffer()), w: w / sc, h: h / sc }), 'image/png')
  );
}

async function buildPdf() {
  const { PDFDocument, rgb } = PDFLib;
  const toRgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  };
  try { await document.fonts.load(`16px ${FONT}`, S.objs.map((o) => o.text || '').join('')); } catch (e) { /* ignore */ }

  const doc = await PDFDocument.load(S.orig, { ignoreEncryption: true });
  const pages = doc.getPages();
  for (const o of S.objs) {
    const page = pages[o.page - 1];
    if (!page) continue;
    const cb = page.getCropBox();
    const X = cb.x + o.x;
    if (o.type === 'highlight') {
      page.drawRectangle({ x: X, y: cb.y + cb.height - o.y - o.h, width: o.w, height: o.h, color: toRgb(o.color), opacity: HL_ALPHA });
    } else if (o.type === 'hide' && o.covered) {
      page.drawRectangle({ x: X, y: cb.y + cb.height - o.y - o.h, width: o.w, height: o.h, color: toRgb(o.color) });
    } else if (o.type === 'text' && o.text.trim()) {
      const img = await textToPng(o);
      const png = await doc.embedPng(img.bytes);
      page.drawImage(png, { x: X, y: cb.y + cb.height - o.y - img.h, width: img.w, height: img.h });
    }
  }
  // keep the original + edit data inside the file so hide boxes can be shown again later
  await doc.attach(S.orig, ATT_PDF, { mimeType: 'application/pdf', description: 'Original PDF (for re-editing)' });
  await doc.attach(new TextEncoder().encode(JSON.stringify({ v: 1, objs: S.objs })), ATT_JSON, {
    mimeType: 'application/json',
    description: 'Edit data',
  });
  return doc.save();
}

function downloadBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

let saving = false;
async function save() {
  if (!S.pdf || saving) return;
  saving = true;
  $('saveBtn').disabled = true;
  try {
    // First save in Chrome/Edge: pick the target once, then every save overwrites the same file
    if (!S.handle && window.showSaveFilePicker) {
      try {
        S.handle = await window.showSaveFilePicker({
          suggestedName: S.name,
          types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
        });
      } catch (e) {
        if (e.name === 'AbortError') return;
        S.handle = null;
      }
    }
    toast('Saving…');
    const bytes = await buildPdf();
    if (S.handle) {
      try {
        const w = await S.handle.createWritable();
        await w.write(bytes);
        await w.close();
        S.dirty = false;
        toast('Saved (same file updated)');
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
        console.warn('Direct save failed, downloading instead', e);
        S.handle = null;
      }
    }
    downloadBytes(bytes, S.name);
    S.dirty = false;
    toast('Downloaded ' + S.name);
  } catch (err) {
    console.error(err);
    toast('Save failed: ' + (err.message || err));
  } finally {
    saving = false;
    syncUI();
  }
}

/* ---------- wiring ---------- */
$('openBtn').onclick = async () => {
  if (window.showOpenFilePicker) {
    try {
      const [h] = await window.showOpenFilePicker({
        types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
      });
      openFile(await h.getFile(), h);
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  $('fileInput').click();
};
$('fileInput').onchange = (e) => {
  openFile(e.target.files[0], null);
  e.target.value = '';
};

const viewer = $('viewer');
viewer.addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
viewer.addEventListener('dragleave', () => $('drop').classList.remove('over'));
viewer.addEventListener('drop', async (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  const f0 = e.dataTransfer.files[0];
  const it = e.dataTransfer.items && e.dataTransfer.items[0];
  let h = null, f = null;
  if (it && it.getAsFileSystemHandle) {
    try {
      const fh = await it.getAsFileSystemHandle();
      if (fh && fh.kind === 'file') { h = fh; f = await fh.getFile(); }
    } catch (err) { /* ignore */ }
  }
  openFile(f || f0, h);
});

document.querySelectorAll('.tool').forEach((b) => {
  b.onclick = () => {
    S.tool = b.dataset.tool;
    if (S.tool !== 'select') S.sel = null;
    refreshAll();
  };
});

let colorBefore = null, sizeBefore = null;
$('color').addEventListener('input', (e) => {
  const v = e.target.value;
  const o = selObj();
  if (o) {
    if (!colorBefore) colorBefore = snap();
    o.color = v;
    S.colors[o.type] = v;
    refreshPage(pageOf(o));
  } else if (S.colors[S.tool]) {
    S.colors[S.tool] = v;
  }
});
$('color').addEventListener('change', () => {
  if (colorBefore) { commit(colorBefore); colorBefore = null; }
});
$('size').addEventListener('input', (e) => {
  const v = clamp(parseInt(e.target.value, 10) || 16, 6, 200);
  const o = selObj();
  if (o && o.type === 'text') {
    if (!sizeBefore) sizeBefore = snap();
    o.size = v;
    S.size = v;
    refreshPage(pageOf(o));
  } else {
    S.size = v;
  }
});
$('size').addEventListener('change', () => {
  if (sizeBefore) { commit(sizeBefore); sizeBefore = null; }
});

$('toggleBtn').onclick = () => { const o = selObj(); if (o && o.type === 'hide') toggle(o); };
$('delBtn').onclick = removeSel;
$('undoBtn').onclick = undo;
$('redoBtn').onclick = redo;
$('saveBtn').onclick = save;
$('showAll').onclick = () => setAllHidden(false);
$('hideAll').onclick = () => setAllHidden(true);
$('sideBtn').onclick = () => document.body.classList.toggle('side-open');

function setZoom(delta) {
  if (!S.pdf) return;
  const v = viewer;
  const ratio = v.scrollHeight ? v.scrollTop / v.scrollHeight : 0;
  S.scale = clamp(Math.round((S.scale + delta) * 10) / 10, 0.5, 3);
  layout();
  refreshAll();
  v.scrollTop = ratio * v.scrollHeight;
}
$('zoomIn').onclick = () => setZoom(0.2);
$('zoomOut').onclick = () => setZoom(-0.2);

window.addEventListener('keydown', (e) => {
  const a = document.activeElement;
  const typing = a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName));
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
  if (typing) return;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); removeSel(); return; }
  if (e.key === 'Escape') select(null);
});

window.addEventListener('beforeunload', (e) => {
  if (S.dirty) { e.preventDefault(); e.returnValue = ''; }
});

syncUI();
renderList();
