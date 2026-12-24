// Renders a project document into the chosen formats. Each scene is rendered on its own and kept, the sound is
// mixed once over the whole timeline, and the two are joined without re-encoding the picture.
import {randomBytes} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {assertDeliverable, deliverableReport, obligationsText} from '../assets/gate.mjs';
import {creditsText} from '../assets/rights.mjs';
import {consentFor} from '../assets/voice.mjs';
import {detectFilters} from '../audio/ffmpeg-mix.mjs';
import {mixTool} from '../audio/mix-tool.mjs';
import {BUNDLED_FILTERS, processingChain} from '../audio/filters.mjs';
import {runMix} from '../audio/ffmpeg-command.mjs';
import {planRenderAudio} from '../audio/render-plan.mjs';
import {chapterManifest} from '../chapters.mjs';
import {brandCoverage, planFonts, stageFonts, textsOf} from '../fonts/index.mjs';
import {layoutWarnings} from '../layout-report.mjs';
import {assertContinuity} from '../continuity.mjs';
import {layoutNarration} from '../narration-layout.mjs';
import {checkDisk, MIN_FREE_BYTES} from '../limits.mjs';
import {canvasSize, outputSettings, PREVIEW_SCALE, renderScale} from '../output.mjs';
import {cinematicProblems} from '../rig-stage.mjs';
import {EngineError} from '../schema.mjs';
import {contentHash, hashFile} from '../store.mjs';
import {sceneTimes, toSrt, toTranscriptText, toVtt, totalSeconds} from '../timing.mjs';
import {normalize} from './audio.mjs';
import {cacheKey, clearWorkDirs, engineHash, pin, pinned, prune, pruneCache, segmentKey} from './cache.mjs';
import {chapterMarks, ffmetadata} from './chapter-marks.mjs';
import {recordUsage, usageSummary} from '../usage.mjs';
import * as heavy from './heavy.mjs';
import {acquire} from './lock.mjs';
import {inspectRender} from './qa.mjs';
import {lipSync} from './lip-sync.mjs';
import {addNarration} from './narration.mjs';
import {checkRequest, stageAssets, usedAssets} from './preflight.mjs';
import {defaultConcurrency, stopwatch, treeMeter, usageMeter, withTree} from './resources.mjs';
import {COPY_VIDEO, copyProblem, reencodeVideo} from './streams.mjs';
import {source} from '../ts.mjs';
import {TAG} from '../owner.mjs';

const {cuesFor, sceneFrames, sliceScene, totalFrames} = await source('timeline/plan.ts');

// Preview draws at 0.6 of full size: every shape still has even sides, which H.264 needs.
export const QUALITY = {preview: {scale: PREVIEW_SCALE, crf: 30, audioBitrate: '128k'}, final: {scale: 1, crf: 18, audioBitrate: '320k'}};
const DEFAULT_TIMEOUT_MS = 6 * 3600 * 1000;

const credits = async (doc, creditsFor, voices) => {
  let make = creditsFor;
  if (!make) {
    try { make = (await import('../assets/index.mjs')).creditsFor; } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  }
  if (make) {
    const made = await make(doc, voices);
    return typeof made === 'string' ? made : creditsText(made);
  }
  // Without the asset library, list exactly what the import recorded and nothing more.
  return ['Sources used (rights as recorded at import):', ...usedAssets(doc).map((a) =>
    `- ${a.name ?? a.id}: ${[a.rights?.creator, a.rights?.license, a.rights?.sourceUrl, a.rights?.attribution].filter(Boolean).join(', ') || a.rights?.status || 'unverified'}`)].join('\n') + '\n';
};

