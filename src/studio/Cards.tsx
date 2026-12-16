import {useCurrentFrame} from 'remotion';
import {Cursor} from './Cursor';
import {useFitGuard} from './guard';
import {color, colors, type} from './theme';

export type Item = {title: string; subtitle: string; value: string; action?: string};

// A result card as it would appear in an application. `status` is a line that can change in place.
export const ResultCard = ({item, status, statusColor = 'green', flash = 0, busy = false, click}: {click?: number; item: Item; status?: string; statusColor?: string; flash?: number; busy?: boolean}) => {
  const frame = useCurrentFrame();
  const ref = useFitGuard<HTMLDivElement>(`card "${item.title}"`);
  const pressed = click !== undefined && frame >= click;
  return (
    <div style={{position: 'relative', padding: '20px 26px', borderRadius: 20, background: '#ffffff0d', border: `1.5px solid ${pressed ? colors.cyan : colors.line}`}}>
    <div ref={ref} style={{overflow: 'hidden'}}>
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, whiteSpace: 'nowrap'}}>
        <div>
          <div style={{fontSize: type.bodySize, fontWeight: 700}}>{item.title}</div>
          <div style={{fontSize: type.minSize, color: colors.muted}}>{item.subtitle}</div>
        </div>
        <div style={{display: 'flex', alignItems: 'center', gap: 18}}>
          <span style={{fontSize: 42, fontWeight: 700}}>{item.value}</span>
          {item.action && <span style={{fontSize: type.minSize, fontWeight: 700, padding: '10px 22px', borderRadius: 12, background: pressed ? colors.cyan : colors.blue, color: pressed ? colors.background : undefined}}>{pressed ? '✓' : item.action}</span>}
        </div>
      </div>
      {status && (
        <div style={{marginTop: 14, display: 'flex', alignItems: 'center', gap: 14, padding: '8px 16px', borderRadius: 12, background: `${color(statusColor)}${flash > 0.5 ? '4d' : '1c'}`, color: color(statusColor), fontSize: type.minSize + 2, fontWeight: 700}}>
          <span style={{width: 18, height: 18, borderRadius: 9, border: `3px solid currentColor`, borderTopColor: busy ? 'transparent' : 'currentColor', transform: `rotate(${frame * 14}deg)`}} />
          {status}
        </div>
      )}
    </div>
      {click !== undefined && (
        <div style={{position: 'absolute', right: 74, top: 58, zIndex: 1}}>
          <Cursor from={{x: -260, y: 190}} to={{x: 0, y: 0}} start={click - 30} click={click} />
        </div>
      )}
    </div>
  );
};
