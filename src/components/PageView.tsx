import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Eye, EyeOff } from 'lucide-react';
import type { Ann, BoxAnn, LineAnn, PageSize, PenAnn, Style, TextAnn, Tool } from '../types';
import type { AnnStore } from '../lib/useAnnotations';
import {
  BASELINE,
  LINE_HEIGHT,
  arrowGeom,
  bounds,
  fontCss,
  snapAngle,
  textSize,
  translate,
  uid,
} from '../lib/geometry';

interface Props {
  index: number;
  pdf: PDFDocumentProxy;
  size: PageSize;
  zoom: number;
  tool: Tool;
  anns: Ann[];
  selectedId: string | null;
  editingId: string | null;
  defaults: Record<Tool, Style>;
  store: AnnStore;
  onSelect: (id: string | null) => void;
  onEdit: (id: string | null) => void;
  registerRef: (index: number, el: HTMLDivElement | null) => void;
}

type Drag =
  | { mode: 'move'; start: { x: number; y: number }; orig: Ann }
  | { mode: 'resize'; handle: string; start: { x: number; y: number }; orig: Ann };

const HANDLES: { id: string; cx: number; cy: number; cursor: string }[] = [
  { id: 'nw', cx: 0, cy: 0, cursor: 'nwse-resize' },
  { id: 'n', cx: 0.5, cy: 0, cursor: 'ns-resize' },
  { id: 'ne', cx: 1, cy: 0, cursor: 'nesw-resize' },
  { id: 'e', cx: 1, cy: 0.5, cursor: 'ew-resize' },
  { id: 'se', cx: 1, cy: 1, cursor: 'nwse-resize' },
  { id: 's', cx: 0.5, cy: 1, cursor: 'ns-resize' },
  { id: 'sw', cx: 0, cy: 1, cursor: 'nesw-resize' },
  { id: 'w', cx: 0, cy: 0.5, cursor: 'ew-resize' },
];

const isBox = (a: Ann): a is BoxAnn => a.type === 'highlight' || a.type === 'rect' || a.type === 'ellipse' || a.type === 'hide';
const isLine = (a: Ann): a is LineAnn => a.type === 'line' || a.type === 'arrow';

