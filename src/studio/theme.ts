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
  // Full-screen phone video (9:16): apps put their own text and buttons over the bottom fifth and the right edge.
  const tall = height / width > 1.6;
  const captionBottom = tall ? Math.round(height * 0.2) : 0;
  const captionSide = tall ? 140 : margin;
  const bottom = tall ? height - captionBottom - 140 : portrait ? height - 200 : height - 150;
  return {width, height, portrait, margin, top, bottom, inner: width - margin * 2, tall, captionBottom, captionSide};
};
