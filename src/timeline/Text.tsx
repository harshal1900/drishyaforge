// Drawn layers: type, cards, diagrams, particles and characters. Each fills the rectangle it is given.
import {AbsoluteFill, Img} from 'remotion';
import {pick, type Palette} from './brand';
import {hasUnspaced, joinText} from '../../engine/text-break.mjs';
import {cutWord, flexSide, textDirection} from './direction';
import {breakStyle, fitText} from './layout';
import {useMeasure} from './measure';
import {ease, particles, wordProgress, words} from './motion';
import {fileSrc} from './source';
import type {Box, Layer} from './types';

export type DrawnProps = {
  layer: Layer; rect: Box; colors: Palette; t: number; length: number; frame: number; reveal: number; tall: boolean; creator: boolean;
  speaking: boolean; brand: {name?: string; tagline?: string; cta?: string}; logo?: string;
};

const shadow = '0 4px 24px rgba(0,0,0,0.55)';
const centre: React.CSSProperties = {display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center'};
const SIDE = {left: 'flex-start', center: 'center', right: 'flex-end'} as const;
/** The layer's own size, weight, colour and alignment, each falling back to what the design chose. */
const styled = (layer: Layer, colors: Palette, size: number, weight: number, color: string) => ({
  size: layer.style?.size ?? size, weight: layer.style?.weight ?? weight, color: layer.style?.color ? pick(layer.style.color, colors, color) : color,
});
const css = ({size, weight, color}: {size: number; weight: number; color: string}): React.CSSProperties => ({fontSize: size, fontWeight: weight, color});
const aligned = (layer: Layer): React.CSSProperties => (layer.style?.align ? {alignItems: SIDE[layer.style.align], textAlign: layer.style.align} : {});

/** Highlighted words take the accent colour; `reveal` types or counts words in. */
const Marked = ({layer, colors, reveal}: {layer: Layer; colors: Palette; reveal: number}) => {
  const list = words(layer.text ?? '', layer.highlight);
  const byWord = layer.enter?.type === 'wordByWord';
  const total = list.reduce((n, w) => n + w.word.length + (w.space ? 1 : 0), 0);
  let used = 0;
  return (
    <>
      {list.map(({word, highlighted, space}, i) => {
        const chars = byWord ? (reveal * list.length > i ? word.length : 0) : Math.max(0, Math.min(word.length, Math.round(reveal * total) - used));
        const [shown, rest] = cutWord(word, chars);
        used += word.length + (space ? 1 : 0);
        return (
          <span key={i} style={{color: highlighted ? colors.secondary : undefined}}>
            {shown}<span style={{visibility: 'hidden'}}>{rest}</span>{space ? ' ' : ''}
          </span>
        );
      })}
    </>
  );
};
const typed = (layer: Layer) => layer.enter?.type === 'typewriter' || layer.enter?.type === 'wordByWord';

/** fitText measured in the layer's own type, once the fonts have loaded. */
const useFit = (layer: Layer) => {
  const measure = useMeasure();
  return (text: string, rect: {w: number; h: number}, max: number, weight: number, uppercase = false) => {
    const measured = measure(layer.style?.weight ?? weight, layer.style?.family);
    return fitText(text, rect, max, 20, 1.18, measured && uppercase ? (t) => measured(t.toUpperCase()) : measured);
  };
};

const Words = ({layer, rect, colors, reveal, max, weight = 700}: DrawnProps & {max: number; weight?: number}) => {
  const fit = useFit(layer);
  const s = styled(layer, colors, fit(layer.text ?? '', rect, max, weight), weight, pick(layer.color, colors, colors.text));
  return (
    <div style={{...centre, width: '100%', height: '100%', ...aligned(layer)}}>
      <div style={{direction: textDirection(layer.text), fontSize: s.size, fontWeight: s.weight, lineHeight: 1.18, color: s.color, textShadow: shadow, whiteSpace: 'pre-wrap', textWrap: 'balance', overflowWrap: 'break-word'}}>
        <Marked layer={layer} colors={colors} reveal={typed(layer) ? reveal : 1} />
      </div>
    </div>
  );
};

const Kinetic = ({layer, rect, colors, t, length, creator}: DrawnProps) => {
  const list = words(layer.text ?? '', layer.highlight);
  const fit = useFit(layer);
  const s = styled(layer, colors, fit(layer.text ?? '', rect, creator ? 150 : 100, 800, creator), 800, colors.text);
  const size = s.size;
  const direction = textDirection(layer.text);
  // Without spaces between words the gap goes only where the text has one.
  const gap = hasUnspaced(layer.text) ? 0 : size * 0.28;
  return (
    <div style={{...centre, width: '100%', height: '100%', ...aligned(layer)}}>
      <div style={{display: 'flex', direction, flexWrap: 'wrap', justifyContent: flexSide(layer.style?.align ?? 'center', direction), columnGap: gap, fontSize: size, fontWeight: s.weight, lineHeight: 1.14, textShadow: shadow, textTransform: creator ? 'uppercase' : undefined}}>
        {list.map(({word, highlighted, space}, i) => {
          const p = wordProgress(i, list.length, t, length);
          return (
            <span key={i} style={{display: 'inline-block', marginRight: !gap && space ? size * 0.28 : undefined, opacity: Math.min(1, Math.max(0, p * 2)), transform: `translateY(${(1 - p) * size * 0.4}px) scale(${highlighted && creator ? 1.08 : 1})`, color: highlighted ? colors.secondary : s.color}}>{word}</span>
          );
        })}
      </div>
    </div>
  );
};

const Callout = (p: DrawnProps) => (
  <div style={{width: '100%', height: '100%', boxSizing: 'border-box', padding: 14, borderRadius: 18, border: `4px solid ${p.colors.secondary}`, background: 'rgba(3,6,14,0.84)'}}>
    <Words {...p} rect={{...p.rect, w: p.rect.w - 40, h: p.rect.h - 40}} max={48} />
  </div>
);

const LowerThird = ({layer, rect, colors}: DrawnProps) => {
  const [name, ...rest] = (layer.text ?? '').split('\n');
  const fit = useFit(layer);
  const s = styled(layer, colors, fit(name, {w: rect.w - 40, h: rect.h * 0.55}, 56, 800), 800, colors.text);
  const size = s.size;
  // In a right-to-left language the accent bar and the default alignment move to the right.
  const direction = textDirection(layer.text);
  return (
    <div style={{width: '100%', height: '100%', display: 'flex', direction, alignItems: 'stretch', textAlign: layer.style?.align ?? (direction === 'rtl' ? 'right' : 'left')}}>
      <div style={{width: 10, background: colors.primary}} />
      <div style={{flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 22px', background: `linear-gradient(${direction === 'rtl' ? 270 : 90}deg, rgba(3,6,14,0.9), rgba(3,6,14,0.55))`}}>
        <div style={{fontSize: size, fontWeight: s.weight, color: s.color}}>{name}</div>
        {rest.length > 0 && <div style={{fontSize: size * 0.6, color: colors.secondary}}>{joinText(rest)}</div>}
      </div>
    </div>
  );
};

const Pill = ({text, colors, size, weight = 800, color = '#fff'}: {text: string; colors: Palette; size: number; weight?: number; color?: string}) => (
  <div style={{display: 'inline-block', direction: textDirection(text), padding: `${size * 0.45}px ${size * 1.1}px`, borderRadius: size * 2, background: colors.primary, color, fontSize: size, fontWeight: weight, boxShadow: '0 10px 30px rgba(0,0,0,0.4)'}}>{text}</div>
);
const Cta = ({layer, rect, colors}: DrawnProps) => {
  const fit = useFit(layer);
  return <div style={{...centre, width: '100%', height: '100%', ...aligned(layer)}}><Pill text={layer.text ?? ''} colors={colors} {...styled(layer, colors, fit(layer.text ?? '', {w: rect.w * 0.75, h: rect.h * 0.55}, 56, 800), 800, '#fff')} /></div>;
};

/** The closing card: logo, name, tagline and call to action. Only what the brand actually supplies is shown. */
const EndCard = ({layer, rect, colors, t, brand, logo}: DrawnProps) => {
  const headline = layer.text ?? brand.name ?? '';
  const fit = useFit(layer);
  const step = (n: number) => {
    const p = ease('easeOut', (t - n * 0.18) / 0.45);
    return {opacity: p, transform: `translateY(${(1 - p) * 30}px)`};
  };
  return (
    <div style={{...centre, width: '100%', height: '100%', gap: rect.h * 0.04, ...aligned(layer)}}>
      {logo && <Img src={fileSrc(logo)} style={{maxWidth: '50%', maxHeight: '30%', objectFit: 'contain', ...step(0)}} />}
      {headline && <div style={{direction: textDirection(headline), ...css(styled(layer, colors, fit(headline, {w: rect.w * 0.9, h: rect.h * 0.25}, 96, 800), 800, colors.text)), ...step(1)}}>{headline}</div>}
      {brand.tagline && <div style={{direction: textDirection(brand.tagline), fontSize: fit(brand.tagline, {w: rect.w * 0.85, h: rect.h * 0.16}, 48, 400), color: colors.secondary, ...step(2)}}>{brand.tagline}</div>}
      {brand.cta && <div style={step(3)}><Pill text={brand.cta} colors={colors} size={fit(brand.cta, {w: rect.w * 0.6, h: rect.h * 0.08}, 44, 800)} /></div>}
    </div>
  );
};

const Diagram = ({layer, rect, colors, t, length, tall}: DrawnProps) => {
  const fit = useFit(layer);
  const items = (Array.isArray(layer.items) ? layer.items : (layer.text ?? '').split(/->|→|\n/)).map((s) => String(s).trim()).filter(Boolean).slice(0, 8);
  const count = Math.max(1, items.length);
  const node = tall ? {w: rect.w * 0.8, h: (rect.h / count) * 0.66} : {w: (rect.w / count) * 0.76, h: rect.h * 0.5};
  const s = styled(layer, colors, Math.min(...items.map((item) => fit(item, {w: node.w - 24, h: node.h - 16}, 44, 700)), 44), 700, colors.text);
  const direction = textDirection(items.join(' '));
  return (
    <div style={{...centre, width: '100%', height: '100%', direction, flexDirection: tall ? 'column' : 'row', justifyContent: 'space-between'}}>
      {items.map((item, i) => {
        const p = ease('easeOut', (t - i * Math.min(0.8, (length * 0.6) / count)) / 0.45);
        return [
          i > 0 && <div key={`a${i}`} style={{fontSize: 40, color: colors.secondary, opacity: p}}>{tall ? '↓' : direction === 'rtl' ? '←' : '→'}</div>,
          <div key={i} style={{...centre, width: node.w, height: node.h, borderRadius: 18, border: `3px solid ${colors.primary}`, background: 'rgba(3,6,14,0.82)', fontSize: s.size, fontWeight: s.weight, color: s.color, opacity: p, transform: `scale(${0.85 + 0.15 * p})`}}>{item}</div>,
        ];
      })}
    </div>
  );
};

const Particles = ({layer, rect, colors, t}: DrawnProps) => (
  <AbsoluteFill style={{overflow: 'hidden'}}>
    {particles(layer.id, layer.count ?? 40, t, layer.variant === 'fall' ? 'fall' : 'rise').map((p, i) => (
      <div key={i} style={{position: 'absolute', left: p.x * rect.w, top: p.y * rect.h, width: p.size, height: p.size, borderRadius: '50%', opacity: p.opacity, background: pick(layer.color, colors, colors.secondary)}} />
    ))}
  </AbsoluteFill>
);

/** Line-breaking rules are inherited, so one box around a layer covers all of its text. */
export const Drawn = (p: DrawnProps) => {
  const rules = breakStyle([p.layer.text, ...(Array.isArray(p.layer.items) ? p.layer.items : []), p.brand.name, p.brand.tagline, p.brand.cta].join(' '));
  return Object.keys(rules).length ? <div style={{display: 'contents', ...rules}}><Kind {...p} /></div> : <Kind {...p} />;
};

const Kind = (p: DrawnProps) => {
  switch (p.layer.type) {
    case 'color': return <AbsoluteFill style={{background: pick(p.layer.color, p.colors, p.colors.background)}} />;
    case 'title': return <Words {...p} max={p.creator ? 130 : 104} weight={800} />;
    case 'text': return <Words {...p} max={52} weight={600} />;
    case 'kinetic': return <Kinetic {...p} />;
    case 'callout': return <Callout {...p} />;
    case 'lowerThird': return <LowerThird {...p} />;
    case 'cta': return <Cta {...p} />;
    case 'endCard': return <EndCard {...p} />;
    case 'diagram': return <Diagram {...p} />;
    case 'particles': return <Particles {...p} />;
    default: return null;
  }
};
