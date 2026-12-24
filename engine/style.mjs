// The choices an editor offers for type and export. No Node or browser APIs, so the composition shares it.

// Latin choices are mostly system fonts: a machine without a family uses the next one in its stack. Noto Sans and the
// faces for other scripts come with the engine (engine/fonts), so those are the same on every machine.
export const FONTS = [
  {id: 'sans', label: 'Avenir Next / Helvetica', stack: "'Avenir Next', 'Helvetica Neue', Arial, sans-serif"},
  {id: 'arial', label: 'Arial', stack: "Arial, 'Liberation Sans', Helvetica, sans-serif"},
  {id: 'verdana', label: 'Verdana', stack: "Verdana, 'DejaVu Sans', Geneva, sans-serif"},
  {id: 'trebuchet', label: 'Trebuchet', stack: "'Trebuchet MS', 'Lucida Grande', Tahoma, sans-serif"},
  {id: 'serif', label: 'Georgia', stack: "Georgia, 'Times New Roman', 'DejaVu Serif', serif"},
  {id: 'times', label: 'Times', stack: "'Times New Roman', Times, 'Liberation Serif', serif"},
  {id: 'mono', label: 'Menlo / monospace', stack: "Menlo, 'SF Mono', Consolas, 'DejaVu Sans Mono', monospace"},
  {id: 'condensed', label: 'Impact / condensed', stack: "Impact, 'Arial Narrow', 'Helvetica Neue', sans-serif"},
  {id: 'system', label: 'System interface font', stack: 'system-ui, -apple-system, sans-serif'},
  {id: 'noto', label: 'Noto Sans (bundled)', stack: "'DF Noto Sans', sans-serif"},
];
export const FONT_IDS = FONTS.map((f) => f.id);
export const fontStack = (id) => FONTS.find((f) => f.id === id)?.stack;

// Families the composition loads for one script each (their faces cover no basic Latin), so naming them first takes
// nothing away from the chosen font. 'DF Han' is the Chinese or Japanese face picked for the video's language.
const SCRIPT_FAMILIES = ['DF Noto Sans Devanagari', 'DF Noto Sans Gujarati', 'DF Noto Sans Arabic', 'DF Noto Sans Hebrew', 'DF Han', 'DF Noto Sans JP', 'DF Noto Sans KR', 'DF Noto Sans SC', 'DF Noto Sans TC'];
/** A CSS font stack with the bundled script faces first and bundled Noto Sans as the last named fallback. */
export const withScripts = (stack) => {
  const named = String(stack).split(',').map((s) => s.trim()).filter(Boolean);
  const generic = /^(sans-serif|serif|monospace|system-ui)$/.test(named.at(-1) ?? '') ? named.splice(-1) : [];
  return [...SCRIPT_FAMILIES.map((f) => `'${f}'`), ...named.filter((n) => n !== "'DF Noto Sans'"), "'DF Noto Sans'", ...generic].join(', ');
};

export const FONT_WEIGHTS = [300, 400, 500, 600, 700, 800, 900];
export const TEXT_ALIGNS = ['left', 'center', 'right'];
export const CAPTION_POSITIONS = ['bottom', 'middle', 'top'];
/** Text sizes are pixels on the drawing canvas, whose short side is always 1080. */
export const TEXT_SIZE = {min: 12, max: 300};
export const STYLED_LAYER_TYPES = ['text', 'title', 'kinetic', 'callout', 'lowerThird', 'cta', 'endCard', 'diagram'];
export const PALETTE_NAMES = ['primary', 'secondary', 'background', 'text'];
export const COLOR = /^(#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl)a?\([\d\s.,%]+\))$/i;
export const isColor = (v) => typeof v === 'string' && v.length <= 60 && (PALETTE_NAMES.includes(v) || COLOR.test(v));

/** `scale` multiplies the 1080 drawing canvas at final quality. Preview quality ignores it. */
export const RESOLUTIONS = [
  {id: '720p', label: '720p', scale: 2 / 3},
  {id: '1080p', label: '1080p (default)', scale: 1},
  {id: '1440p', label: '1440p', scale: 4 / 3},
  {id: '2160p', label: '4K (2160p)', scale: 2},
];
export const RESOLUTION_IDS = RESOLUTIONS.map((r) => r.id);
export const FRAME_RATES = [24, 25, 30, 60];
export const resolutionScale = (id) => RESOLUTIONS.find((r) => r.id === id)?.scale ?? 1;

export const EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'spring'];
