// What is in a picture and where: faces, then objects, and for anything those do not name (a product, a dish) a
// class-free salient region. Nothing found is an answer, not an error here; callers must not invent a subject.
import {EngineError} from '../schema.mjs';
import {sourcePath} from '../render/preflight.mjs';
import {decodeFaces, decodeObjects, decodeSalient, FACE_SIZE, OBJECT_SIZE, SALIENT_SIZE, salientInput, toTensor} from './decode.mjs';
import {samplePictures} from './frames.mjs';
import {loadRuntime, MODELS, readModel} from './models.mjs';

/** A detector over the installed runtime and models: `detect(picture)` to [{kind, label, score, box}]. */
export const localDetector = async (env = process.env, {runtime, read = readModel} = {}) => {
  const ort = runtime ?? await loadRuntime(env);
  const sessions = {};
  const infer = async (name, size, input) => {
    sessions[name] ??= await ort.InferenceSession.create(new Uint8Array(read(name, env)));
    const session = sessions[name];
    const out = await session.run({[session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, size, size])});
    return {names: session.outputNames, out};
  };
  return async (picture) => {
    const face = toTensor(picture, FACE_SIZE, {bgr: true});
    const faces = await infer('faces', FACE_SIZE, face.data);
    const found = decodeFaces(Object.fromEntries(faces.names.map((n) => [n, faces.out[n].data])), face, picture);
    const thing = toTensor(picture, OBJECT_SIZE, {bgr: true, fill: 114});
    const objects = await infer('objects', OBJECT_SIZE, thing.data);
    found.push(...decodeObjects(objects.out[objects.names[0]].data, thing, picture));
    if (found.length) return found;
    const salient = await infer('salient', SALIENT_SIZE, salientInput(picture).data);
    return decodeSalient(salient.out[salient.names[0]].data);
  };
};

const weight = (s) => s.score * Math.sqrt(s.box.w * s.box.h) * (s.kind === 'face' || s.label === 'person' ? 1.6 : 1);
const centre = (box) => ({x: box.x + box.w / 2, y: box.y + box.h / 2});
const apart = (a, b) => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y);
const union = (a, b) => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return {x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y};
};

/**
 * The one box framing should keep. The subject that carries on from `previous` is preferred over a slightly stronger
 * one elsewhere, so the frame does not jump between two people. Others join it while together they stay narrower
 * than `keep` (the fraction of the width the narrowest output shape shows), so a pair is framed as a pair.
 */
export const primarySubject = (found, {previous, keep = 0.45} = {}) => {
  if (!found.length) return null;
  const ranked = [...found].sort((a, b) => weight(b) - weight(a));
  let lead = ranked[0];
  if (previous) {
    const same = ranked.filter((s) => apart(s.box, previous) < 0.2).sort((a, b) => apart(a.box, previous) - apart(b.box, previous))[0];
    if (same && weight(same) > 0.5 * weight(lead)) lead = same;
  }
  let box = lead.box;
  // A face inside a person says where the eyes are: it is not a second subject.
  for (const other of ranked) {
    if (other === lead || weight(other) < 0.5 * weight(lead)) continue;
    const joined = union(box, other.box);
    if (joined.w <= keep) box = joined;
  }
  const head = found.filter((s) => s.kind === 'face' && s.box.x + s.box.w / 2 >= box.x && s.box.x + s.box.w / 2 <= box.x + box.w && s.box.y + s.box.h / 2 >= box.y && s.box.y + s.box.h / 2 <= box.y + box.h)
    .sort((a, b) => weight(b) - weight(a))[0];
  return {box, kind: lead.kind, label: lead.label, score: Math.round(lead.score * 1000) / 1000, ...(head ? {face: head.box} : {})};
};

/**
 * The subjects of an image or a video asset, per sampled moment. `samples` holds only moments where something was
 * found; `empty` counts the others, and `subjects` of a sample are every candidate.
 */
export const detectSubjects = async ({projectDir, asset, from = 0, to, rate = 2, keep, signal, run, detector, env}) => {
  if (!['image', 'video'].includes(asset.kind)) throw new EngineError('UNSUPPORTED', 'subjects are found in images and video');
  if (/\.svg$/i.test(asset.file)) throw new EngineError('UNSUPPORTED', 'subjects are not detected in vector drawings; supply the boxes');
  if (asset.kind === 'video') {
    to ??= asset.duration;
    if (!(Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to > from)) throw new EngineError('BAD_REQUEST', 'give the range to look at in source seconds');
    if (!(rate > 0 && rate <= 10)) throw new EngineError('BAD_REQUEST', 'rate is 0 to 10 samples per second');
  }
  // The detector is checked before any picture is taken, so a missing model says so at once.
  const detect = detector ?? await localDetector(env);
  const file = sourcePath(projectDir, asset);
  const pictures = await samplePictures({file, kind: asset.kind, from, to, rate, signal, run: run ?? (await import('../render/heavy.mjs')).ffmpeg});
  const samples = [];
  let previous;
  for (const {t, picture} of pictures) {
    if (signal?.aborted) throw new EngineError('CANCELLED', 'cancelled');
    const found = await detect(picture);
    const primary = primarySubject(found, {previous, keep});
    if (!primary) continue;
    previous = primary.box;
    samples.push({t, ...primary, subjects: found.map((s) => ({kind: s.kind, label: s.label, score: Math.round(s.score * 1000) / 1000, box: s.box}))});
  }
  return {
    assetId: asset.id, kind: asset.kind, looked: pictures.length, empty: pictures.length - samples.length, samples,
    models: Object.fromEntries(Object.entries(MODELS).map(([name, m]) => [name, m.sha256])),
  };
};