/** A copy of `doc` in which a video clip found to have no sound stream says so, as the composition ignored it. */
const withSoundFacts = async (doc, files, stageDir, probe, signal) => {
  const played = new Set(doc.timeline.scenes.flatMap((s) => (s.layers ?? []).filter((l) => l.type === 'video' && !l.muted).map((l) => l.assetId)));
  const assets = await Promise.all(doc.assets.map(async (asset) => {
    if (asset.hasAudio !== undefined || !played.has(asset.id)) return asset;
    let streams;
    // A file that cannot be probed is assumed to have sound, so that nothing is dropped silently.
    try { ({streams} = await probe(path.join(stageDir, files[asset.id]), {signal})); } catch (error) { if (signal.aborted) throw error; }
    return streams && !streams.some((x) => x.codec_type === 'audio') ? {...asset, hasAudio: false} : asset;
  }));
  return {...doc, assets};
};

export const posterFrame = (doc) => {
  const scenes = sceneFrames(doc);
  const chosen = ['hero', 'hook', 'payoff', 'reveal'].map((role) => scenes.find((s) => s.scene.role === role)).find(Boolean) ?? scenes[0];
  // Late enough that entrances have finished.
  return chosen.from + Math.min(chosen.frames - 1, Math.round(chosen.frames * 0.7));
};

/**
 * `{projectDir, doc, formats, quality, outDir, signal, onProgress, concurrency, timeoutMs}` to
 * `[{name, kind, format?, bytes, sha256}]`, every file written in `outDir`. `deps` replaces heavy steps in tests.
 */
