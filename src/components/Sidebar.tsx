import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Eye, EyeOff, LayoutGrid, List, Trash2 } from 'lucide-react';
import type { Ann, PageSize } from '../types';
import { annLabel } from '../lib/geometry';

interface Props {
  pdf: PDFDocumentProxy;
  pages: PageSize[];
  current: number;
  anns: Ann[];
  selectedId: string | null;
  onGoto: (page: number) => void;
  onPick: (a: Ann) => void;
  onDelete: (a: Ann) => void;
  onToggle: (a: Ann) => void;
  onClearAll: () => void;
}

function Thumb({ pdf, index, size, active, count, onClick }: { pdf: PDFDocumentProxy; index: number; size: PageSize; active: boolean; count: number; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState(false);
  const W = 132;
  const H = (size.h / size.w) * W;

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: '300px' });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!seen) return;
    let cancelled = false;
    let task: { promise: Promise<unknown>; cancel: () => void } | undefined;
    (async () => {
      const page = await pdf.getPage(index + 1);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: (W / size.w) * dpr });
      const c = canvas.current!;
      const off = document.createElement('canvas');
      off.width = Math.floor(vp.width);
      off.height = Math.floor(vp.height);
      task = page.render({ canvasContext: off.getContext('2d')!, viewport: vp });
      await task.promise;
      if (cancelled) return;
      c.width = off.width;
      c.height = off.height;
      c.getContext('2d')!.drawImage(off, 0, 0);
    })().catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [seen, pdf, index, size.w]);

  return (
    <button ref={ref} className={'thumb' + (active ? ' active' : '')} onClick={onClick} aria-label={`Go to page ${index + 1}`}>
      <canvas ref={canvas} style={{ width: W, height: H }} />
      <span className="thumb-num">{index + 1}</span>
      {count > 0 && <span className="thumb-badge">{count}</span>}
    </button>
  );
}

export default function Sidebar(p: Props) {
  const [tab, setTab] = useState<'pages' | 'marks'>('pages');
  const counts = new Map<number, number>();
  p.anns.forEach((a) => counts.set(a.page, (counts.get(a.page) ?? 0) + 1));

  const byPage = new Map<number, Ann[]>();
  p.anns.forEach((a) => byPage.set(a.page, [...(byPage.get(a.page) ?? []), a]));
  const pageKeys = [...byPage.keys()].sort((a, b) => a - b);

  return (
    <aside className="sidebar">
      <div className="seg">
        <button className={tab === 'pages' ? 'on' : ''} onClick={() => setTab('pages')}>
          <LayoutGrid size={15} /> Pages
        </button>
        <button className={tab === 'marks' ? 'on' : ''} onClick={() => setTab('marks')}>
          <List size={15} /> Marks
          {p.anns.length > 0 && <em>{p.anns.length}</em>}
        </button>
      </div>

      {tab === 'pages' ? (
        <div className="thumbs">
          {p.pages.map((s, i) => (
            <Thumb key={i} pdf={p.pdf} index={i} size={s} active={p.current === i} count={counts.get(i) ?? 0} onClick={() => p.onGoto(i)} />
          ))}
        </div>
      ) : (
        <div className="marks">
          {p.anns.length === 0 ? (
            <p className="empty">No marks yet. Pick a tool and start marking the PDF. Everything you add will be listed here, and you can remove any of it at any time, even after saving.</p>
          ) : (
            <>
              <button className="btn danger wide" onClick={p.onClearAll}>
                <Trash2 size={15} /> Remove all marks
              </button>
              {pageKeys.map((k) => (
                <div key={k} className="marks-group">
                  <h4>Page {k + 1}</h4>
                  {byPage.get(k)!.map((a) => (
                    <div key={a.id} className={'mark-row' + (p.selectedId === a.id ? ' sel' : '')}>
                      <button className="mark-main" onClick={() => p.onPick(a)}>
                        <i style={{ background: a.color }} />
                        <span>{annLabel(a)}</span>
                      </button>
                      {a.type === 'hide' && (
                        <button className="icon-btn" onClick={() => p.onToggle(a)} title={a.hidden === false ? 'Hide again' : 'Reveal'}>
                          {a.hidden === false ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      )}
                      <button className="icon-btn" onClick={() => p.onDelete(a)} title="Remove this mark">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </aside>
  );
}
