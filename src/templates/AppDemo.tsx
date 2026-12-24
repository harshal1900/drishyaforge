// Scenes built from captured application screens (demos/capture): reusable for any app or topic.
import {AbsoluteFill, Img, OffthreadVideo, useCurrentFrame, useVideoConfig} from 'remotion';
import {fileSrc} from '../timeline/source';
import {CodeEditor} from '../studio/CodeEditor';
import {Cursor} from '../studio/Cursor';
import {Message, Node, Wire} from '../studio/Diagram';
import {useCue, useEnter, useProgress, rise} from '../studio/motion';
import {PACKET_FRAMES} from '../studio/soundtrack';
import {Pill, Title} from '../studio/Text';
import {colors, useLayout} from '../studio/theme';

type Moment = [line: number, fraction: number];
type Shot = {file: string; width: number; height: number; at: Moment};
/** The part of the screen (fractions of its height) that matters in this scene. Used for the 4:5 close-up. */
type Focus = {y: number; h: number};
export type AppDemoProps = {
  title: string;
  app: {label: string; detail: string};
  remote: {label: string; detail: string};
  /** Screens in the order they appear. The first is on screen from the start. */
  shots: Shot[];
  focus: Focus;
  /** While the remote side is working: its box pulses and shows `detail`. */
  busy?: {from: Moment; to: Moment; detail: string};
  /** A click on the screenshot; x and y are fractions of its size, as recorded in the capture manifest. */
  click?: {at: Moment; x: number; y: number};
  flow: {at: Moment; label: string; from: 'app' | 'remote'; accent: string}[];
  panels: {at: Moment; file: string; code: string; highlight: number[]; accent: string}[];
};

const frameStyle: React.CSSProperties = {borderRadius: 24, overflow: 'hidden', border: `1.5px solid ${colors.line}`, boxShadow: '0 40px 90px rgba(0,0,0,0.55)'};

