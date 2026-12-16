import {useLayoutEffect, useRef} from 'react';
import {cancelRender, useVideoConfig} from 'remotion';

// Automated layout check: rendering stops if the content of a box does not fit in it.
export const useFitGuard = <T extends HTMLElement>(name: string) => {
  const ref = useRef<T>(null);
  const {width} = useVideoConfig();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) {
      cancelRender(new Error(`Layout check: "${name}" overflows at width ${width} (${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight})`));
    }
  });
  return ref;
};
