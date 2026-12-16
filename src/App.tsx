import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ChevronDown,
  FolderOpen,
  Loader2,
  PanelLeft,
  Redo2,
  Save,
  Download,
  Undo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Check,
} from 'lucide-react';
import type { Ann, PageSize, Style, Tool } from './types';
import { loadPdf } from './lib/pdf';
import { buildPdf } from './lib/save';
import { OpenedFile, canSaveInPlace, downloadBytes, fromDrop, pickPdf, writeInPlace } from './lib/files';
import { useAnnotations } from './lib/useAnnotations';
import { DEFAULT_STYLES, TOOL_INFO } from './lib/defaults';
import { clamp, translate } from './lib/geometry';
import Landing from './components/Landing';
import ToolRail from './components/ToolRail';
import ContextBar from './components/ContextBar';
import Sidebar from './components/Sidebar';
import PageView from './components/PageView';

interface DocState {
  id: number;
  name: string;
  bytes: Uint8Array;
  pdf: PDFDocumentProxy;
  pages: PageSize[];
  handle?: FileSystemFileHandle;
}

interface Toast {
  id: number;
  msg: string;
  kind: 'ok' | 'err' | 'info';
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

export default function App() {
  const store = useAnnotations();
  const [doc, setDoc] = useState<DocState | null>(null);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tool, setTool] = useState<Tool>('select');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [defaults, setDefaults] = useState(DEFAULT_STYLES);
  const [sidebar, setSidebar] = useState(true);
  const [current, setCurrent] = useState(0);
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [keepEditable, setKeepEditable] = useState(() => {
    try {
      return localStorage.getItem('pdfstudio.keepEditable') !== 'false';
    } catch {
      return true;
    }
  });

  const mainRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  const pageEls = useRef<Map<number, HTMLDivElement>>(new Map());
  const scrollAnchor = useRef<number | null>(null);
  const docCounter = useRef(0);
  const toastTimer = useRef<number>();

