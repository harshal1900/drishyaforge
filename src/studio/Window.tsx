import type {CSSProperties, ReactNode} from 'react';
import {color, colors, type} from './theme';

export const panel: CSSProperties = {
  background: `linear-gradient(180deg, ${colors.surfaceHigh}f2, ${colors.surface}f5)`,
  border: `1.5px solid ${colors.line}`,
  borderRadius: 26,
  boxShadow: '0 40px 90px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.07)',
};

// Application or browser window. Give `url` for a browser address bar.
export const Window = ({title, url, accent, glow = 0, children, style}: {title?: string; url?: string; accent?: string; glow?: number; children: ReactNode; style?: CSSProperties}) => (
  <div style={{...panel, display: 'flex', flexDirection: 'column', overflow: 'hidden', ...(glow ? {borderColor: color(accent), boxShadow: `0 0 ${70 * glow}px ${color(accent)}55, 0 40px 90px rgba(0,0,0,0.55)`} : {}), ...style}}>
    <div style={{height: 62, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 11, padding: '0 24px', borderBottom: `1.5px solid ${colors.line}`}}>
      {['#ff5f57', '#febc2e', '#28c840'].map((c) => <span key={c} style={{width: 15, height: 15, borderRadius: 9, background: c}} />)}
      <span style={{marginLeft: 16, fontSize: type.minSize, color: colors.muted, fontWeight: 600, whiteSpace: 'nowrap', ...(url ? {background: '#0006', borderRadius: 99, padding: '4px 22px', fontFamily: type.code, fontSize: 22} : {})}}>
        {url ?? title}
      </span>
    </div>
    <div style={{flex: 1, position: 'relative', minHeight: 0}}>{children}</div>
  </div>
);
