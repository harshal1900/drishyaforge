import config from '../../config/studio.json';
import {useVideoConfig} from 'remotion';

export const {colors, typography: type, animation, audio, output, brand} = config;
export type ColorName = keyof typeof colors;
export const color = (name?: string) => colors[(name ?? 'blue') as ColorName] ?? colors.blue;

export const useLayout = () => {
  const {width, height} = useVideoConfig();
  const portrait = height > width;
  const margin = portrait ? 56 : 90;
  const top = portrait ? 130 : 120;
  // The bottom band is reserved for subtitles.
  const bottom = portrait ? height - 200 : height - 150;
  return {width, height, portrait, margin, top, bottom, inner: width - margin * 2};
};
