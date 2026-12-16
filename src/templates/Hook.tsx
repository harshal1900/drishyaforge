import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {ResultCard, type Item} from '../studio/Cards';
import {useFitGuard} from '../studio/guard';
import {rise, useCue, useEnter, useProgress} from '../studio/motion';
import {Title} from '../studio/Text';
import {colors, type, useLayout} from '../studio/theme';
import {Window} from '../studio/Window';

export type HookProps = {app: string; question: string; wall: string; before: string; after: string; items: Item[]; turn: number; field?: string; button?: string};

// Opening: a chat answer as a wall of text turns into a usable screen.
export const Hook = ({app, question, wall, before, after, items, turn, field, button}: HookProps) => {
  const {portrait, margin, top, bottom, width, inner} = useLayout();
  const cue = useCue();
  const frame = useCurrentFrame();
  const flip = cue(0, turn);
  const out = useProgress(flip - 8, flip + 6);
  const typed = question.slice(0, Math.max(0, Math.floor((frame + 14) * 1.6)));
  const stream = wall.slice(0, Math.max(0, Math.floor((frame - 34) * 7)));
  const win = useEnter(-30); // already there on the first frame, which is also the preview image
  const ref = useFitGuard<HTMLDivElement>('chat window');
  const box = portrait
    ? {left: margin, top: top + 230, width: inner, height: bottom - top - 230}
    : {left: width - margin - 960, top, width: 960, height: bottom - top};
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: margin, top: portrait ? top : 270, width: portrait ? inner : 720}}>
        <div style={{position: 'relative'}}>
          <div style={{opacity: 1 - out}}><Title text={before} accent="red" size={portrait ? 76 : 96} at={8} /></div>
          <div style={{position: 'absolute', top: 0, left: 0, right: 0}}><Title text={after} accent="cyan" size={portrait ? 76 : 96} at={flip} /></div>
        </div>
      </div>
      <Window title={app} accent="cyan" glow={out * 0.8} style={{position: 'absolute', ...box, ...rise(win, 60)}}>
        <div ref={ref} style={{position: 'absolute', inset: 0, padding: 34, display: 'flex', flexDirection: 'column', gap: 24, overflow: 'hidden'}}>
          <div style={{alignSelf: 'flex-end', background: colors.blue, borderRadius: '24px 24px 6px 24px', padding: '16px 28px', fontSize: type.bodySize, fontWeight: 600, minHeight: 36}}>{typed}</div>
          <div style={{position: 'relative', flex: 1}}>
            <div style={{opacity: 1 - out, transform: `scale(${1 - out * 0.15})`, fontSize: type.bodySize - 4, lineHeight: 1.55, color: '#c6cde4'}}>{stream}</div>
            <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', gap: 20}}>
              {field && <Appear at={flip}><div style={{padding: '16px 26px', borderRadius: 16, border: `1.5px solid ${colors.line}`, fontSize: type.minSize + 4, fontWeight: 600}}>{field}</div></Appear>}
              {items.map((item, i) => <Appear key={i} at={flip + 6 + i * 6} front={i === 0}><ResultCard item={item} click={i === 0 ? flip + 56 : undefined} /></Appear>)}
              {button && <Appear at={flip + 22}><div style={{padding: '16px 26px', borderRadius: 16, textAlign: 'center', background: colors.blue, fontSize: type.bodySize, fontWeight: 700}}>{button}</div></Appear>}
            </div>
          </div>
        </div>
      </Window>
    </AbsoluteFill>
  );
};

const Appear = ({at, children, front}: {at: number; children: React.ReactNode; front?: boolean}) => <div style={{...rise(useEnter(at), 50), position: 'relative', zIndex: front ? 2 : undefined}}>{children}</div>;
