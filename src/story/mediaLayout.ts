// The geometry of a media view, kept free of React so it can be tested directly.
import type {Box, MediaLayer, MediaView} from './types';

export const WHOLE: Box = {x: 0, y: 0, w: 1, h: 1};
type Stage = {w: number; h: number};

/** A layer's placement for the shape being rendered: portrait may replace `box` and `crop`. */
export const forShape = (layer: MediaLayer, portrait: boolean) => ({
  box: (portrait && layer.portrait?.box) || layer.box || WHOLE,
  crop: (portrait && layer.portrait?.crop) || layer.crop || WHOLE,
});

/** Camera moves for the shape being rendered: `portraitCamera` replaces `camera` in portrait. */
export const cameraFor = (view: Pick<MediaView, 'camera' | 'portraitCamera'>, portrait: boolean) => (portrait && view.portraitCamera) || view.camera;

/** Where a layer sits on the stage and how its source is cut and scaled, all in pixels. */
export const layerGeometry = (layer: MediaLayer, stage: Stage, portrait = false) => {
  const {box, crop} = forShape(layer, portrait);
  const rect = {x: box.x * stage.w, y: box.y * stage.h, w: box.w * stage.w, h: box.h * stage.h};
  const aspect = (layer.width * crop.w) / (layer.height * crop.h);
  const dw = layer.fit === 'cover' ? Math.max(rect.w, rect.h * aspect) : Math.min(rect.w, rect.h * aspect);
  const dh = dw / aspect;
  // `media` is the whole source, offset so only the crop shows inside the `shown` frame.
  return {rect, shown: {x: (rect.w - dw) / 2, y: (rect.h - dh) / 2, w: dw, h: dh}, media: {x: (-crop.x * dw) / crop.w, y: (-crop.y * dh) / crop.h, w: dw / crop.w, h: dh / crop.h}};
};

/** Zoom (never below 1) and translation that centre a box on the stage without showing past its edges. */
export const look = (stage: Stage, box: Box = WHOLE) => {
  const s = Math.max(1, Math.min(1 / box.w, 1 / box.h));
  const place = (size: number, centre: number) => Math.min(0, Math.max(size - size * s, size / 2 - centre * size * s));
  return {s, x: place(stage.w, box.x + box.w / 2), y: place(stage.h, box.y + box.h / 2)};
};
