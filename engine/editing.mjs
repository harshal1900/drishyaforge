// What an editor interface may offer. Listed in capabilities so no interface keeps its own copy.
import {resolutionPresets} from './output.mjs';
import {EASINGS} from './schema.mjs';
import {CAPTION_POSITIONS, FONT_WEIGHTS, FONTS, FRAME_RATES, PALETTE_NAMES, STYLED_LAYER_TYPES, TEXT_ALIGNS, TEXT_SIZE} from './style.mjs';

export const editingCapabilities = () => ({
  easings: EASINGS,
  fonts: FONTS.map((f) => ({...f, source: 'system'})),
  textStyle: {layerTypes: STYLED_LAYER_TYPES, weights: FONT_WEIGHTS, aligns: TEXT_ALIGNS, size: TEXT_SIZE, paletteColours: PALETTE_NAMES},
  captionStyle: {positions: CAPTION_POSITIONS, scale: {min: 0.5, max: 2}},
  export: {resolutions: resolutionPresets(), frameRates: FRAME_RATES},
  crossfade: {movesTimeline: false, maxSeconds: 3},
});
