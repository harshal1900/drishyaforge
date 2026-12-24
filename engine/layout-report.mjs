// The layout of a project document measured from font metrics, for the layout inspection of every surface and for
// the warnings of a render. Nothing is drawn.
import {usedAssets, sourcePath} from './render/preflight.mjs';
import {brandCoverage, planFonts, textsOf} from './fonts/index.mjs';
import {fontMeasure} from './fonts/measure.mjs';
import {canvasSize} from './output.mjs';
import {source} from './ts.mjs';

const brandFile = (doc, projectDir) => {
  const font = doc.brief.brand?.font;
  const asset = font && usedAssets(doc).find((a) => a.id === font && a.kind === 'font');
  try { return asset ? sourcePath(projectDir, asset) : undefined; } catch { return undefined; }
};

export const inspectLayout = async (doc, {format, time, projectDir, env}) => {
  const [{layerFrames, layoutProblems}, {cuesFor}] = await Promise.all([source('timeline/boxes.ts'), source('timeline/plan.ts')]);
  const size = canvasSize(format, doc);
  const file = brandFile(doc, projectDir);
  const measure = fontMeasure({env, brandFile: file});
  const {missing} = planFonts(textsOf(doc, cuesFor(doc)), {language: doc.brief.language, env, extra: await brandCoverage(file)});
  return {...layerFrames(doc, {format, time, size, measure}), everywhere: layoutProblems(doc, {format, size, measure}), missingFonts: missing};
};

const SAID = {
  LAYERS_OVERLAP: 'two layers cover each other', SUBJECT_COVERED: 'a layer covers the subject of the picture', OUTSIDE_SAFE_AREA: 'a layer leaves the safe area',
  COVERS_CAPTION: 'a layer covers the caption', TEXT_OVERFLOWS: 'text does not fit its box', CAPTION_TOO_LONG: 'a caption runs past two lines', CAPTION_COVERS_SUBJECT: 'the caption covers the subject of the picture',
};

/** `[{code, message, format, sceneId, …}]` for the chosen shapes, at most 100. */
export const layoutWarnings = async (doc, {formats, projectDir, env}) => {
  const {layoutProblems} = await source('timeline/boxes.ts');
  const measure = fontMeasure({env, brandFile: brandFile(doc, projectDir)});
  return formats.flatMap((format) => layoutProblems(doc, {format, size: canvasSize(format, doc), measure})
    .map((p) => ({...p, format, message: `${format}, scene ${p.sceneId} at ${p.time}s: ${SAID[p.code]}${p.layerId ? ` (${p.layerId})` : ''}`}))).slice(0, 100);
};
