import { Circle, EyeOff, Highlighter, Minus, MousePointer2, Pencil, Square, Type, ArrowUpRight } from 'lucide-react';
import type { Tool } from '../types';
import { TOOL_INFO } from '../lib/defaults';

const ICONS: Record<Tool, JSX.Element> = {
  select: <MousePointer2 size={20} />,
  text: <Type size={20} />,
  highlight: <Highlighter size={20} />,
  pen: <Pencil size={20} />,
  line: <Minus size={20} />,
  arrow: <ArrowUpRight size={20} />,
  rect: <Square size={20} />,
  ellipse: <Circle size={20} />,
  hide: <EyeOff size={20} />,
};

export default function ToolRail({ tool, onTool }: { tool: Tool; onTool: (t: Tool) => void }) {
  return (
    <nav className="tool-rail" aria-label="Tools">
      {TOOL_INFO.map((t) => (
        <button
          key={t.id}
          className={'tool-btn' + (tool === t.id ? ' active' : '')}
          onClick={() => onTool(t.id)}
          title={`${t.label} (${t.key}) - ${t.hint}`}
          aria-pressed={tool === t.id}
        >
          {ICONS[t.id]}
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
