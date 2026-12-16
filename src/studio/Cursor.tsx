import {interpolate, useCurrentFrame} from 'remotion';
import {clamp} from './motion';
import type {Point} from './Diagram';

// Mouse pointer for interactive demonstrations: moves, then clicks at `click`.
export const Cursor = ({from, to, start, click}: {from: Point; to: Point; start: number; click: number}) => {
  const frame = useCurrentFrame();
  if (frame < start) return null;
  const p = interpolate(frame, [start, click - 4], [0, 1], {...clamp, easing: (t) => 1 - (1 - t) ** 3});
  const ring = interpolate(frame, [click, click + 14], [0, 1], clamp);
  return (
    // It fades after the click so it does not cover what was clicked.
    <div style={{position: 'absolute', left: from.x + (to.x - from.x) * p, top: from.y + (to.y - from.y) * p, opacity: interpolate(frame, [click + 10, click + 18], [1, 0], clamp)}}>
      {frame >= click && <span style={{position: 'absolute', left: -40, top: -40, width: 80, height: 80, borderRadius: 40, border: '4px solid white', transform: `scale(${0.3 + ring})`, opacity: 1 - ring}} />}
      <svg width={44} height={58} viewBox="0 0 22 29" style={{transform: `scale(${frame >= click && frame < click + 5 ? 0.85 : 1})`, filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.6))'}}>
        <path d="M1 1 L1 22 L6.5 17.5 L10 27 L14.5 25.2 L11 16 L19 16 Z" fill="white" stroke="#0b1020" strokeWidth="1.5" />
      </svg>
    </div>
  );
};
