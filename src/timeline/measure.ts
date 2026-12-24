// Text widths from the loaded fonts themselves, through the browser's canvas, for sizing and line breaking.
import {createContext, useContext, useMemo} from 'react';
import {family} from './brand.ts';
import type {Measure} from './layout.ts';

export type MeasureFor = (weight: number, familyId?: string) => Measure | undefined;
export const MeasureContext = createContext<MeasureFor>(() => undefined);
export const useMeasure = () => useContext(MeasureContext);

/** `root` is the font stack layers inherit. Nothing is measured before `ready`, or without a canvas. */
export const useCanvasMeasure = (ready: boolean, root: string): MeasureFor => useMemo(() => {
  const context = ready && typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  if (!context) return () => undefined;
  const seen = new Map<string, number>();
  return (weight, familyId) => {
    const font = `${weight} 100px ${family(familyId) ?? root}`;
    return (text) => {
      const key = `${font}|${text}`;
      let width = seen.get(key);
      if (width === undefined) {
        context.font = font;
        width = context.measureText(text).width / 100;
        seen.set(key, width);
      }
      return width;
    };
  };
}, [ready, root]);