export const AppDemo = (p: AppDemoProps) => {
  const {portrait, margin, top, bottom, inner, width} = useLayout();
  const cue = useCue();
  const frame = useCurrentFrame();
  // 16:9 shows the whole screen. 4:5 is narrow, so it shows a close-up of the part being explained.
  const ratio = p.shots[0].width / p.shots[0].height;
  const view = portrait ? p.focus : {y: 0, h: 1};
  const imageW = portrait ? Math.round(inner * 0.95) : Math.round((bottom - top - 80) * ratio);
  const shot = {x: margin, y: top + (portrait ? 58 : 80), w: portrait ? inner : imageW, h: Math.round((imageW / ratio) * view.h)};
  const inset = (shot.w - imageW) / 2;
  const right = portrait ? {x: margin, w: inner} : {x: shot.x + shot.w + 40, w: width - margin - shot.x - shot.w - 40};
  const nodeH = portrait ? 72 : 130;
  const nodeW = portrait ? 236 : 250;
  const row = portrait ? shot.y + shot.h + 12 : shot.y;
  const app = {x: right.x, y: row};
  const remote = {x: right.x + right.w - nodeW, y: row};
  const fromApp = {x: app.x + nodeW, y: row + nodeH / 2};
  const atRemote = {x: remote.x, y: row + nodeH / 2};
  const codeY = row + nodeH + (portrait ? 12 : 30);
  const code = {x: right.x, y: codeY, w: right.w, h: bottom - codeY};
  const onShot = (x: number, y: number) => ({x: shot.x + inset + imageW * x, y: shot.y + shot.h * ((y - view.y) / view.h)});
  const panel = [...p.panels].reverse().find((x) => frame >= cue(...x.at)) ?? p.panels[0];
  const panelAt = Math.max(6, cue(...panel.at));
  const arriving = p.flow.find((f) => frame >= cue(...f.at) + PACKET_FRAMES && frame < cue(...f.at) + PACKET_FRAMES + 20);
  const appear = useEnter(0);
  const busy = p.busy && frame >= cue(...p.busy.from) && frame < cue(...p.busy.to) ? p.busy : null;
  const pulse = 0.55 + 0.45 * Math.sin(frame / 5);

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: margin, top: top - 20, width: inner}}>
        <Title text={p.title} size={portrait ? 54 : 62} />
      </div>
      <div style={{position: 'absolute', left: shot.x, top: shot.y, width: shot.w, height: shot.h, background: colors.surface, ...frameStyle, ...rise(appear)}}>
        {p.shots.map((s, i) => (
          <ShotImage key={s.file} file={s.file} left={inset} width={imageW} top={-(view.y / view.h) * 100} height={100 / view.h} at={i === 0 ? -10 : cue(...s.at)} />
        ))}
      </div>
      <Wire from={fromApp} to={atRemote} at={8} />
      <Node {...app} w={nodeW} h={nodeH} {...p.app} compact={portrait} accent="green" at={4} active={arriving?.from === 'remote' ? 1 : 0} />
      <Node {...remote} w={nodeW} h={nodeH} {...p.remote} detail={busy?.detail ?? p.remote.detail} compact={portrait} accent="blue" at={8} active={busy ? pulse : arriving?.from === 'app' ? 1 : 0} />
      <CodeEditor key={panel.file} code={panel.code} title={panel.file} at={panelAt} charsPerFrame={9} highlights={[{at: panelAt + 20, lines: panel.highlight}]} accent={panel.accent} size={portrait ? 23 : 26} style={{position: 'absolute', left: code.x, top: code.y, width: code.w, height: code.h, ...rise(appear)}} />
      {p.flow.map((f) => (
        <Message key={f.label} from={f.from === 'app' ? fromApp : atRemote} to={f.from === 'app' ? atRemote : fromApp} start={cue(...f.at)} end={cue(...f.at) + PACKET_FRAMES} label={f.label} accent={f.accent} size={26} />
      ))}
      {p.click && frame < cue(...p.click.at) + 30 && (
        <Cursor from={onShot(0.55, view.y + view.h * 0.9)} to={onShot(p.click.x, p.click.y)} start={cue(...p.click.at) - 24} click={cue(...p.click.at)} />
      )}
    </AbsoluteFill>
  );
};

const ShotImage = ({file, left, width, top, height, at}: {file: string; left: number; width: number; top: number; height: number; at: number}) => (
  <Img src={fileSrc(file)} style={{position: 'absolute', left, width, top: `${top}%`, height: `${height}%`, opacity: useProgress(at, at + 8)}} />
);

export type RecordingProps = {title: string; file: string; width: number; height: number; seconds: number; startAt: number; label: string};

// A captured screen recording, played in full. It is sped up only if the narration is shorter, and then says so.
export const Recording = (p: RecordingProps) => {
  const {portrait, margin, top, bottom, inner, width} = useLayout();
  const {fps, durationInFrames} = useVideoConfig();
  const scene = useCue()(99, 1);
  const length = Math.min(scene, durationInFrames);
  const rate = Math.max(1, (p.seconds - p.startAt) / (length / fps));
  const height = bottom - top - 100;
  const w = Math.min(inner, Math.round((height * p.width) / p.height));
  const enter = useEnter(0);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: margin, top: top - 20, width: inner}}>
        <Title text={p.title} size={portrait ? 54 : 62} />
      </div>
      <div style={{position: 'absolute', left: (width - w) / 2, top: top + 90, width: w, height: Math.round((w * p.height) / p.width), ...frameStyle, ...rise(enter)}}>
        <OffthreadVideo src={fileSrc(p.file)} startFrom={Math.round(p.startAt * fps)} playbackRate={rate} muted style={{width: '100%', height: '100%'}} />
      </div>
      <div style={{position: 'absolute', right: margin, top: 34}}>
        <Pill accent="cyan">{rate > 1.02 ? `${p.label} · ${rate.toFixed(1)}× speed` : p.label}</Pill>
      </div>
    </AbsoluteFill>
  );
};
