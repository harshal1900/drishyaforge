// A character layer: resolves who it is, then draws their rig posed for this moment, or an example figure.
import {useVideoConfig} from 'remotion';
// @ts-ignore plain JavaScript module shared with Node
import {resolveActor} from '../../engine/rig.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {actorState, cameraTransform, carriedState, persistentState, propState, sceneActions, solvePose} from '../../engine/rig-pose.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {anchorShift, contactPoint, placement, setFor, toRigSpace} from '../../engine/rig-stage.mjs';
import {narrationTimes} from '../timeline/audio';
import {layerBox, toPixels} from '../timeline/layout';
import {fileSrc} from '../timeline/source';
import type {Box, Doc, Format, Layer, Scene} from '../timeline/types';
import {expressions, poses, type Character, type Expression, type Pose} from '../studio/dialogue';
import moss from '../../characters/moss.json';
import pip from '../../characters/pip.json';
import {Figure} from './Figure';
import {Rig, Shapes} from './Rig';
import type {SetItem} from './Scenery';

export {cameraTransform};
const EXAMPLES: Record<string, Character> = {pip: pip as Character, moss: moss as Character};

export const carryOf = (doc: Doc, scene: Scene) => scene.carry ?? carriedState(doc.timeline.scenes, scene.id);

/** A character's box on screen, moved by where they have walked to. */
export const actorBox = (layer: Layer, offset: {x: number; y: number}, format: Format, size: {width: number; height: number}, captions: boolean | number, doc: Doc): Box => {
  const r = toPixels(layerBox(layer, format, size, captions, doc.brief.captions?.position), size);
  return {x: r.x + offset.x * r.w, y: r.y + offset.y * r.h, w: r.w, h: r.h};
};

type Props = {layer: Layer; scene: Scene; doc: Doc; files: Record<string, string>; format: Format; captions: boolean | number; t: number; frame: number};

export const Actor = ({layer, scene, doc, files, format, captions, t, frame}: Props) => {
  const {width, height, fps} = useVideoConfig();
  const size = {width, height};
  const who = resolveActor(doc, layer.actorId ?? layer.character, scene);
  const id: string = layer.actorId ?? layer.character ?? who.id;
  const lines = narrationTimes({...doc, timeline: {fps, scenes: [scene]}}).map((n) => ({start: n.start, end: n.end, speakerId: n.line.speakerId}));
  const carry = carryOf(doc, scene);
  const others = (scene.layers ?? []).filter((l) => l.type === 'character');

  const propNamed = (name: string) => (setFor(doc, scene)?.props as SetItem[] | undefined)?.find((p) => p.id === name);
  const placed = propState(scene, t, carry.props);
  // Where a prop, another actor or a place in the frame is, in pixels.
  const where = (name: string | {x: number; y: number} | undefined) => {
    if (typeof name === 'object') return {x: name.x * width, y: name.y * height};
    const prop = name ? propNamed(name) : undefined;
    if (prop) { const p = contactPoint(prop, placed[name!]); return {x: p.x * width, y: p.y * height}; }
    const other = others.find((l) => (l.actorId ?? l.character) === name);
    if (!other) return undefined;
    const r = actorBox(other, persistentState(sceneActions(scene), name, t, carry.actors?.[name!]).offset, format, size, captions, doc);
    return {x: r.x + r.w / 2, y: r.y + r.h * 0.3};
  };

  const rest = actorState({scene, actorId: id, t, lines, carry, approximate: !!scene.approximateMouth});
  let rect = actorBox(layer, rest.offset, format, size, captions, doc);
  if (rest.away) return null;
  let shift = {x: 0, y: 0};
  if (rest.anchor) {
    // Resting on a prop: the rig's anchor is brought to the prop's named place.
    const prop = propNamed(rest.anchor.propId);
    if (who.kind !== 'rig' || !prop) throw new Error(`"${id}" cannot be anchored to "${rest.anchor.propId}": it needs a rig and a prop of the scene's set`);
    const point = contactPoint(prop, placed[rest.anchor.propId], rest.anchor.contact);
    shift = anchorShift({rig: who.rig, anchors: solvePose(who.rig, rest).anchors, rect, name: rest.anchor.name, point: {x: point.x * width, y: point.y * height}, weight: rest.anchor.weight});
    rect = {...rect, x: rect.x + shift.x, y: rect.y + shift.y};
  }
  const moved = {position: 'absolute' as const, left: `${rest.offset.x * 100}%`, top: `${rest.offset.y * 100}%`, width: '100%', height: '100%', transform: `translate(${shift.x}px, ${shift.y}px)`};

  if (who.kind === 'example') {
    const speakers = lines.filter((l) => t >= l.start && t < l.end);
    const talking = layer.speaks !== false && speakers.some((l) => !l.speakerId || l.speakerId === id);
    return (
      <div style={moved}>
        <Figure
          character={EXAMPLES[who.id]}
          expression={(expressions as readonly string[]).includes(layer.expression ?? '') ? (layer.expression as Expression) : 'neutral'}
          pose={(poses as readonly string[]).includes(layer.pose ?? '') ? (layer.pose as Pose) : 'rest'}
          // The example figures' mouths open and shut in a fixed pattern while a line is said. This is not lip-sync.
          mouth={talking ? [0.2, 0.8, 0.4, 0.1][Math.floor(frame / 3) % 4] : 0}
          frame={frame} seed={who.id === 'moss' ? 1 : 0}
        />
      </div>
    );
  }

  const {rig, palette} = who;
  const look = (name: string | {x: number; y: number}) => { const p = name === id ? {x: rect.x + rect.w / 2, y: rect.y} : where(name); return p && toRigSpace(p, rect, rig.size); };
  const state = actorState({scene, actorId: id, t, lines, carry, approximate: !!scene.approximateMouth, look});
  if (state.expression === 'neutral' && layer.expression) state.expression = layer.expression;
  const pose = solvePose(rig, state);
  const src = (assetId: string) => {
    if (!files[assetId]) throw new Error(`No staged file for asset "${assetId}"`);
    return fileSrc(files[assetId]);
  };
  const scale = placement(rect, rig.size).scale;
  return (
    <div style={moved}>
      <Rig rig={rig} pose={pose} palette={palette} atlasSrc={src}>
        {Object.entries(state.holding as Record<string, string>).map(([side, propId]) => {
          const prop = (setFor(doc, scene)?.props as SetItem[] | undefined)?.find((p) => p.id === propId);
          const hand = pose.anchors[`hand${side}`];
          if (!prop?.shapes || !hand) return null;
          const view = prop.view ?? {width: 100, height: 100};
          const w = ((prop.size?.w ?? 0.1) * width) / scale, h = ((prop.size?.h ?? 0.1) * height) / scale;
          return <svg key={side} x={hand.x - w / 2} y={hand.y - h / 2} width={w} height={h} viewBox={`0 0 ${view.width} ${view.height}`}><Shapes shapes={prop.shapes} /></svg>;
        })}
      </Rig>
    </div>
  );
};
