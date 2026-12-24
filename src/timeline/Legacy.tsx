// Draws a `legacy` layer (engine/legacy-layer.mjs): one scene of a legacy episode with the legacy templates
// themselves, so its backgrounds, figures and settings look as they did. Captions and sound are the timeline's.
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
// @ts-ignore plain JavaScript module shared with Node
import {legacyScene, withLegacyFiles} from '../../engine/legacy-layer.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {withScripts} from '../../engine/style.mjs';
import {SceneBadge, sceneMotion, templates} from '../Episode';
import {Background} from '../studio/Background';
import {SceneContext} from '../studio/motion';
import {brand, colors, type, useLayout} from '../studio/theme';
import {VideoContext} from '../studio/video';
import {narrationTimes} from './audio';
import {fileSrc} from './source';
import type {Doc, Layer, Scene} from './types';

// The legacy look is set by changing these in place, so each scene starts again from the studio's own.
const studio = {colors: {...colors}, type: {...type}};

export const LegacyScene = ({layer, scene, doc, files, frames}: {layer: Layer; scene: Scene; doc: Doc; files: Record<string, string>; frames: number}) => {
  const spec = layer.legacy!;
  Object.assign(colors, studio.colors, spec.style?.colors);
  Object.assign(type, studio.type, spec.style?.typography);
  // The legacy templates name their own families, so the bundled script faces are added to each.
  for (const key of ['heading', 'body', 'code'] as const) type[key] = withScripts(type[key]);
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {margin, portrait} = useLayout();
  // Times within the scene, by the same rule as the captions.
  const spoken = narrationTimes({...doc, timeline: {fps, scenes: [scene]}});
  const urls = Object.fromEntries(Object.entries(files).map(([id, file]) => [id, fileSrc(file)]));
  const timed = legacyScene({...spec, props: withLegacyFiles(spec.template, spec.props, urls)}, spoken, fps, frames, scene.id);
  const Visual = templates[spec.template];
  return (
    <VideoContext.Provider value={{cast: spec.cast}}>
      <SceneContext.Provider value={timed}>
        <AbsoluteFill style={{color: colors.text, fontFamily: type.body, background: colors.background}}>
          <Background plain={spec.style?.background === 'plain'} />
          {!portrait && <div style={{position: 'absolute', left: margin, top: 42, fontSize: type.minSize, fontWeight: 600, color: colors.muted, letterSpacing: 1}}>{brand.series}</div>}
          <AbsoluteFill style={sceneMotion(frame, frames, spec.transition ?? 'zoom', !!spec.first, true)}>
            <Visual {...timed.props} />
          </AbsoluteFill>
          <SceneBadge scene={timed} />
        </AbsoluteFill>
      </SceneContext.Provider>
    </VideoContext.Provider>
  );
};
