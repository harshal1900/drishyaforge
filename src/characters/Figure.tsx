// Original, simple 2D figures drawn in code. The same character file always draws the same figure.
import type {Character, Expression, Pose} from '../studio/dialogue';

type Props = {character: Character; expression: Expression; pose: Pose; mouth: number; frame: number; seed: number};
const INK = '#1c1a2b';

// Arm angles in degrees, [left, right]; 0 hangs straight down, positive lifts outwards.
const arms: Record<Pose, [number, number]> = {rest: [12, 12], wave: [12, 145], point: [12, 82], think: [12, -125], cheer: [150, 150]};

export const Figure = ({character, expression, pose, mouth, frame, seed}: Props) => {
  const {main, accent, skin, hair} = character.colors;
  const robot = character.body === 'robot';
  const blink = (frame + seed * 41) % 96 < 4;
  const [left, right] = arms[pose];
  const wave = pose === 'wave' ? Math.sin(frame / 4) * 16 : 0;
  const bob = Math.sin((frame + seed * 30) / 22) * 4;

  const arm = (x: number, angle: number, side: 1 | -1) => (
    <g transform={`translate(${x} 318) rotate(${side * angle})`}>
      <rect x={-21} y={-12} width={42} height={138} rx={21} fill={main} stroke={INK} strokeWidth={6} />
      <circle cx={0} cy={136} r={24} fill={skin} stroke={INK} strokeWidth={6} />
    </g>
  );
  const eyeY = expression === 'surprised' ? 16 : expression === 'happy' ? 11 : 13;
  const brow = {neutral: [0, 0], happy: [-6, 0], sad: [-4, 16], surprised: [-18, 0], worried: [-6, 20]}[expression];
  const open = Math.min(1, mouth);
  const smile = expression === 'happy' ? 16 : expression === 'sad' || expression === 'worried' ? -12 : 4;

  return (
    <svg viewBox="0 0 400 620" width="100%" height="100%" style={{overflow: 'visible'}}>
      <ellipse cx={200} cy={592} rx={130} ry={20} fill="rgba(0,0,0,0.3)" />
      {[150, 250].map((x) => <g key={x}><rect x={x - 24} y={430} width={48} height={140} rx={22} fill={robot ? accent : '#40507a'} stroke={INK} strokeWidth={6} /><ellipse cx={x} cy={574} rx={42} ry={22} fill={INK} /></g>)}
      <g transform={`translate(0 ${bob})`}>
        {arm(112, left + (pose === 'cheer' ? Math.sin(frame / 5) * 8 : 0), 1)}
        {robot
          ? <rect x={104} y={282} width={192} height={180} rx={46} fill={main} stroke={INK} strokeWidth={7} />
          : <path d="M140 286 Q200 262 260 286 L292 462 Q200 486 108 462 Z" fill={main} stroke={INK} strokeWidth={7} strokeLinejoin="round" />}
        {robot
          ? <circle cx={200} cy={372} r={30} fill={accent} stroke={INK} strokeWidth={6} opacity={0.65 + open * 0.35} />
          : <circle cx={200} cy={356} r={18} fill={accent} />}
        {pose !== 'think' && arm(288, right + wave, -1)}
        <g transform={`rotate(${pose === 'think' ? 6 : 0} 200 270)`}>
          {robot ? (
            <>
              <path d="M200 70 Q196 40 214 22" fill="none" stroke={INK} strokeWidth={8} />
              <path d="M214 22 Q258 -6 272 30 Q236 48 214 22 Z" fill={hair} stroke={INK} strokeWidth={6} />
              <rect x={84} y={70} width={232} height={208} rx={70} fill={skin} stroke={INK} strokeWidth={7} />
              <rect x={112} y={106} width={176} height={140} rx={46} fill="#14202b" />
            </>
          ) : (
            <>
              <circle cx={200} cy={172} r={124} fill={hair} stroke={INK} strokeWidth={7} />
              <circle cx={88} cy={116} r={40} fill={hair} stroke={INK} strokeWidth={7} />
              <circle cx={312} cy={116} r={40} fill={hair} stroke={INK} strokeWidth={7} />
              <ellipse cx={200} cy={190} rx={98} ry={94} fill={skin} />
              <path d="M102 168 Q130 92 214 98 Q282 104 298 168 Q240 128 196 132 Q146 136 102 168 Z" fill={hair} />
              <circle cx={136} cy={220} r={16} fill="#f07a7a" opacity={0.35} />
              <circle cx={264} cy={220} r={16} fill="#f07a7a" opacity={0.35} />
            </>
          )}
          {[-1, 1].map((s) => (
            <g key={s} transform={`translate(${200 + s * 42} 176)`}>
              {blink ? <path d="M-14 0 H14" stroke={robot ? accent : INK} strokeWidth={6} strokeLinecap="round" />
                : <ellipse rx={12} ry={eyeY} fill={robot ? accent : INK} />}
              <path d={`M-18 ${-30 + brow[0] - (s < 0 ? 0 : brow[1])} L18 ${-30 + brow[0] - (s < 0 ? brow[1] : 0)}`} stroke={robot ? accent : INK} strokeWidth={6} strokeLinecap="round" />
            </g>
          ))}
          {open > 0.06
            ? <ellipse cx={200} cy={226} rx={expression === 'surprised' ? 16 : 26} ry={5 + open * 17} fill={robot ? accent : '#5a1f2b'} />
            : <path d={`M172 ${224 - smile / 3} Q200 ${224 + smile} 228 ${224 - smile / 3}`} fill="none" stroke={robot ? accent : INK} strokeWidth={7} strokeLinecap="round" />}
        </g>
        {/* A hand raised to the chin goes in front of the head. */}
        {pose === 'think' && arm(288, right, -1)}
      </g>
    </svg>
  );
};