export default function PageView(props: Props) {
  const { index, pdf, size, zoom, tool, anns, selectedId, editingId, defaults, store, onSelect, onEdit, registerRef } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [visible, setVisible] = useState(index < 2);
  const [renderZoom, setRenderZoom] = useState(zoom);
  const [draft, setDraft] = useState<Ann | null>(null);
  const draftRef = useRef<Ann | null>(null);
  const drag = useRef<Drag | null>(null);
  const [pending, setPending] = useState<TextAnn | null>(null);

  useEffect(() => {
    registerRef(index, wrapRef.current);
    return () => registerRef(index, null);
  }, [index, registerRef]);

  // ---- lazy rendering of the page bitmap -------------------------------------------------
  useEffect(() => {
    const el = wrapRef.current!;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '1200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setRenderZoom(zoom), 200);
    return () => clearTimeout(t);
  }, [zoom]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    if (!visible) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    let cancelled = false;
    let task: { promise: Promise<unknown>; cancel: () => void } | undefined;
    (async () => {
      const page = await pdf.getPage(index + 1);
      const dpr = window.devicePixelRatio || 1;
      const scale = Math.min(renderZoom * dpr, Math.sqrt(16_000_000 / (size.w * size.h)));
      const vp = page.getViewport({ scale });
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.floor(vp.width));
      off.height = Math.max(1, Math.floor(vp.height));
      task = page.render({ canvasContext: off.getContext('2d')!, viewport: vp });
      await task.promise;
      if (cancelled) return;
      canvas.width = off.width;
      canvas.height = off.height;
      canvas.getContext('2d')!.drawImage(off, 0, 0);
    })().catch(() => {
      /* cancelled render */
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, renderZoom, pdf, index, size.w, size.h]);

  // ---- pointer helpers ----------------------------------------------------------------------
  const pt = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * size.w, y: ((e.clientY - r.top) / r.height) * size.h };
  };

  const setDraftBoth = (a: Ann | null) => {
    draftRef.current = a;
    setDraft(a);
  };

  const onBackgroundDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = pt(e);
    const st = defaults[tool];
    if (tool === 'select') {
      onSelect(null);
      onEdit(null);
      return;
    }
    if (tool === 'text') {
      if (pending) return; // blur of the open editor commits it first
      onSelect(null);
      onEdit(null);
      setPending({
        id: uid(),
        page: index,
        type: 'text',
        x: p.x,
        y: p.y - st.fontSize * 0.6,
        text: '',
        fontSize: st.fontSize,
        font: st.font,
        bold: st.bold,
        color: st.color,
      });
      e.preventDefault();
      return;
    }
    svgRef.current!.setPointerCapture(e.pointerId);
    const base = { id: uid(), page: index, color: st.color };
    if (tool === 'pen') {
      setDraftBoth({ ...base, type: 'pen', points: [p.x, p.y], strokeWidth: st.strokeWidth, opacity: st.opacity } as PenAnn);
    } else if (tool === 'line' || tool === 'arrow') {
      setDraftBoth({ ...base, type: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, strokeWidth: st.strokeWidth } as LineAnn);
    } else {
      setDraftBoth({
        ...base,
        type: tool,
        x: p.x,
        y: p.y,
        w: 0,
        h: 0,
        strokeWidth: st.strokeWidth,
        opacity: st.opacity,
        ...(tool === 'hide' ? { hidden: true } : {}),
      } as BoxAnn);
      drag.current = null;
      startRef.current = p;
    }
  };

  const startRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) {
      const p = pt(e);
      const dx = p.x - d.start.x;
      const dy = p.y - d.start.y;
      if (d.mode === 'move') {
        store.replace(translate(d.orig, dx, dy));
      } else {
        const o = d.orig;
        if (isBox(o)) {
          let l = o.x,
            t = o.y,
            r = o.x + o.w,
            b = o.y + o.h;
          if (d.handle.includes('w')) l = p.x;
          if (d.handle.includes('e')) r = p.x;
          if (d.handle.includes('n')) t = p.y;
          if (d.handle.includes('s')) b = p.y;
          store.replace({ ...o, x: Math.min(l, r), y: Math.min(t, b), w: Math.abs(r - l), h: Math.abs(b - t) });
        } else if (isLine(o)) {
          let [x, y] = [p.x, p.y];
          const other = d.handle === 'p1' ? [o.x2, o.y2] : [o.x1, o.y1];
          if (e.shiftKey) [x, y] = snapAngle(other[0], other[1], x, y);
          store.replace(d.handle === 'p1' ? { ...o, x1: x, y1: y } : { ...o, x2: x, y2: y });
        }
      }
      return;
    }
    const cur = draftRef.current;
    if (!cur) return;
    const p = pt(e);
    if (cur.type === 'pen') {
      const n = cur.points.length;
      const lx = cur.points[n - 2];
      const ly = cur.points[n - 1];
      if (Math.hypot(p.x - lx, p.y - ly) < 0.6) return;
      setDraftBoth({ ...cur, points: [...cur.points, p.x, p.y] });
    } else if (cur.type === 'line' || cur.type === 'arrow') {
      let [x, y] = [p.x, p.y];
      if (e.shiftKey) [x, y] = snapAngle(cur.x1, cur.y1, x, y);
      setDraftBoth({ ...cur, x2: x, y2: y });
    } else if (isBox(cur)) {
      const s = startRef.current;
      setDraftBoth({ ...cur, x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
    }
  };

  const onUp = () => {
    if (drag.current) {
      drag.current = null;
      return;
    }
    const cur = draftRef.current;
    if (!cur) return;
    setDraftBoth(null);
    let ok = true;
    let final: Ann = cur;
    if (isBox(cur)) ok = cur.w > 3 && cur.h > 3;
    else if (isLine(cur)) ok = Math.hypot(cur.x2 - cur.x1, cur.y2 - cur.y1) > 4;
    else if (cur.type === 'pen' && cur.points.length === 2) final = { ...cur, points: [...cur.points, cur.points[0] + 0.01, cur.points[1]] };
    if (ok) store.add(final);
  };

  const beginMove = (e: React.PointerEvent, a: Ann) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect(a.id);
    if (editingId && editingId !== a.id) onEdit(null);
    store.snapshot();
    drag.current = { mode: 'move', start: pt(e), orig: a };
    svgRef.current!.setPointerCapture(e.pointerId);
  };

  const beginResize = (e: React.PointerEvent, a: Ann, handle: string) => {
    e.stopPropagation();
    store.snapshot();
    drag.current = { mode: 'resize', handle, start: pt(e), orig: a };
    svgRef.current!.setPointerCapture(e.pointerId);
  };

  const onAnnDown = (e: React.PointerEvent, a: Ann) => {
    if (tool === 'text' && a.type === 'text') {
      e.stopPropagation();
      onSelect(a.id);
      onEdit(a.id);
      return;
    }
    if (tool === 'select') beginMove(e, a);
  };

  const toggleHidden = (a: BoxAnn) => {
    store.snapshot();
    store.patch(a.id, { hidden: a.hidden === false });
  };

  // ---- drawing of annotations ------------------------------------------------------------
  const unit = 1 / zoom; // one screen pixel in page points

  const renderAnn = (a: Ann, isDraft = false) => {
    const interactive = !isDraft && (tool === 'select' || (tool === 'text' && a.type === 'text'));
    const gProps = {
      key: a.id,
      style: { pointerEvents: interactive ? ('auto' as const) : ('none' as const), cursor: tool === 'select' ? 'move' : 'text', touchAction: 'none' as const },
      onPointerDown: (e: React.PointerEvent) => onAnnDown(e, a),
      onDoubleClick: () => {
        if (a.type === 'text' && tool === 'select') {
          onSelect(a.id);
          onEdit(a.id);
        }
      },
    };

    switch (a.type) {
      case 'text': {
        if (a.id === editingId) return null;
        const lines = a.text.split('\n');
        const s = textSize(a);
        return (
          <g {...gProps}>
            <rect x={a.x - 2} y={a.y - 2} width={s.w + 4} height={s.h + 4} fill="transparent" />
            <text
              fill={a.color}
              fontSize={a.fontSize}
              fontFamily={fontCss(a.font)}
              fontWeight={a.bold ? 700 : 400}
              style={{ whiteSpace: 'pre', userSelect: 'none' }}
            >
              {lines.map((l, i) => (
                <tspan key={i} x={a.x} y={a.y + (BASELINE + i * LINE_HEIGHT) * a.fontSize}>
                  {l || ' '}
                </tspan>
              ))}
            </text>
          </g>
        );
      }
      case 'highlight':
        return (
          <g {...gProps}>
            <rect x={a.x} y={a.y} width={a.w} height={a.h} fill={a.color} fillOpacity={a.opacity} style={{ mixBlendMode: 'multiply' }} />
          </g>
        );
      case 'rect':
        return (
          <g {...gProps}>
            <rect x={a.x} y={a.y} width={a.w} height={a.h} fill="none" stroke={a.color} strokeWidth={a.strokeWidth} strokeOpacity={a.opacity} />
            <rect x={a.x} y={a.y} width={a.w} height={a.h} fill="none" stroke="transparent" strokeWidth={Math.max(a.strokeWidth, 12 * unit)} pointerEvents="stroke" />
          </g>
        );
      case 'ellipse':
        return (
          <g {...gProps}>
            <ellipse cx={a.x + a.w / 2} cy={a.y + a.h / 2} rx={a.w / 2} ry={a.h / 2} fill="none" stroke={a.color} strokeWidth={a.strokeWidth} strokeOpacity={a.opacity} />
            <ellipse cx={a.x + a.w / 2} cy={a.y + a.h / 2} rx={a.w / 2} ry={a.h / 2} fill="none" stroke="transparent" strokeWidth={Math.max(a.strokeWidth, 12 * unit)} pointerEvents="stroke" />
          </g>
        );
      case 'hide': {
        const covered = a.hidden !== false;
        const btn = 20 * unit;
        const inside = a.w > btn * 2.6 && a.h > btn * 1.6;
        const bx = inside ? a.x + a.w - btn * 0.8 : a.x + a.w + btn * 0.9;
        const by = inside ? a.y + btn * 0.8 : a.y + btn * 0.8;
        return (
          <g {...gProps}>
            {covered ? (
              <rect x={a.x} y={a.y} width={a.w} height={a.h} fill={a.color} />
            ) : (
              <rect x={a.x} y={a.y} width={a.w} height={a.h} fill={a.color} fillOpacity={0.1} stroke={a.color} strokeOpacity={0.8} strokeWidth={1.5 * unit} strokeDasharray={`${5 * unit} ${4 * unit}`} />
            )}
            {tool === 'select' && !isDraft && (
              <g
                style={{ cursor: 'pointer', pointerEvents: 'auto' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  toggleHidden(a);
                }}
              >
                <title>{covered ? 'Click to reveal what is under this box' : 'Click to hide again'}</title>
                <circle cx={bx} cy={by} r={btn * 0.8} fill="#fff" stroke="#6366f1" strokeWidth={1.5 * unit} />
                <foreignObject x={bx - btn * 0.5} y={by - btn * 0.5} width={btn} height={btn} style={{ pointerEvents: 'none' }}>
                  <div style={{ width: '100%', height: '100%', color: '#4f46e5', display: 'grid', placeItems: 'center' }}>
                    {covered ? <Eye size={btn * zoom * 0.7} /> : <EyeOff size={btn * zoom * 0.7} />}
                  </div>
                </foreignObject>
              </g>
            )}
          </g>
        );
      }
      case 'line':
        return (
          <g {...gProps}>
            <line x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} stroke={a.color} strokeWidth={a.strokeWidth} strokeLinecap="round" />
            <line x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} stroke="transparent" strokeWidth={Math.max(a.strokeWidth, 12 * unit)} />
          </g>
        );
      case 'arrow': {
        const g = arrowGeom(a);
        return (
          <g {...gProps}>
            <line x1={a.x1} y1={a.y1} x2={g.shaftEnd[0]} y2={g.shaftEnd[1]} stroke={a.color} strokeWidth={a.strokeWidth} strokeLinecap="round" />
            <polygon points={g.head.map((p) => p.join(',')).join(' ')} fill={a.color} />
            <line x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} stroke="transparent" strokeWidth={Math.max(a.strokeWidth, 12 * unit)} />
          </g>
        );
      }
      case 'pen': {
        const d = a.points.reduce((acc, v, i) => acc + (i % 2 === 0 ? (i === 0 ? 'M' : 'L') + v + ' ' : v + ' '), '');
        return (
          <g {...gProps}>
            <path d={d} fill="none" stroke={a.color} strokeOpacity={a.opacity} strokeWidth={a.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
            <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(a.strokeWidth, 12 * unit)} strokeLinecap="round" strokeLinejoin="round" />
          </g>
        );
      }
    }
  };

  const renderSelection = () => {
    if (tool !== 'select' || !selectedId || editingId === selectedId) return null;
    const a = anns.find((x) => x.id === selectedId);
    if (!a) return null;
    const pad = 3 * unit;
    const hs = 9 * unit;
    const b = bounds(a);
    const accent = '#6366f1';
    return (
      <g>
        {!isLine(a) && (
          <rect
            x={b.x - pad}
            y={b.y - pad}
            width={b.w + pad * 2}
            height={b.h + pad * 2}
            fill="none"
            stroke={accent}
            strokeWidth={1.5 * unit}
            strokeDasharray={`${5 * unit} ${3 * unit}`}
            pointerEvents="none"
          />
        )}
        {isBox(a) &&
          HANDLES.map((h) => (
            <rect
              key={h.id}
              x={a.x + a.w * h.cx - hs / 2}
              y={a.y + a.h * h.cy - hs / 2}
              width={hs}
              height={hs}
              rx={2 * unit}
              fill="#fff"
              stroke={accent}
              strokeWidth={1.5 * unit}
              style={{ cursor: h.cursor, touchAction: 'none' }}
              onPointerDown={(e) => beginResize(e, a, h.id)}
            />
          ))}
        {isLine(a) &&
          (['p1', 'p2'] as const).map((h) => (
            <circle
              key={h}
              cx={h === 'p1' ? a.x1 : a.x2}
              cy={h === 'p1' ? a.y1 : a.y2}
              r={hs * 0.65}
              fill="#fff"
              stroke={accent}
              strokeWidth={1.5 * unit}
              style={{ cursor: 'crosshair', touchAction: 'none' }}
              onPointerDown={(e) => beginResize(e, a, h)}
            />
          ))}
      </g>
    );
  };

  // ---- text editing overlay ------------------------------------------------------------------
  const editingAnn = editingId ? (anns.find((a) => a.id === editingId) as TextAnn | undefined) : undefined;
  const textTarget = pending ?? (editingAnn && editingAnn.type === 'text' ? editingAnn : null);

  const cursor =
    tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';

  return (
    <div
      ref={wrapRef}
      className="page"
      data-page={index}
      style={{ width: size.w * zoom, height: size.h * zoom }}
    >
      <canvas ref={canvasRef} className="page-canvas" style={{ width: '100%', height: '100%' }} />
      <svg
        ref={svgRef}
        className="page-overlay"
        viewBox={`0 0 ${size.w} ${size.h}`}
        width={size.w * zoom}
        height={size.h * zoom}
        style={{ cursor, touchAction: tool === 'select' ? 'auto' : 'none' }}
        onPointerDown={onBackgroundDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {anns.map((a) => renderAnn(a))}
        {draft && renderAnn(draft, true)}
        {renderSelection()}
      </svg>
      {textTarget && (
        <TextEditor
          key={textTarget.id}
          ann={textTarget}
          zoom={zoom}
          isNew={!!pending}
          onChange={(text) => {
            if (pending) setPending({ ...pending, text });
            else store.patch(textTarget.id, { text });
          }}
          onStart={() => {
            if (!pending) store.snapshot();
          }}
          onDone={(text) => {
            if (pending) {
              const created = { ...pending, text };
              setPending(null);
              if (text.trim()) {
                store.add(created);
                onSelect(created.id);
              }
            } else {
              if (!text.trim()) store.remove(textTarget.id);
              onEdit(null);
            }
          }}
        />
      )}
    </div>
  );
}

function TextEditor({
  ann,
  zoom,
  onChange,
  onStart,
  onDone,
  isNew,
}: {
  ann: TextAnn;
  zoom: number;
  isNew: boolean;
  onChange: (t: string) => void;
  onStart: () => void;
  onDone: (t: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const doneRef = useRef(false);
  useEffect(() => {
    onStart();
    const el = ref.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const s = textSize({ ...ann, text: ann.text || ' ' });
  const finish = (v: string) => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(v);
  };
  return (
    <textarea
      ref={ref}
      className="text-editor"
      value={ann.text}
      placeholder={isNew ? 'Type here...' : ''}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          ref.current?.blur();
        }
      }}
      style={{
        left: ann.x * zoom - 3,
        top: ann.y * zoom - 2,
        width: Math.max(s.w * zoom + 36, 120),
        height: s.h * zoom + 6,
        fontSize: ann.fontSize * zoom,
        lineHeight: LINE_HEIGHT,
        fontFamily: fontCss(ann.font),
        fontWeight: ann.bold ? 700 : 400,
        color: ann.color,
      }}
    />
  );
}
