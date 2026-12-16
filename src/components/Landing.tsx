import {
  ArrowUpRight,
  EyeOff,
  FileUp,
  Highlighter,
  Infinity as InfinityIcon,
  Pencil,
  RefreshCcw,
  ShieldCheck,
  Type,
  Undo2,
} from 'lucide-react';

const FEATURES = [
  { icon: <Type size={22} />, title: 'Add text anywhere', text: 'Click on any spot of any page and type. Choose font, size, bold and colour.' },
  { icon: <Highlighter size={22} />, title: 'Colour highlights', text: 'Highlight lines and paragraphs with any colour and adjustable opacity.' },
  { icon: <ArrowUpRight size={22} />, title: 'Arrows, lines and shapes', text: 'Draw arrows, straight lines, rectangles and ellipses. Hold Shift to snap angles.' },
  { icon: <Pencil size={22} />, title: 'Freehand drawing', text: 'Sketch, underline or circle things with a smooth pen and custom thickness.' },
  { icon: <EyeOff size={22} />, title: 'Hide and reveal', text: 'Cover text with a box and bring it back with one click, whenever you want.' },
  { icon: <Undo2 size={22} />, title: 'Remove marks later', text: 'Marks stay removable even after saving and reopening the PDF.' },
  { icon: <RefreshCcw size={22} />, title: 'Save to the same file', text: 'Save overwrites the file you opened. No extra copies are created.' },
  { icon: <InfinityIcon size={22} />, title: 'Unlimited files', text: 'No accounts, no page limits and no file count limits. Edit as many PDFs as you like.' },
  { icon: <ShieldCheck size={22} />, title: 'Private by design', text: 'Everything runs in your browser. Your PDF never leaves your device.' },
];

interface Props {
  onOpen: () => void;
  loading: boolean;
  dragging: boolean;
}

export default function Landing({ onOpen, loading, dragging }: Props) {
  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="brand">
          <span className="logo" aria-hidden />
          PDF Studio
        </div>
        <a className="nav-link" href="#features">
          Features
        </a>
      </header>

      <section className="hero">
        <span className="pill">Free - Private - Unlimited</span>
        <h1>
          Edit any PDF <span className="grad">right in your browser</span>
        </h1>
        <p className="lead">
          Add text, highlight, draw, place arrows, and hide or reveal content on any page. Save back to the same file and remove your marks any time.
        </p>

        <button className={'drop' + (dragging ? ' over' : '')} onClick={onOpen} disabled={loading}>
          <span className="drop-icon">
            <FileUp size={34} />
          </span>
          <strong>{loading ? 'Opening your PDF...' : 'Drop a PDF here or click to choose'}</strong>
          <small>Works with any PDF. Nothing is uploaded.</small>
        </button>
      </section>

      <section id="features" className="features">
        <h2>Everything you need to mark up a PDF</h2>
        <div className="feature-grid">
          {FEATURES.map((f) => (
            <article key={f.title} className="feature">
              <span className="feature-icon">{f.icon}</span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <footer className="landing-foot">PDF Studio - a study project. Built with React, PDF.js and pdf-lib.</footer>
    </div>
  );
}
