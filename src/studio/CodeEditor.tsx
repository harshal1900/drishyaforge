import {useCurrentFrame} from 'remotion';
import {captionGap, fitPortraitCode} from './codeFit';
import {useFitGuard} from './guard';
import {Window} from './Window';
import {color, colors, type, useLayout} from './theme';

const TOKENS = /(\/\/.*$)|("(?:[^"\\]|\\.)*"(?=\s*:))|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(const|let|new|import|from|export|function|return|async|await|true|false|null|type)\b|\b(\d+(?:\.\d+)?)\b|([A-Za-z_]\w*(?=\())|\b([A-Z]\w*)\b/g;
const PAINT = [colors.muted, '#7cc7ff', '#8ee6a8', '#c4a1ff', '#ffb86b', '#ffd86b', '#6fe3d2'];

const highlight = (line: string) => {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKENS)) {
    out.push(line.slice(last, m.index));
    const group = m.slice(1).findIndex(Boolean);
    out.push(<span key={m.index} style={{color: PAINT[group]}}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  out.push(line.slice(last));
  return out;
};

export type Highlight = {at: number; lines: number[]};

// Syntax-highlighted code that types itself in from frame `at`, then spotlights lines.
export const CodeEditor = ({code, title, at = 0, charsPerFrame = 6, highlights = [], size = type.codeSize, accent = 'cyan', numbers = true, dim = 0.42, style}: {
  code: string; title: string; at?: number; charsPerFrame?: number; highlights?: Highlight[]; size?: number; accent?: string; numbers?: boolean; dim?: number; style?: React.CSSProperties;
}) => {
  const frame = useCurrentFrame();
  const ref = useFitGuard<HTMLDivElement>(`code "${title}"`);
  const {portrait, bottom} = useLayout();
  if (portrait && typeof style?.width === 'number' && typeof style.height === 'number' && typeof style.top === 'number') {
    const height = Math.min(style.height, bottom - captionGap - style.top);
    size = fitPortraitCode(code, style.width, height, numbers).size;
    style = {...style, height};
    dim = Math.max(dim, 0.72);
  }
  let budget = Math.max(0, (frame - at) * charsPerFrame);
  const spot = [...highlights].reverse().find((h) => frame >= h.at);
  return (
    <Window title={title} style={style}>
      <div ref={ref} style={{position: 'absolute', inset: 0, overflow: 'hidden', padding: '10px 0', fontFamily: type.code, fontSize: size, lineHeight: 1.4}}>
        {code.split('\n').map((line, i) => {
          const shown = line.slice(0, budget);
          const typing = budget > 0 && budget < line.length;
          budget = Math.max(0, budget - line.length - 1);
          const lit = spot?.lines.includes(i + 1);
          return (
            <div key={i} style={{display: 'flex', whiteSpace: portrait ? 'break-spaces' : 'pre', minHeight: size * 1.4, paddingRight: 24, background: lit ? `${color(accent)}24` : undefined, boxShadow: lit ? `inset 5px 0 0 ${color(accent)}` : undefined, opacity: spot && !lit ? dim : 1}}>
              {numbers ? <span style={{width: portrait ? 56 : 74, textAlign: 'right', marginRight: portrait ? 14 : 26, color: portrait ? colors.muted : '#56618a', flexShrink: 0}}>{i + 1}</span> : <span style={{width: 26, flexShrink: 0}} />}
              <span style={portrait ? {minWidth: 0, wordBreak: 'break-all', tabSize: 2} : undefined}>{highlight(shown)}{typing && <span style={{color: color(accent)}}>▍</span>}</span>
            </div>
          );
        })}
      </div>
    </Window>
  );
};
