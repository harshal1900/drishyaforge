import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {ResultCard, type Item} from '../studio/Cards';
import {CodeEditor, type Highlight} from '../studio/CodeEditor';
import {Message, Node, Wire} from '../studio/Diagram';
import {useCue, useEnter, useProgress, rise} from '../studio/motion';
import {Callout, Title} from '../studio/Text';
import {colors, type, useLayout} from '../studio/theme';
import {Window} from '../studio/Window';

type Moment = [line: number, fraction: number];
export type ExchangeProps = {
  title: string; app: string; item: Item; pending: string; result: string;
  agent: {label: string; detail: string}; backend: {label: string; detail: string};
  request: {label: string; file: string; code: string; highlight: number[]};
  reply: {label: string; file: string; code: string; highlight: number[]};
  note: string;
  /** Code on screen before the request is sent. */
  setup: {file: string; code: string; highlight: number[]};
  moments: {send: Moment; check: Moment; reply: Moment};
};

// Request and reply between an application and a remote service, with the real message shown.
export const Exchange = (p: ExchangeProps) => {
  const {portrait, margin, top, bottom, inner, width} = useLayout();
  const cue = useCue();
  const frame = useCurrentFrame();
  const send = cue(...p.moments.send);
  const arrive = send + 34;
  const check = cue(...p.moments.check);
  const reply = cue(...p.moments.reply);
  const done = reply + 34;
  const lookup = useProgress(check, check + 16);
  const back = useProgress(check + 30, check + 46);
  const flash = frame >= done && frame < done + 24 && Math.floor((frame - done) / 6) % 2 === 0 ? 1 : 0;

  const app = portrait
    ? {x: margin, y: top + 80, w: inner, h: 290}
    : {x: margin, y: top + 100, w: 780, h: 290};
  const agent = portrait
    ? {x: margin, y: app.y + app.h + 110, w: 390, h: 130}
    : {x: width - margin - 400, y: app.y + 20, w: 400, h: 150};
  const backend = portrait
    ? {x: width - margin - 390, y: agent.y, w: 390, h: 130}
    : {x: agent.x, y: agent.y + 230, w: 400, h: 150};
  const code = portrait
    ? {x: margin, y: agent.y + agent.h + 24, w: inner, h: bottom - agent.y - agent.h - 24}
    : {x: margin, y: app.y + app.h + 18, w: 1020, h: bottom - app.y - app.h - 18};
  const from = portrait ? {x: agent.x + agent.w / 2, y: app.y + app.h} : {x: app.x + app.w, y: app.y + 95};
  const to = portrait ? {x: agent.x + agent.w / 2, y: agent.y} : {x: agent.x, y: agent.y + agent.h / 2};
  const replying = frame >= reply;
  const sending = frame >= send;
  const message = replying ? p.reply : sending ? p.request : p.setup;
  const typeAt = replying ? reply : sending ? send : 6;
  const spot: Highlight[] = [{at: typeAt + (sending ? 16 : 40), lines: message.highlight}];
  const noteBox = portrait ? {top: app.y + app.h + 4, left: margin + 430, width: inner - 430} : {left: code.x + code.w + 40, top: backend.y + backend.h + 36, width: width - margin - code.x - code.w - 40};

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: margin, top: top - 20, width: inner}}>
        <Title text={p.title} size={portrait ? 58 : 66} />
      </div>
      <Window title={p.app} accent="green" glow={flash} style={{position: 'absolute', left: app.x, top: app.y, width: app.w, height: app.h, ...rise(useEnter(0))}}>
        <div style={{padding: 16}}>
          <ResultCard item={p.item} status={frame >= done ? p.result : p.pending} statusColor={frame >= done ? 'green' : 'amber'} busy={frame < done} flash={flash} />
        </div>
      </Window>
      <Wire from={from} to={to} at={8} />
      <Wire from={{x: agent.x + (portrait ? agent.w : agent.w / 2), y: portrait ? agent.y + 75 : agent.y + agent.h}} to={{x: portrait ? backend.x : backend.x + backend.w / 2, y: portrait ? backend.y + 75 : backend.y}} accent="violet" at={14} />
      <Node {...agent} {...p.agent} accent="blue" at={4} active={frame >= arrive && frame < reply ? 1 : 0} />
      <Node {...backend} {...p.backend} accent="violet" at={10} active={lookup * (1 - back)} />
      <CodeEditor key={message.file} code={message.code} title={message.file} at={typeAt} charsPerFrame={7} highlights={spot} accent={replying ? 'green' : 'cyan'} size={portrait ? 27 : 28} style={{position: 'absolute', left: code.x, top: code.y, width: code.w, height: code.h}} />
      <div style={{position: 'absolute', ...noteBox}}>
        {frame >= check && <Callout text={p.note} at={check} accent="violet" style={{fontSize: portrait ? 26 : 34, ...(portrait ? {padding: '10px 22px'} : {}), color: colors.text, fontFamily: type.body}} />}
      </div>
      <Message from={from} to={to} start={send} end={arrive} label={p.request.label} accent="cyan" size={26} />
      <Message from={portrait ? {x: agent.x + agent.w, y: agent.y + agent.h / 2} : {x: agent.x + 200, y: agent.y + agent.h}} to={portrait ? {x: backend.x, y: backend.y + backend.h / 2} : {x: backend.x + 200, y: backend.y}} start={check} end={check + 16} hold={8} label="check" accent="violet" size={24} />
      <Message from={to} to={from} start={reply} end={done} label={p.reply.label} accent="green" size={26} />
    </AbsoluteFill>
  );
};