  const say = useCallback((msg: string, kind: Toast['kind'] = 'ok') => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), msg, kind });
    toastTimer.current = window.setTimeout(() => setToast(null), kind === 'err' ? 6000 : 3200);
  }, []);

  const registerRef = useCallback((i: number, el: HTMLDivElement | null) => {
    if (el) pageEls.current.set(i, el);
    else pageEls.current.delete(i);
  }, []);

  // ---- opening files --------------------------------------------------------------------------
  const openFile = useCallback(
    async (of: OpenedFile | null) => {
      if (!of) return;
      if (doc && store.dirty && !window.confirm('You have unsaved changes. Open another file and discard them?')) return;
      setLoading(true);
      try {
        const buf = new Uint8Array(await of.file.arrayBuffer());
        const loaded = await loadPdf(buf);
        doc?.pdf.destroy();
        store.reset(loaded.restored);
        setSelectedId(null);
        setEditingId(null);
        setTool('select');
        setCurrent(0);
        setDoc({
          id: ++docCounter.current,
          name: of.file.name || 'document.pdf',
          bytes: loaded.bytes,
          pdf: loaded.pdf,
          pages: loaded.pages,
          handle: of.handle,
        });
        if (loaded.restored.length) say(`Restored ${loaded.restored.length} editable mark${loaded.restored.length === 1 ? '' : 's'} from this file.`, 'info');
      } catch (e) {
        const err = e as Error;
        say(err.name === 'PasswordException' ? 'This PDF is password protected. Remove the password first and try again.' : 'Could not open this file. Is it a valid PDF?', 'err');
      } finally {
        setLoading(false);
      }
    },
    [doc, store, say],
  );

  const onOpenClick = useCallback(async () => {
    openFile(await pickPdf());
  }, [openFile]);

  // fit to width whenever a new document is shown
  useLayoutEffect(() => {
    if (!doc || !mainRef.current) return;
    const maxW = Math.max(...doc.pages.map((p) => p.w));
    const avail = mainRef.current.clientWidth - 64;
    setZoom(clamp(avail / maxW, 0.5, 1.6));
    mainRef.current.scrollTop = 0;
  }, [doc?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  zoomRef.current = zoom;

  // ---- zoom -----------------------------------------------------------------------------------
  const changeZoom = useCallback((next: number) => {
    const el = mainRef.current;
    if (el) scrollAnchor.current = (el.scrollTop + el.clientHeight / 2) / el.scrollHeight;
    setZoom(clamp(next, MIN_ZOOM, MAX_ZOOM));
  }, []);

  useLayoutEffect(() => {
    const el = mainRef.current;
    if (el && scrollAnchor.current != null) {
      el.scrollTop = scrollAnchor.current * el.scrollHeight - el.clientHeight / 2;
      scrollAnchor.current = null;
    }
  }, [zoom]);

  const fitWidth = () => {
    if (!doc || !mainRef.current) return;
    const maxW = Math.max(...doc.pages.map((p) => p.w));
    changeZoom(clamp((mainRef.current.clientWidth - 64) / maxW, MIN_ZOOM, MAX_ZOOM));
  };

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      changeZoom(zoomRef.current * Math.exp(-e.deltaY * 0.0025));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [doc, changeZoom]);

  // ---- current page tracking ------------------------------------------------------------------
  const onScroll = useCallback(() => {
    const el = mainRef.current;
    if (!el) return;
    const mid = el.getBoundingClientRect().top + el.clientHeight / 3;
    let best = 0;
    pageEls.current.forEach((p, i) => {
      if (p.getBoundingClientRect().top <= mid) best = Math.max(best, i);
    });
    setCurrent(best);
  }, []);

  const goto = useCallback((i: number) => {
    pageEls.current.get(i)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []);

  // ---- selection and styles -----------------------------------------------------------------
  const selected: Ann | null = useMemo(() => store.anns.find((a) => a.id === selectedId) ?? null, [store.anns, selectedId]);

  const chooseTool = useCallback((t: Tool) => {
    setTool(t);
    setEditingId(null);
    if (t !== 'select') setSelectedId(null);
  }, []);

  const activeStyle: Style = selected
    ? {
        ...defaults[selected.type],
        ...(Object.fromEntries(Object.entries(selected).filter(([k]) => k in defaults.select)) as Partial<Style>),
      }
    : defaults[tool];

  const changeStyle = (patch: Partial<Style>) => {
    const kind: Tool = selected ? selected.type : tool;
    if (selected) {
      const filtered = Object.fromEntries(Object.entries(patch).filter(([k]) => k in selected));
      store.snapshotSoon();
      store.patch(selected.id, filtered as Partial<Ann>);
    }
    setDefaults((d) => ({ ...d, [kind]: { ...d[kind], ...patch } }));
  };

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    store.remove(selectedId);
    setSelectedId(null);
    setEditingId(null);
  }, [selectedId, store]);

  const toggleHidden = (a: Ann) => {
    if (a.type !== 'hide') return;
    store.snapshot();
    store.patch(a.id, { hidden: a.hidden === false });
  };

  // ---- saving ---------------------------------------------------------------------------------
  const save = useCallback(
    async (mode: 'save' | 'copy') => {
      if (!doc || saving) return;
      (document.activeElement as HTMLElement | null)?.blur?.(); // commit any open text box
      setMenu(false);
      const inPlace = mode === 'save' && !!doc.handle && canSaveInPlace();
      if (inPlace && !keepEditable && !window.confirm('"Keep marks removable" is off. The marks will be merged permanently into the file you opened. Continue?')) return;
      setSaving(true);
      try {
        const bytes = await buildPdf(doc.bytes, store.current, { keepEditable });
        if (inPlace) {
          try {
            await writeInPlace(doc.handle!, bytes);
            say(`Saved to ${doc.name}`);
          } catch (e) {
            if ((e as DOMException).name === 'AbortError') throw e;
            downloadBytes(bytes, doc.name);
            say(`Could not write to the original file, so ${doc.name} was downloaded instead.`, 'info');
          }
        } else {
          downloadBytes(bytes, doc.name);
          say(`Downloaded ${doc.name}`);
        }
        store.setDirty(false);
      } catch (e) {
        if ((e as DOMException).name !== 'AbortError') say('Saving failed: ' + ((e as Error).message || 'unknown error'), 'err');
      } finally {
        setSaving(false);
      }
    },
    [doc, saving, keepEditable, store, say],
  );

  useEffect(() => {
    try {
      localStorage.setItem('pdfstudio.keepEditable', String(keepEditable));
    } catch {
      /* ignore */
    }
  }, [keepEditable]);

  // ---- keyboard shortcuts ---------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range' && (t as HTMLInputElement).type !== 'color') || t.tagName === 'SELECT');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (doc) save('save');
        return;
      }
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        onOpenClick();
        return;
      }
      if (typing || !doc) return;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? store.redo() : store.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }
      if (mod) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedId) {
          e.preventDefault();
          deleteSelected();
        }
        return;
      }
      if (e.key === 'Escape') {
        setSelectedId(null);
        setEditingId(null);
        setTool('select');
        return;
      }
      if (selectedId && e.key.startsWith('Arrow')) {
        const a = store.current.find((x) => x.id === selectedId);
        if (!a) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        store.snapshotSoon(500);
        store.replace(translate(a, dx, dy));
        return;
      }
      const hit = TOOL_INFO.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (hit) chooseTool(hit.id);
      if (e.key === '+' || e.key === '=') changeZoom(zoomRef.current * 1.15);
      if (e.key === '-') changeZoom(zoomRef.current / 1.15);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, save, store, selectedId, deleteSelected, chooseTool, changeZoom, onOpenClick]);

  // warn before leaving with unsaved work
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (store.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [store.dirty]);

  // close the save menu on outside click
  useEffect(() => {
    if (!menu) return;
    const h = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.save-split')) setMenu(false);
    };
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, [menu]);

  // ---- drag and drop --------------------------------------------------------------------------
  useEffect(() => {
    let depth = 0;
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = async (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (e.dataTransfer) {
        const f = await fromDrop(e.dataTransfer);
        if (f && (f.file.type === 'application/pdf' || /\.pdf$/i.test(f.file.name))) openFile(f);
        else if (f) say('Please drop a PDF file.', 'err');
      }
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [openFile, say]);

  useEffect(() => {
    document.title = doc ? `${doc.name}${store.dirty ? ' *' : ''} - PDF Studio` : 'PDF Studio - Edit PDFs in your browser';
  }, [doc, store.dirty]);

  const toastEl = toast && (
    <div className={`toast ${toast.kind}`} role="status" key={toast.id}>
      {toast.kind === 'ok' && <Check size={16} />}
      {toast.msg}
    </div>
  );
  const dropOverlay = dragging && doc && (
    <div className="drop-overlay">
      <div>Drop a PDF to open it</div>
    </div>
  );

  if (!doc) {
    return (
      <>
        <Landing onOpen={onOpenClick} loading={loading} dragging={dragging} />
        {toastEl}
      </>
    );
  }

  const inPlace = !!doc.handle && canSaveInPlace();

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand small">
          <span className="logo" aria-hidden />
          <span className="brand-text">PDF Studio</span>
        </div>

        <button className="icon-btn" onClick={() => setSidebar((s) => !s)} title="Toggle sidebar" aria-pressed={sidebar}>
          <PanelLeft size={18} />
        </button>

        <div className="file-name" title={doc.name}>
          {doc.name}
          {store.dirty && <i className="dot" title="Unsaved changes" />}
        </div>

        <div className="spacer" />

        <button className="btn ghost" onClick={onOpenClick} disabled={loading} title="Open another PDF (Ctrl+O)">
          {loading ? <Loader2 size={16} className="spin" /> : <FolderOpen size={16} />}
          <span className="hide-sm">Open</span>
        </button>

        <div className="group">
          <button className="icon-btn" onClick={store.undo} disabled={!store.canUndo} title="Undo (Ctrl+Z)">
            <Undo2 size={18} />
          </button>
          <button className="icon-btn" onClick={store.redo} disabled={!store.canRedo} title="Redo (Ctrl+Y)">
            <Redo2 size={18} />
          </button>
        </div>

        <div className="group zoom">
          <button className="icon-btn" onClick={() => changeZoom(zoom / 1.2)} title="Zoom out (-)">
            <ZoomOut size={18} />
          </button>
          <span className="zoom-val">{Math.round(zoom * 100)}%</span>
          <button className="icon-btn" onClick={() => changeZoom(zoom * 1.2)} title="Zoom in (+)">
            <ZoomIn size={18} />
          </button>
          <button className="icon-btn" onClick={fitWidth} title="Fit to width">
            <Maximize2 size={17} />
          </button>
        </div>

        <span className="page-ind hide-sm">
          {current + 1} / {doc.pages.length}
        </span>

        <div className="save-split">
          <button className="btn primary" onClick={() => save('save')} disabled={saving} title={inPlace ? 'Save into the same file (Ctrl+S)' : 'Save and download (Ctrl+S)'}>
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            Save
          </button>
          <button className="btn primary caret" onClick={() => setMenu((m) => !m)} aria-label="Save options" aria-expanded={menu}>
            <ChevronDown size={16} />
          </button>
          {menu && (
            <div className="menu">
              <button onClick={() => save('copy')}>
                <Download size={16} /> Download a copy
              </button>
              <label className="menu-check">
                <input type="checkbox" checked={keepEditable} onChange={(e) => setKeepEditable(e.target.checked)} />
                <span>
                  Keep marks removable
                  <small>Stores the original inside the file so you can delete marks after reopening it. Uncheck to merge marks permanently.</small>
                </span>
              </label>
              <p className="menu-note">
                {inPlace
                  ? 'Save writes into the same file you opened.'
                  : 'Your browser cannot overwrite files, so Save downloads the PDF with the same file name.'}
              </p>
            </div>
          )}
        </div>
      </header>

      <div className="workspace">
        <ToolRail tool={tool} onTool={chooseTool} />

        {sidebar && (
          <Sidebar
            pdf={doc.pdf}
            pages={doc.pages}
            current={current}
            anns={store.anns}
            selectedId={selectedId}
            onGoto={goto}
            onPick={(a) => {
              setTool('select');
              setSelectedId(a.id);
              goto(a.page);
            }}
            onDelete={(a) => {
              store.remove(a.id);
              if (a.id === selectedId) setSelectedId(null);
            }}
            onToggle={toggleHidden}
            onClearAll={() => {
              if (window.confirm('Remove all marks from this document?')) {
                store.clear();
                setSelectedId(null);
              }
            }}
          />
        )}

        <div className="center">
          <ContextBar
            tool={tool}
            selected={selected}
            style={activeStyle}
            onStyle={changeStyle}
            onDelete={deleteSelected}
            onToggleHidden={() => selected && toggleHidden(selected)}
          />
          <div className="scroller" ref={mainRef} onScroll={onScroll}>
            <div className="pages">
              {doc.pages.map((size, i) => (
                <PageView
                  key={`${doc.id}-${i}`}
                  index={i}
                  pdf={doc.pdf}
                  size={size}
                  zoom={zoom}
                  tool={tool}
                  anns={store.anns.filter((a) => a.page === i)}
                  selectedId={selectedId}
                  editingId={editingId}
                  defaults={defaults}
                  store={store}
                  onSelect={setSelectedId}
                  onEdit={setEditingId}
                  registerRef={registerRef}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
      {toastEl}
      {dropOverlay}
    </div>
  );
}
