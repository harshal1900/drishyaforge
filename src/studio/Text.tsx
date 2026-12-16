import type {CSSProperties, ReactNode} from 'react';
import {rise, useEnter} from './motion';
import {color, colors, type} from './theme';

// Words written as **like this** are highlighted.
export const Rich = ({text, accent = 'cyan'}: {text: string; accent?: string}) => (
  <>
    {text.split('**').map((part, i) =>
      i % 2 ? <span key={i} style={{color: color(accent)}}>{part}</span> : <span key={i}>{part}</span>,
    )}
  </>
);

export const Title = ({text, at = 0, size = type.title, accent, align = 'left'}: {text: string; at?: number; size?: number; accent?: string; align?: 'left' | 'center'}) => (
  <div style={{...rise(useEnter(at)), fontFamily: type.heading, fontWeight: 700, fontSize: size, lineHeight: 1.08, letterSpacing: -size * 0.02, textAlign: align, whiteSpace: 'pre-line'}}>
    <Rich text={text} accent={accent} />
  </div>
);

export const Pill = ({children, accent = 'blue', style}: {children: ReactNode; accent?: string; style?: CSSProperties}) => (
  <div style={{display: 'inline-flex', alignItems: 'center', gap: 12, padding: '8px 22px', borderRadius: 99, border: `2px solid ${color(accent)}66`, background: `${color(accent)}1f`, fontSize: type.minSize, fontWeight: 600, whiteSpace: 'nowrap', ...style}}>
    <span style={{width: 12, height: 12, borderRadius: 9, background: color(accent), boxShadow: `0 0 14px ${color(accent)}`}} />
    {children}
  </div>
);

export const Callout = ({text, at = 0, accent = 'amber', style}: {text: string; at?: number; accent?: string; style?: CSSProperties}) => (
  <div style={{...rise(useEnter(at), 20), padding: '18px 28px', borderRadius: 18, borderLeft: `6px solid ${color(accent)}`, background: colors.surfaceHigh, fontSize: type.bodySize, fontWeight: 600, lineHeight: 1.3, boxShadow: '0 20px 50px rgba(0,0,0,0.4)', ...style}}>
    <Rich text={text} accent={accent} />
  </div>
);
