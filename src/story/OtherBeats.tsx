import {OffthreadVideo, Sequence, useVideoConfig} from 'remotion';
import {fileSrc} from '../timeline/source';
import {useFitGuard} from '../studio/guard';
import {rise, useEnter, useMoment} from '../studio/motion';
import {Pill, Rich} from '../studio/Text';
import {color, colors, type, useLayout} from '../studio/theme';
import {panel} from '../studio/Window';
import {Banner} from './MapBeat';
import type {Area, CodeView, CompareView, HeadlineView, TransformView, TreeView, VideoView} from './types';
import {CodeBlock} from './CodeBlock';

type P<T> = T & {area: Area; start: number};

export const CodeBeat = ({area, start, code, note}: P<CodeView>) => (
  <>
    <CodeBlock {...code} area={{...area, h: area.h - (note ? 110 : 0)}} start={start} />
    {note && <Banner {...note} left={area.x} width={area.w} top={area.y + area.h - 86} />}
  </>
);

export const CompareBeat = ({area, start, sides}: P<CompareView>) => {
  const {portrait, tall} = useLayout();
  // Leave room for two-line subtitles at the bottom of tall phone screens.
  return (
    <div style={{position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h - (tall ? 32 : 0),
      display: 'flex', flexDirection: portrait ? 'column' : 'row', gap: portrait ? 20 : 30}}>
      {sides.map((s) => <Side key={s.label} {...s} start={start} />)}
    </div>
  );
};

const Side = ({label, accent, points, code, at, start}: CompareView['sides'][number] & {start: number}) => {
  const moment = useMoment();
  const {portrait} = useLayout();
  const from = at ? moment(at) : start;
  const ref = useFitGuard<HTMLDivElement>(`comparison "${label}"`);
  return (
    <div ref={ref} style={{
      ...panel, ...rise(useEnter(from), portrait ? 16 : 50), flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden',
      padding: portrait ? '20px 28px' : '30px 40px', borderTop: `8px solid ${color(accent)}`,
      display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: portrait ? 12 : 22, overflowWrap: 'anywhere',
    }}>
      <div style={{fontSize: portrait ? 46 : 52, fontWeight: 800, color: color(accent), lineHeight: 1.12, textWrap: 'balance'}}>{label}</div>
      {points.map((point) => <div key={point} style={{fontSize: 38, fontWeight: 600, lineHeight: 1.25}}>{point}</div>)}
      {code && <div style={{fontFamily: type.code, fontSize: 30, color: colors.muted, whiteSpace: 'pre'}}>{code}</div>}
    </div>
  );
};

// Which component contains which, as a short indented list.
export const TreeBeat = ({area, start, rows, note}: P<TreeView>) => {
  const rowH = Math.min(92, (area.h - (note ? 110 : 0)) / rows.length);
  const top = area.y + (area.h - (note ? 110 : 0) - rowH * rows.length) / 2;
  return (
    <>
      {rows.map((row, i) => <Row key={row.label} {...row} at={start + 4 + i * 5} left={area.x + row.depth * 74} top={top + i * rowH} width={area.w - row.depth * 74} height={rowH - 12} />)}
      {note && <Banner {...note} left={area.x} width={area.w} top={area.y + area.h - 86} />}
    </>
  );
};

