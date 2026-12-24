// Turns a picture into the three models' inputs and their outputs into boxes. Pure arithmetic on arrays.
// A picture is {width, height, data}: 8-bit RGB, row by row. Boxes come back as fractions of the picture.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The picture drawn at its own shape in the top left of a `size` square (bilinear), the rest filled with `fill`. */
export const toTensor = ({width, height, data}, size, {fill = 0, bgr = false, stretch = false, normalise} = {}) => {
  const sx = stretch ? size / width : Math.min(size / width, size / height);
  const sy = stretch ? size / height : sx;
  const w = Math.min(size, Math.round(width * sx)), h = Math.min(size, Math.round(height * sy));
  const out = new Float32Array(3 * size * size);
  for (let c = 0; c < 3; c++) out.fill(normalise ? normalise(fill, c) : fill, c * size * size, (c + 1) * size * size);
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / sy - 0.5, 0, height - 1), y0 = Math.floor(fy), y1 = Math.min(height - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = clamp((x + 0.5) / sx - 0.5, 0, width - 1), x0 = Math.floor(fx), x1 = Math.min(width - 1, x0 + 1), wx = fx - x0;
      for (let c = 0; c < 3; c++) {
        const at = (px, py) => data[(py * width + px) * 3 + c];
        const value = (at(x0, y0) * (1 - wx) + at(x1, y0) * wx) * (1 - wy) + (at(x0, y1) * (1 - wx) + at(x1, y1) * wx) * wy;
        out[(bgr ? 2 - c : c) * size * size + y * size + x] = normalise ? normalise(value, c) : value;
      }
    }
  }
  return {data: out, scale: {x: sx, y: sy}};
};

const overlap = (a, b) => {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h + b.w * b.h - w * h || 1);
};

/** Of boxes that mostly cover each other, the surest stays. */
export const suppress = (found, limit = 0.45) => [...found].sort((a, b) => b.score - a.score)
  .reduce((kept, one) => (kept.some((k) => k.label === one.label && overlap(k.box, one.box) > limit) ? kept : [...kept, one]), []);

const inPicture = ([x, y, w, h], {scale}, {width, height}) => {
  const left = clamp(x / scale.x / width, 0, 1), top = clamp(y / scale.y / height, 0, 1);
  return {x: left, y: top, w: clamp((x + w) / scale.x / width, 0, 1) - left, h: clamp((y + h) / scale.y / height, 0, 1) - top};
};

export const FACE_SIZE = 640;
/** YuNet: per stride 8, 16 and 32, a class score, an object score and a box per grid cell. */
export const decodeFaces = (outputs, fit, picture, {threshold = 0.7} = {}) => {
  const found = [];
  for (const stride of [8, 16, 32]) {
    const cls = outputs[`cls_${stride}`], obj = outputs[`obj_${stride}`], bbox = outputs[`bbox_${stride}`];
    const cols = FACE_SIZE / stride;
    for (let i = 0; i < cols * cols; i++) {
      const score = Math.sqrt(clamp(cls[i], 0, 1) * clamp(obj[i], 0, 1));
      if (!(score >= threshold)) continue;
      const cx = ((i % cols) + bbox[i * 4]) * stride, cy = (Math.floor(i / cols) + bbox[i * 4 + 1]) * stride;
      const w = Math.exp(bbox[i * 4 + 2]) * stride, h = Math.exp(bbox[i * 4 + 3]) * stride;
      found.push({kind: 'face', label: 'face', score, box: inPicture([cx - w / 2, cy - h / 2, w, h], fit, picture)});
    }
  }
  return suppress(found.filter((f) => f.box.w > 0 && f.box.h > 0), 0.3);
};

export const OBJECT_SIZE = 416;
// The classes the model was trained on (COCO), in its order.
export const CLASSES = ('person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,stop sign,parking meter,bench,bird,cat,dog,horse,sheep,cow,'
  + 'elephant,bear,zebra,giraffe,backpack,umbrella,handbag,tie,suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,tennis racket,bottle,'
  + 'wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,cake,chair,couch,potted plant,bed,'
  + 'dining table,toilet,tv,laptop,mouse,remote,keyboard,cell phone,microwave,oven,toaster,sink,refrigerator,book,clock,vase,scissors,teddy bear,hair drier,toothbrush').split(',');

/** YOLOX: one row per grid cell, {x, y, w, h, object, 80 classes}. */
export const decodeObjects = (rows, fit, picture, {threshold = 0.4} = {}) => {
  const found = [];
  const width = 5 + CLASSES.length;
  let row = 0;
  for (const stride of [8, 16, 32]) {
    const cols = OBJECT_SIZE / stride;
    for (let gy = 0; gy < cols; gy++) for (let gx = 0; gx < cols; gx++, row++) {
      const at = row * width;
      if (!(rows[at + 4] >= threshold)) continue;
      let best = 0;
      for (let c = 1; c < CLASSES.length; c++) if (rows[at + 5 + c] > rows[at + 5 + best]) best = c;
      const score = rows[at + 4] * rows[at + 5 + best];
      if (!(score >= threshold)) continue;
      const cx = (rows[at] + gx) * stride, cy = (rows[at + 1] + gy) * stride;
      const w = Math.exp(rows[at + 2]) * stride, h = Math.exp(rows[at + 3]) * stride;
      found.push({kind: 'object', label: CLASSES[best], score, box: inPicture([cx - w / 2, cy - h / 2, w, h], fit, picture)});
    }
  }
  return suppress(found.filter((f) => f.box.w > 0 && f.box.h > 0));
};

export const SALIENT_SIZE = 320;
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
export const salientInput = (picture) => {
  let max = 1;
  for (const v of picture.data) if (v > max) max = v;
  return toTensor(picture, SALIENT_SIZE, {stretch: true, normalise: (v, c) => (v / max - MEAN[c]) / STD[c]});
};

/**
 * U^2-Net-p gives a saliency per pixel, of no particular class. The largest connected salient region is the subject,
 * unless nothing is clearly salient, or the region is a speck or nearly everything: then there is none.
 */
export const decodeSalient = (map, {threshold = 0.5, peak = 0.8, least = 0.01, most = 0.9} = {}) => {
  const size = SALIENT_SIZE;
  const seen = new Uint8Array(size * size);
  let best = null;
  for (let start = 0; start < size * size; start++) {
    if (seen[start] || !(map[start] > threshold)) continue;
    const region = {count: 0, sum: 0, top: 0, x0: size, y0: size, x1: 0, y1: 0};
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % size, y = (i - x) / size;
      region.count++; region.sum += map[i]; region.top = Math.max(region.top, map[i]);
      region.x0 = Math.min(region.x0, x); region.x1 = Math.max(region.x1, x); region.y0 = Math.min(region.y0, y); region.y1 = Math.max(region.y1, y);
      for (const [j, ok] of [[i - 1, x > 0], [i + 1, x < size - 1], [i - size, y > 0], [i + size, y < size - 1]]) {
        if (ok && !seen[j] && map[j] > threshold) { seen[j] = 1; stack.push(j); }
      }
    }
    if (!best || region.count > best.count) best = region;
  }
  if (!best || best.top < peak || best.count < least * size * size || best.count > most * size * size) return [];
  const box = {x: best.x0 / size, y: best.y0 / size, w: (best.x1 - best.x0 + 1) / size, h: (best.y1 - best.y0 + 1) / size};
  return [{kind: 'salient', label: 'salient region', score: best.sum / best.count, box}];
};
