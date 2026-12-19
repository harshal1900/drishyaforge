import {useCurrentFrame} from 'remotion';
import {fitPortraitCode, captionGap} from '../studio/codeFit';
import {CodeEditor} from '../studio/CodeEditor';
import {useMoment} from '../studio/motion';
import {useLayout} from '../studio/theme';
import type {Area, CodeSpec} from './types';

// The largest code size at which the excerpt fits the area, so phones can read it.
export const useCodeSize = (code: string, area: {w: number; h: number}) => {
  const {portrait} = useLayout();
  if (portrait) {
    // Include clearance in the height reserved by map views.
    const fit = fitPortraitCode(code, area.w, area.h - captionGap, false);
    return {size: fit.size, height: fit.height + captionGap};
  }
  const lines = code.split('\n');
  const longest = Math.max(...lines.map((l) => l.length));
  const size = Math.floor(Math.min(38, (area.w - 56) / (longest * 0.603), (area.h - 86) / (lines.length * 1.4)));
  if (size < 24) throw new Error(`Layout check: code excerpt is too large to read (${longest} characters wide, ${lines.length} lines). Shorten it.`);
  return {size, height: Math.ceil(lines.length * size * 1.4) + 86};
};

export const CodeBlock = ({file, code, accent = 'cyan', steps = [], area, start, center = true}: CodeSpec & {area: Area; start: number; center?: boolean}) => {
  const moment = useMoment();
  const {portrait} = useLayout();
  const {size, height} = useCodeSize(code, area);
  const panelHeight = portrait ? height - captionGap : height;
  if (useCurrentFrame() < start) return null;
  return (
    <CodeEditor code={code} title={file} at={start} charsPerFrame={24} numbers={false} dim={0.34} size={size} accent={accent}
      highlights={steps.map((s) => ({at: moment(s.at), lines: s.lines}))}
      style={{position: 'absolute', left: area.x, width: area.w, top: area.y + (center ? Math.max(0, (area.h - height) / 2) : 0), height: panelHeight}} />
  );
};