const Row = ({label, detail, accent = 'blue', depth, at, left, top, width, height}: TreeView['rows'][number] & {at: number; left: number; top: number; width: number; height: number}) => {
  const ref = useFitGuard<HTMLDivElement>(`tree row "${label}"`);
  return (
    <div style={{position: 'absolute', left, top, width, height, ...rise(useEnter(at), 20)}}>
      {depth > 0 && <div style={{position: 'absolute', left: -44, top: -18, width: 34, height: height / 2 + 18, borderLeft: `4px solid ${colors.line}`, borderBottom: `4px solid ${colors.line}`, borderBottomLeftRadius: 12}} />}
      <div ref={ref} style={{...panel, borderRadius: 18, height: '100%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '0 28px', borderLeft: `8px solid ${color(accent)}`, whiteSpace: 'nowrap'}}>
        <span style={{fontFamily: type.code, fontSize: 36, fontWeight: 700}}>{label}</span>
        {detail && <span style={{fontSize: 30, color: colors.muted}}>{detail}</span>}
      </div>
    </div>
  );
};

export const HeadlineBeat = ({area, start, big, sub, small}: P<HeadlineView>) => {
  const {portrait} = useLayout();
  return (
    <div style={{position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: 40}}>
      <div style={{...rise(useEnter(start), 60), fontFamily: type.heading, fontSize: portrait ? 128 : 160, fontWeight: 800, lineHeight: 1.05, whiteSpace: 'pre-line'}}><Rich text={big} /></div>
      {sub && <div style={{...rise(useEnter(start + 12)), fontSize: 48, color: colors.muted, lineHeight: 1.35, whiteSpace: 'pre-line'}}>{sub}</div>}
      {small && <Small {...small} />}
    </div>
  );
};

const Small = ({at, text, accent = 'violet'}: {at: Parameters<ReturnType<typeof useMoment>>[0]; text: string; accent?: string}) => {
  const moment = useMoment();
  return <div style={rise(useEnter(moment(at)))}><Pill accent={accent} style={{fontSize: 36}}>{text}</Pill></div>;
};

export const TransformBeat = ({area, start, ...p}: P<TransformView>) => {
  const {portrait} = useLayout();
  const moment = useMoment();
  const fn = useEnter(moment(p.cues.fn));
  const out = useEnter(moment(p.cues.output));
  const outside = useEnter(moment(p.cues.outside));
  const value: React.CSSProperties = {fontSize: 76, fontWeight: 800, fontVariantNumeric: 'tabular-nums'};
  const arrow = <div style={{fontSize: 54, color: colors.muted, lineHeight: 1}}>{portrait ? '↓' : '→'}</div>;
  return (
    <div style={{position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, display: 'flex', flexDirection: portrait ? 'column' : 'row', gap: 36, alignItems: 'stretch'}}>
      <div style={{...panel, ...rise(useEnter(start)), flex: 2.4, borderColor: color('green'), display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22}}>
        <Pill accent="green" style={{fontSize: 34}}>{p.frame}</Pill>
        <div style={{...value, color: colors.muted}}>{p.input}</div>
        {arrow}
        <div style={{...rise(fn), fontFamily: type.code, fontSize: 36, fontWeight: 700, padding: '18px 30px', borderRadius: 18, background: `${color('cyan')}22`, border: `2px solid ${color('cyan')}`, whiteSpace: 'pre', textAlign: 'center'}}>{p.fn}</div>
        {arrow}
        <div style={{...value, ...rise(out), color: color('green')}}>{p.output}</div>
      </div>
      <div style={{...rise(outside), flex: 1, borderRadius: 26, border: `3px dashed ${colors.line}`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: colors.muted}}>
        <div style={{fontSize: 46, fontWeight: 700}}>{p.outside.label}</div>
        <div style={{fontSize: 38, fontWeight: 700, color: color('amber')}}>{p.outside.detail}</div>
      </div>
    </div>
  );
};

export const VideoBeat = ({area, start, ...p}: P<VideoView>) => {
  const {fps} = useVideoConfig();
  const {portrait} = useLayout();
  const crop = (!portrait && p.wide) || {x: 0, y: 0, w: 1, h: 1};
  const ratio = (p.height * crop.h) / (p.width * crop.w);
  const w = Math.min(area.w, Math.round(area.h / ratio));
  const full = w / crop.w;
  return (
    <>
      <div style={{position: 'absolute', left: area.x + (area.w - w) / 2, top: area.y, width: w, height: Math.round(w * ratio), borderRadius: 30, overflow: 'hidden', border: `1.5px solid ${colors.line}`, boxShadow: '0 40px 90px rgba(0,0,0,0.55)', ...rise(useEnter(start))}}>
        <Sequence from={start} layout="none">
          <OffthreadVideo src={fileSrc(p.file)} startFrom={Math.round(p.startAt * fps)} muted style={{position: 'absolute', left: -crop.x * full, top: (-crop.y * full * p.height) / p.width, width: full, height: (full * p.height) / p.width}} />
        </Sequence>
      </div>
    </>
  );
};
