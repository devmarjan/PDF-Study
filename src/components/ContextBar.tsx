import { Bold, Eye, EyeOff, Trash2 } from 'lucide-react';
import type { Ann, FontFamily, Style, Tool } from '../types';
import { SWATCHES, TOOL_INFO } from '../lib/defaults';

interface Props {
  tool: Tool;
  selected: Ann | null;
  style: Style;
  onStyle: (p: Partial<Style>) => void;
  onDelete: () => void;
  onToggleHidden: () => void;
}

export default function ContextBar({ tool, selected, style, onStyle, onDelete, onToggleHidden }: Props) {
  const kind: Tool = selected ? selected.type : tool;
  const info = TOOL_INFO.find((t) => t.id === kind);

  if (kind === 'select') {
    return (
      <div className="context-bar">
        <span className="ctx-title">Select</span>
        <span className="ctx-hint">{info?.hint}. Double-click text to edit it. Press Delete to remove a mark.</span>
      </div>
    );
  }

  const hasStroke = ['pen', 'line', 'arrow', 'rect', 'ellipse'].includes(kind);
  const hasOpacity = ['highlight', 'pen', 'rect', 'ellipse'].includes(kind);
  const isText = kind === 'text';

  return (
    <div className="context-bar">
      <span className="ctx-title">{selected ? `Selected: ${info?.label}` : info?.label}</span>

      <div className="ctx-group" role="group" aria-label="Colour">
        {SWATCHES.map((c) => (
          <button
            key={c}
            className={'swatch' + (style.color.toLowerCase() === c.toLowerCase() ? ' on' : '')}
            style={{ background: c }}
            onClick={() => onStyle({ color: c })}
            aria-label={`Colour ${c}`}
            title={c}
          />
        ))}
        <label className="swatch custom" title="Custom colour">
          <input type="color" value={style.color} onChange={(e) => onStyle({ color: e.target.value })} />
        </label>
      </div>

      {isText && (
        <div className="ctx-group">
          <select value={style.font} onChange={(e) => onStyle({ font: e.target.value as FontFamily })} aria-label="Font">
            <option value="helvetica">Sans (Helvetica)</option>
            <option value="times">Serif (Times)</option>
            <option value="courier">Mono (Courier)</option>
          </select>
          <label className="num">
            Size
            <input
              type="number"
              min={6}
              max={120}
              value={style.fontSize}
              onChange={(e) => onStyle({ fontSize: Math.min(120, Math.max(6, Number(e.target.value) || 16)) })}
            />
          </label>
          <button className={'icon-btn' + (style.bold ? ' on' : '')} onClick={() => onStyle({ bold: !style.bold })} title="Bold" aria-pressed={style.bold}>
            <Bold size={16} />
          </button>
        </div>
      )}

      {hasStroke && (
        <label className="range">
          Thickness
          <input type="range" min={1} max={16} step={0.5} value={style.strokeWidth} onChange={(e) => onStyle({ strokeWidth: Number(e.target.value) })} />
          <output>{style.strokeWidth}</output>
        </label>
      )}

      {hasOpacity && (
        <label className="range">
          Opacity
          <input type="range" min={0.1} max={1} step={0.05} value={style.opacity} onChange={(e) => onStyle({ opacity: Number(e.target.value) })} />
          <output>{Math.round(style.opacity * 100)}%</output>
        </label>
      )}

      {selected && selected.type === 'hide' && (
        <button className="btn soft" onClick={onToggleHidden}>
          {selected.hidden === false ? <EyeOff size={16} /> : <Eye size={16} />}
          {selected.hidden === false ? 'Hide again' : 'Reveal'}
        </button>
      )}

      {selected && (
        <button className="btn danger" onClick={onDelete} title="Delete (Del)">
          <Trash2 size={16} /> Remove
        </button>
      )}

      {!selected && <span className="ctx-hint">{info?.hint}</span>}
    </div>
  );
}