export const render = async (options, deps = {}) => {
  const {projectDir, doc, quality = 'preview', outDir, signal} = options;
  let reached = 0;
  const onProgress = (progress) => { watch.lap(progress.step); reached = Math.max(reached, progress.fraction); options.onProgress?.({...progress, fraction: reached}); };
  const d = {createRenderer: heavy.createRenderer, ffmpeg: heavy.ffmpeg, synthesize: heavy.synthesize, engineHash,
    // A replaced FFmpeg makes no real media, so the real probe is not pointed at it.
    ffprobe: deps.ffmpeg ? undefined : heavy.ffprobe, ...deps};
  const formats = checkRequest({doc, formats: options.formats, quality});
  // A final render is drawn at the document's chosen resolution; a preview is always small.
  const settings = {...QUALITY[quality], scale: renderScale(doc, quality)};
  const concurrency = options.concurrency ?? (Number(process.env.DRISHYAFORGE_CONCURRENCY) || defaultConcurrency());
  const watch = stopwatch(), used = usageMeter();
  // Outside calls made by this render are tagged, so its own total can be told from the project's.
  const renderId = options.jobId ?? `render-${randomBytes(6).toString('hex')}`;
  let tree;
  const timeoutMs = options.timeoutMs ?? (Number(process.env.DRISHYAFORGE_RENDER_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS);

  const control = new AbortController();
  const cancel = () => control.abort(new EngineError('CANCELLED', 'the render was cancelled'));
  if (signal?.aborted) cancel(); else signal?.addEventListener('abort', cancel, {once: true});
  const timer = setTimeout(() => control.abort(new EngineError('RENDER_TIMEOUT', `the render took longer than ${timeoutMs} ms`)), timeoutMs);
  const check = () => { if (control.signal.aborted) throw control.signal.reason; };
  /** Returns as soon as the job is stopped, even if a step such as bundling cannot be interrupted. */
  const step = (work) => new Promise((resolve, reject) => {
    if (control.signal.aborted) return reject(control.signal.reason);
    const stop = () => reject(control.signal.reason);
    control.signal.addEventListener('abort', stop, {once: true});
    Promise.resolve().then(work).then(resolve, reject).finally(() => control.signal.removeEventListener('abort', stop));
  });

  const cacheDir = path.join(projectDir, 'cache');
  let workDir, renderer;
  try {
    check();
    tree = (d.treeMeter ?? treeMeter)();
    mkdirSync(cacheDir, {recursive: true});
    mkdirSync(outDir, {recursive: true});
    checkDisk(cacheDir, {need: Number(process.env.DRISHYAFORGE_MIN_FREE_BYTES ?? MIN_FREE_BYTES), free: d.freeBytes});
    clearWorkDirs(cacheDir);
    workDir = mkdtempSync(path.join(cacheDir, `render-${TAG}-`));
    const stageDir = path.join(workDir, 'public');
    onProgress({step: 'preflight', fraction: 0});
    // A final export is refused while any used asset is not cleared for the intended use. Previews are free.
    // Confirmations are written by a person, through the CLI or the authenticated API, next to the project.
    const recorded = (name) => { const file = path.join(projectDir, name); return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []; };
    const gate = (takes = []) => assertDeliverable(doc, {
      use: doc.brief.intendedUse ?? 'commercial', confirmations: recorded('rights-confirmations.json'), consents: recorded('voice-consents.json'), takes,
    });
    let rights = quality === 'final' ? gate() : undefined;
    // The composition refuses this too, but only once every line has been recorded, perhaps by a paid voice.
    const unready = quality === 'final' ? cinematicProblems(doc) : [];
    if (unready.length) throw new EngineError('NOT_READY', `not ready for a final render: ${unready.map((p) => p.message).join('; ')}`, unready);
    if (quality === 'final') assertContinuity(doc);
    const {files, hashes} = await step(() => stageAssets(projectDir, usedAssets(doc), stageDir));

    // Before anything is recorded or drawn: text that no font can draw would come out as boxes or a stand-in.
    const brandFont = doc.brief.brand?.font;
    const lettering = planFonts(textsOf(doc, cuesFor(doc)), {language: doc.brief.language, env: d.env, extra: await brandCoverage(files[brandFont] && path.join(stageDir, files[brandFont]))});
    const unlettered = lettering.missing.map((m) => `no installed font draws the ${m.script} text (${m.sample}): ${m.remedy}`);
    if (quality === 'final' && unlettered.length && (d.env ?? process.env).DRISHYAFORGE_ALLOW_SYSTEM_FONTS !== '1') {
      throw new EngineError('FONT_MISSING', `${unlettered.join('; ')}. To use this computer's own fonts anyway, set DRISHYAFORGE_ALLOW_SYSTEM_FONTS=1`, lettering.missing);
    }
    const fonts = stageFonts(lettering.faces, stageDir);

    let timed = doc, warnings = [], voices = [], timings, voiceUse = {providers: {}, localLines: 0, localReused: 0};
    if (doc.brief.narration?.mode === 'tts') {
      onProgress({step: 'narration', fraction: 0.02});
      // The recorder reads and writes fixed names in cache/tts, so one render of a project records at a time.
      const release = await acquire(cacheDir, 'tts', {signal: control.signal});
      const recording = addNarration({doc, workDir: path.join(cacheDir, 'tts'), stageDir, files, synthesize: d.synthesize, signal: control.signal, localOnly: options.localVoiceOnly, scope: options.spendScope,
        onTake: ({provider, estimatedUsd}) => recordUsage(projectDir, {kind: 'narration', provider, estimatedUsd, renderId}),
        permit: quality === 'final' ? (voice) => Boolean(consentFor(recorded('voice-consents.json'), voice, doc.brief.intendedUse ?? 'commercial')) : undefined});
      // Let go when the recorder has stopped, which after a cancellation can be later than this render gives up.
      recording.then(release, release);
      let usage;
      ({doc: timed, warnings, usage, voices = [], timings} = await step(() => recording));
      voiceUse = usage ?? voiceUse;
      // The voices are known only now; one that is not cleared stops the export before anything is drawn.
      if (quality === 'final' && voices.length) rights = gate(voices);
    }
    const laid = layoutNarration(timed);
    timed = laid.doc;
    warnings = [...warnings, ...laid.warnings, ...unlettered.map((message) => ({code: 'FONT_MISSING', message}))];
    // Characters' mouths follow the takes that will be heard, where no cues were written for them.
    const mouths = await step(() => lipSync({doc: timed, files, stageDir, timings, cacheDir: path.join(cacheDir, 'align'), speech: deps.speech, signal: control.signal}));
    timed = mouths.doc;
    warnings = [...warnings, ...mouths.warnings];
    // Collisions and overflow are reported with the render, so they are not found only by watching.
    warnings = [...warnings, ...await layoutWarnings(timed, {formats, projectDir, env: d.env})];

    // Started only for something that is not kept from an earlier render.
    const draw = async () => {
      if (renderer) return renderer;
      onProgress({step: 'bundle', fraction: 0.05}); // never steps progress back
      renderer = await step(() => d.createRenderer({publicDir: stageDir, bundleDir: path.join(workDir, 'bundle'), signal: control.signal, concurrency, timeoutInMilliseconds: 120_000}));
      return renderer;
    };
    const engine = d.engineHash();
    const pins = new Set();
    const hold = (...list) => { for (const f of list) pins.add(f); pin(cacheDir, workDir, pins); };
    const tidy = (dir, keep) => prune(dir, new Set([...keep, ...pinned(cacheDir)]));

    const artifacts = [];
    const add = async (name, kind, format) => artifacts.push({name, kind, ...(format ? {format} : {}), bytes: statSync(path.join(outDir, name)).size, sha256: await hashFile(path.join(outDir, name))});
    const text = async (name, kind, content) => { writeFileSync(path.join(outDir, name), content); await add(name, kind); };

    // Sound first: it is the same for every shape.
    onProgress({step: 'sound', fraction: 0.08});
    // Recorded lines keep their names between takes, so the bytes of every staged file are part of the sound.
    const staged = await step(async () => Object.fromEntries(await Promise.all(Object.entries(files).map(async ([id, file]) => [id, await hashFile(path.join(stageDir, file))]))));
    const soundDir = path.join(cacheDir, 'sound');
    mkdirSync(soundDir, {recursive: true});
    const soundKeys = new Set();
    /** `extension` files of one key, made in the work folder and moved in complete; the last one marks them whole. */
    const kept = async (dir, key, extensions, make) => {
      const found = extensions.map((e) => path.join(dir, `${key}.${e}`));
      hold(...found);
      if (found.every((f) => existsSync(f) && statSync(f).size > 0)) {
        for (const f of found) utimesSync(f, new Date(), new Date());
      } else {
        const made = await make();
        found.forEach((f, i) => {
          // Ends in the extension, so pruning also finds one left by a killed process.
          const partial = f.replace(/\.(\w+)$/, `.${TAG}-${randomBytes(3).toString('hex')}.partial.$1`);
          copyFileSync(made[i], partial);
          renameSync(partial, f);
        });
      }
      return found;
    };
    // Every project's sound is mixed by FFmpeg. A clip that was never probed may have no sound, which would fail it.
    const heard = d.ffprobe ? await step(() => withSoundFacts(timed, files, stageDir, d.ffprobe, control.signal)) : timed;
    // What this FFmpeg can do is asked before a filter is used. A replaced FFmpeg is not asked unless told how.
    const listFilters = deps.listFilters ?? (deps.ffmpeg ? null : d.ffmpeg);
    const detected = !deps.filters && listFilters ? await step(() => detectFilters((args) => listFilters(args, {signal: control.signal}))) : undefined;
    if (detected?.warning) warnings = [...warnings, {code: 'AUDIO_MIX', message: detected.warning}];
    // Clean-up the bundled FFmpeg cannot do is done by the person's own when it can; otherwise the mix says what it left out.
    const sounding = await step(() => mixTool(heard.audio.mix?.processing, deps.filters ?? detected?.filters, {given: deps.fullFfmpeg, env: deps.env}));
    const mixRun = sounding.run ?? d.ffmpeg;
    const planned = planRenderAudio(heard, {
      files: Object.fromEntries(Object.entries(files).map(([id, file]) => [id, path.join(stageDir, file)])),
      hashes: staged, outputDir: workDir, filters: sounding.filters,
    });
    // A preview says what was left out; a finished video is not made without clean-up that was asked for.
    if (quality === 'final') {
      const asked = planned.plan.processing ?? {};
      const left = [...new Set(planned.plan.tracks.flatMap((t) => processingChain(asked[t.id] ?? asked[t.kind], {filters: sounding.filters ?? BUNDLED_FILTERS}).skipped))];
      if (left.length) throw new EngineError('UNSUPPORTED', `the sound processing needs the ffmpeg filter "${left.join(', ')}", which the bundled build lacks; point DRISHYAFORGE_FFMPEG at a full ffmpeg you installed, or remove that processing`);
    }
    // The mix key covers the whole filter graph, so a change to the mixing rules is not answered with an old mix.
    const audioKey = cacheKey({doc: timed, files, staged, engine, mix: planned.mix.key});
    warnings = [...warnings, ...planned.warnings.map((w) => (typeof w === 'string' ? {code: 'AUDIO_MIX', message: w} : w))];
    const [soundFile, soundInfo] = await kept(soundDir, audioKey, ['wav', 'json'], async () => {
      await step(() => runMix(planned.mix, mixRun, {signal: control.signal}));
      const {file, loudness} = await step(() => normalize(planned.mix.output, timed.audio.mix, d.ffmpeg, control.signal));
      const info = path.join(workDir, 'sound.json');
      writeFileSync(info, JSON.stringify({loudness}));
      return [file, info];
    });
    soundKeys.add(soundFile).add(soundInfo);
    const sound = {file: soundFile, loudness: JSON.parse(readFileSync(soundInfo, 'utf8')).loudness};

    // Each as it sits in the mix, before loudness correction, so together they are the uncorrected mix.
    if (doc.brief.export?.stems) {
      for (const made of planned.stems) {
        const name = `stem-${made.name}.wav`;
        await step(() => runMix(made, mixRun, {signal: control.signal}));
        copyFileSync(made.output, path.join(outDir, name));
        await add(name, 'stem');
      }
    }

    tidy(soundDir, soundKeys);
    const scenes = sceneFrames(timed);
    const total = scenes.length * formats.length;
    const record = [], stills = new Set(), joins = {};
    let marks = chapterMarks(chapterManifest(timed));
    let done = 0;
    for (const format of formats) {
      const segmentDir = path.join(cacheDir, 'segments', format);
      mkdirSync(segmentDir, {recursive: true});
      const segments = [];
      for (const {scene} of scenes) {
        check();
        const slice = sliceScene(timed, scene.id);
        const staged = Object.fromEntries(slice.doc.assets.map((a) => [a.id, files[a.id]]));
        // Asset paths in the slice are replaced by the staged names, which carry the content hash.
        slice.doc.assets = slice.doc.assets.map((a) => ({...a, file: staged[a.id], sha256: hashes[a.id]}));
        // Another shape's size is not this segment's business, so changing it keeps these segments.
        const sizes = slice.doc.brief.export?.sizes;
        if (sizes) slice.doc.brief.export = {sizes: sizes[format] ? {[format]: sizes[format]} : {}};
        const props = {...slice, format, files: staged, fonts, mode: 'picture', ...(quality === 'final' ? {final: true} : {})};
        const canvas = {...canvasSize(format, timed), fps: timed.timeline.fps};
        const key = segmentKey({props, canvas, scale: settings.scale, crf: settings.crf, engine});
        const file = path.join(segmentDir, `${key}.mp4`);
        hold(file);
        // An empty file is what a full disk or a power cut leaves; it is drawn again.
        const reused = existsSync(file) && statSync(file).size > 0;
        // The renderer reports every frame; a job record only needs each tenth of a scene.
        let told = -1;
        const report = (part) => {
          if (Math.floor(part * 10) === told) return;
          told = Math.floor(part * 10);
          onProgress({step: 'render', format, sceneId: scene.id, done, total, fraction: 0.1 + (0.8 * (done + part)) / total, reused});
        };
        report(0);
        if (reused) utimesSync(file, new Date(), new Date());
        else {
          // Written under another name first, so a stopped run never leaves a half file that looks finished.
          const partial = path.join(segmentDir, `${key}.${TAG}-${randomBytes(3).toString('hex')}.partial.mp4`);
          try {
            const drawing = await draw();
            await step(() => drawing.picture({props, output: partial, scale: settings.scale, crf: settings.crf, onProgress: report}));
            renameSync(partial, file);
          } finally {
            rmSync(partial, {force: true});
          }
        }
        done++;
        segments.push(file);
        record.push({sceneId: scene.id, format, key, reused});
        options.onCheckpoint?.({sceneId: scene.id, format, key, done, total});
      }

      onProgress({step: 'join', format, fraction: 0.1 + (0.8 * done) / total});
      const list = path.join(workDir, `${format}.txt`);
      writeFileSync(list, segments.map((s) => `file '${s.replaceAll('\\', '/').replaceAll("'", "'\\''")}'\n`).join(''));
      const name = `video-${format}.mp4`;
      const partial = path.join(outDir, `partial-${name}`);
      const join = (meta, video) => step(() => d.ffmpeg(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', sound.file,
        ...(meta ? ['-i', meta] : []), '-map', '0:v', '-map', '1:a', ...(meta ? ['-map_metadata', '2', '-map_chapters', '2'] : []),
        ...video, '-c:a', 'aac', '-b:a', settings.audioBitrate, '-movflags', '+faststart', partial], {signal: control.signal}));
      try {
        let meta = null;
        if (marks.length) writeFileSync(meta = path.join(workDir, 'chapters.ffmeta'), ffmetadata(marks));
        // Stream copy only between segments that agree; otherwise, or when it fails, the picture is encoded again.
        const problem = d.ffprobe ? await step(() => copyProblem(segments, d.ffprobe, {signal: control.signal})) : null;
        const {width, height} = outputSettings(timed, format, quality);
        const encode = reencodeVideo({width, height, fps: timed.timeline.fps, crf: settings.crf});
        const attempts = (problem ? [encode] : [COPY_VIDEO, encode]).flatMap((video) => (meta ? [[meta, video], [null, video]] : [[null, video]]));
        for (let i = 0; ; i++) {
          const [chapters, video] = attempts[i];
          try { await join(chapters, video); } catch (error) {
            if (control.signal.aborted || i === attempts.length - 1) throw error;
            continue;
          }
          joins[format] = video === COPY_VIDEO ? 'copy' : 're-encode';
          if (video !== COPY_VIDEO) warnings = [...warnings, `${name} was re-encoded: ${problem ?? 'joining without re-encoding failed'}`];
          if (meta && !chapters) {
            // The video matters more than its chapter marks; chapters.json still lists them.
            warnings = [...warnings, `chapter marks could not be written into ${name}`];
            marks = [];
          }
          break;
        }
      } catch (error) {
        rmSync(partial, {force: true});
        throw error;
      }
      renameSync(partial, path.join(outDir, name));
      await add(name, 'video', format);

      const poster = `poster-${format}.png`;
      // The poster is one frame of one scene, so it is kept under that scene's key.
      const frame = posterFrame(timed);
      const at = scenes.findLastIndex((s) => s.from <= frame);
      const stillDir = path.join(cacheDir, 'stills');
      mkdirSync(stillDir, {recursive: true});
      const [still] = await kept(stillDir, `${record[record.length - scenes.length + at].key}-${frame - scenes[at].from}`, ['png'], async () => {
        const made = path.join(workDir, poster);
        const drawing = await draw();
        await step(() => drawing.still({props: {doc: timed, format, files, fonts, mode: 'picture'}, frame, output: made, scale: settings.scale}));
        return [made];
      });
      copyFileSync(still, path.join(outDir, poster));
      stills.add(still);
      await add(poster, 'poster', format);
      tidy(segmentDir, new Set(segments));
    }

    if (existsSync(path.join(cacheDir, 'stills'))) tidy(path.join(cacheDir, 'stills'), stills);

    onProgress({step: 'package', fraction: 0.95});
    // Closed before the figures are read, so the browser's processor time is among the finished children's.
    const rendererStarted = !!renderer;
    // The browser is still running here, so its memory and time are seen once more.
    await tree.sample();
    await renderer?.close().catch(() => {});
    renderer = undefined;
    const cues = cuesFor(timed);
    // Sidecar files are written even when captions are not drawn on the picture.
    const spoken = cues.length ? cues : cuesFor({...timed, brief: {...timed.brief, captions: {enabled: true}}});
    if (spoken.length) {
      await text('captions.srt', 'captions', toSrt(spoken));
      await text('captions.vtt', 'captions', toVtt(spoken));
      await text('transcript.txt', 'transcript', toTranscriptText(spoken));
    }
    await text('chapters.json', 'chapters', JSON.stringify(chapterManifest(timed), null, 2) + '\n');
    await text('credits.txt', 'credits', await step(() => credits(doc, d.creditsFor, voices)));
    if (rights) {
      await text('obligations.txt', 'credits', obligationsText(rights));
      await text('rights-report.json', 'credits', JSON.stringify(rights, null, 2) + '\n');
    }
    const providerUsage = usageSummary(projectDir), jobUsage = usageSummary(projectDir, {renderId});
    const manifest = {
      schemaVersion: 1, documentHash: contentHash(doc), engine, quality, formats,
      output: Object.fromEntries(formats.map((f) => [f, outputSettings(timed, f, quality)])), encoding: settings,
      sceneTimes: sceneTimes(timed).map(({scene, start}) => ({sceneId: scene.id, start, duration: scene.duration})),
      ...(providerUsage ? {providerUsage} : {}),
      ...(jobUsage ? {jobUsage} : {}),
      fps: timed.timeline.fps, frames: totalFrames(timed), seconds: totalSeconds(timed), loudness: sound.loudness, chapterMarks: marks.length, scenes: record, joins, warnings,
      assets: usedAssets(doc).map((a) => ({id: a.id, sha256: hashes[a.id], rights: a.rights ?? {status: 'unverified'}})),
      ...(voices.length ? {voices: voices.map(({lineId, provider, model, voice}) => ({lineId, provider, model, voice, aiGenerated: true}))} : {}),
      files: artifacts,
      metrics: {...watch.read(), ...withTree(used(), tree.stop()), voice: voiceUse, concurrency, rendererStarted, segments: record.length, segmentsReused: record.filter((r) => r.reused).length},
    };
    await text('manifest.json', 'manifest', JSON.stringify(manifest, null, 2) + '\n');
    onProgress({step: 'qa', fraction: 0.97});
    const report = await step(() => inspectRender({outDir, doc: timed, manifest, artifacts, revision: options.revision, probe: d.ffprobe, ffmpeg: d.ffprobe ? d.ffmpeg : undefined, signal: control.signal,
      deliverable: rights ?? deliverableReport(doc, {
        use: doc.brief.intendedUse ?? 'commercial', confirmations: recorded('rights-confirmations.json'), consents: recorded('voice-consents.json'), takes: voices,
      })}));
    await text('qa.json', 'qa', JSON.stringify(report, null, 2) + '\n');
    pruneCache(cacheDir, {maxBytes: options.cacheMaxBytes ?? (Number(process.env.DRISHYAFORGE_CACHE_MAX_BYTES) || undefined)});
    onProgress({step: 'done', fraction: 1});
    return artifacts;
  } catch (error) {
    // A step interrupted by the abort reports its own error; the reason for stopping is the useful one.
    throw control.signal.aborted ? control.signal.reason : error;
  } finally {
    clearTimeout(timer);
    tree?.stop();
    signal?.removeEventListener('abort', cancel);
    await renderer?.close().catch(() => {});
    if (workDir) rmSync(workDir, {recursive: true, force: true});
  }
};
