#!/usr/bin/env node
// Command line over the engine API. Output is JSON. Usage: npm run df -- <command> [args]
import {readFileSync, realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createEngine} from './index.mjs';
import {PROVIDER_HELP, providerCommands} from './providers/cli.mjs';

/** `[jobId] [--analyse --consent --max-usd <amount> --audio]` of a command that may look at samples. */
const outsideFlags = (args) => {
  const words = args.filter(Boolean);
  const at = words.indexOf('--max-usd');
  const maxUsd = at < 0 ? undefined : Number(words.splice(at, 2)[1]);
  const jobId = words.find((w) => !w.startsWith('--'));
  return {jobId, maxUsd, analyse: words.includes('--analyse'), consent: words.includes('--consent'), audio: words.includes('--audio')};
};

const HELP = `df capabilities
drishyaforge setup [--help] | doctor      (the drishyaforge command only)
df list | get <project> [revision] | revisions <project>
df create "<name>" [brief.json]
df rename <project> "<name>" | duplicate <project> [name] | archive <project>
df import <project> <file> [rights.json]
df propose <project> <ops.json>          show what would change
df apply <project> <ops.json> [baseRevision]
df restore <project> <revision>
df approve <project> <preview|final|publish> <your name>   (a person runs this)
df render <project> <preview|final> <format>...
df jobs <project> | job <project> <jobId> | cancel <project> <jobId>
df retry <project> <jobId>                queue a stopped or failed render again
df qa <project> <jobId>                   technical checks of a finished render, and whether they still hold
df transcript <project> <assetId> <file.srt|vtt|json>
df cuts <project> <assetId> [options.json]   propose jump cuts from the transcript
     options: minSilence, keepPause, sentencePause, silences, fillers, repeats, fillerWords
df template <project> <templateId> [script.txt] [assetId...]
df templates
df storyboard <project>                  storyboard, cue list and whether it is approved
df storyboardPlan <project> <script.txt|input.json>
df storyboardApprove <project> <hash> <your name>   (a person runs this)
df episode <episode folder> [name]       new project from a legacy episode; the episode is only read
     (scenes keep the legacy templates' look; --layers makes plain layers instead)
df continuity <project>                  continuity bible and character consistency problems
df voices <project>                      which voice reads each line, and what it would not perform
df research <project> [input.json]       check claims against supplied sources
     --fetch reads the sources that give a url and no text (needs DRISHYAFORGE_MEDIA_CONSENT)
df discover <project> <input.json>       search free sources for quotes to check claims with
     {consent: true, queries?, claims?, sources?: [wikipedia|wikidata|searxng]}
df broll <project>                       where held material fits, and what is missing
df revise <project> "<request>"          a follow-up as a proposal
df variant <project> <input.json>        {"variant": "music-led|voice-led|caption-led", ...}
df motion <project> <input.json>         {sceneId, layerId?, intent?, description?} to a video request; nothing is sent
df review <project> [jobId]              local checks of the current revision
df footage <project> <assetId>           what is recorded about a picture or clip
     review and footage take --analyse --consent --max-usd <amount> [--audio] to have the configured model look
df slides <project> <file.pptx|pdf|ppt|odp|key|txt|md> [assetId...]
df slidePages <project> <file.pdf|pptx|ppt|odp|key>   import a picture of each page (the pdf add-on or pdftoppm; other formats also LibreOffice)
df capture <input.json>                  plan a tutorial capture; nothing is run
df captureRun <project> <input.json> [--allow-remote]   capture {url, scenarios} and propose scenes (capture add-on)
df captureScenes <project> <input.json>  {"manifest": ..., "assets": ...}
df assets <project> <needs.json>         [{"id", "query", "kind"}] from held material
df sound <project> <music|ambience> "<mood>"
df catalog ["<words>"] | catalog --remove <key> | catalog --purge   (a person removes)
df catalogAdd <project> <key>            import a catalogued file with its recorded rights
df voiceConsent <project> [<declaration.json>]   (a person records: voice, speaker, by, note, uses; or revoke: true)
df quarantine <project> [--inspect <id>]  files refused at import: list them, or see one's record
df quarantine <project> --purge [<id>]   delete all, or one (a person runs this)
df quarantine <project> --release <id> <rights.json>   scan and import one again (a person runs this)
df recover [project] [--cache]           clear what killed renders and derivations left; --cache also drops what can be remade
df recover [project] --elsewhere         also what another machine or container left a day ago (a person runs this)
df deliverable <project> [noncommercial|commercial]
df clearedImport <project> <file> <declaration.json>    (a person runs this)
df confirmRights <project> <assetId> <input.json>       (a person runs this)
df rights <project> <assetId> <rights.json>             (a person declares an asset's rights)
df rightsCheck <project> <assetId> [noncommercial]
df assetSearch "<words>" [video|image|audio]   search the asset catalogue; nothing is downloaded
df derive <project> <assetId> <type> [options.json]   new working media with local tools; the original stays
     lut also takes <look.cube> [strength]; stabilize needs DRISHYAFORGE_FFMPEG with vidstab
df waveform <project> <assetId> [buckets]
df compose <project> [format...]         propose a separate arrangement for each shape
df layout <project> <format> [seconds]   where each layer sits, without rendering
df export <project> <captions.srt|captions.vtt|transcript.txt|credits.txt|manifest.json>
df rig <project> <rig.json> [replace]    propose adding a character rig
df mouth <project> <timings.json>        {"<lineId>": [{"text","start","end"}]} or {words,phones}, to mouth cues; "align" runs the local aligner
df align <project> <lineId> <timings.srt|vtt|json>
df transcribeLocal <project> <assetId> [language]   propose a transcript with your installed whisper.cpp
df whisperModel [name]                   list the small whisper.cpp models, or download one (a person runs this)
df alignLocal <project> <lineId>         propose word times of a recorded line with your installed aligner
df beats <project> <assetId>             propose beat markers for a sound file
df beatEdits <project> <trackId> [maxShift]   propose cuts on the marked beats
df cueMusic <project> <input.json>       {"trackId", "cueSeconds", "atSeconds" | "sceneId"}
df frame <project> <plan.json>           {sceneId, layerId, subjects|detect|motion|analyse} to reframing or stabilisation
df subjects <project> <assetId> [from] [to]   find faces, people and objects on this computer
df detector [install]                    state of the optional subject detector; install is typed by a person
df fonts [install]                       bundled fonts; install adds Chinese, Japanese and Korean (typed by a person)
df timemap <project> <assetId>           where source times land after the edit
df plan <project> "<request>" [--context file.json]
                                         propose a plan with the offline planner or a configured model
df route <project> "<request>" [--context file.json]
                                         which model plan would call and why; nothing is sent
df models [config.json]                  configured models, their record and whether they are paused
df models refresh [config.json] --consent [--write]
                                         update OpenRouter prices and limits from its public model list
${PROVIDER_HELP}`;

const json = (file) => (file ? JSON.parse(readFileSync(file, 'utf8')) : undefined);

// `df plan`, `template` and `cuts` print {ops, …}; that output can be given to propose and apply as it is.
const opsFrom = (file) => { const value = json(file); return value?.ops ?? value; };

// `<request words…> [--context file.json]`
const asked = (words) => {
  const flag = words.indexOf('--context');
  const context = flag < 0 ? undefined : json(words.splice(flag, 2)[1]);
  return {request: words.join(' '), context};
};

/** A decision only a person may take: an agent's piped, non-interactive shell is refused. */
const person = (what) => {
  if (!process.stdin.isTTY) throw Object.assign(new Error(`${what} must be typed by a person in a terminal`), {code: 'HUMAN_REQUIRED'});
};

const assetIn = (engine, project, assetId) => {
  const asset = engine.getProject(project).doc.assets.find((x) => x.id === assetId);
  if (!asset) throw Object.assign(new Error('no such asset'), {code: 'NOT_FOUND'});
  return asset;
};

const models = async (args) => {
  const brain = await import('./brain/index.mjs');
  const flags = args.filter((a) => a.startsWith('--'));
  const [first, ...others] = args.filter((a) => !a.startsWith('--'));
  const refresh = first === 'refresh';
  const file = (refresh ? others[0] : first) ?? process.env.DRISHYAFORGE_BRAIN_CONFIG;
  if (!file) throw Object.assign(new Error('name a model config file, or set DRISHYAFORGE_BRAIN_CONFIG'), {code: 'BRAIN_CONFIG'});
  const config = brain.loadRouterConfig(file);
  if (!refresh) return brain.createRouter(config, {state: brain.stateFromEnv()}).models();
  brain.createRouter(config, {env: {}}); // refuse a broken file before asking for anything
  const data = await brain.fetchOpenRouterModels({consent: flags.includes('--consent') ? brain.REFRESH_CONSENT : undefined});
  const {config: next, changes, warnings} = brain.refreshRegistry(config, data);
  const write = flags.includes('--write') && changes.length > 0;
  if (write) (await import('./store.mjs')).writeJson(file, next);
  return {changes, warnings, written: write};
};

// Where each command's required file or folder sits among its words.
const NEEDS_FILE = {import: 2, propose: 2, apply: 2, storyboardPlan: 2, episode: 1, variant: 2, motion: 2, discover: 2, slides: 2, slidePages: 2, capture: 1, captureRun: 2, captureScenes: 2, assets: 2,
  transcript: 3, rig: 2, mouth: 2, align: 3, cueMusic: 2, frame: 2, subjects: 2, rights: 3, confirmRights: 3, clearedImport: 3, estimate: 2, generate: 2};

const requireFileArgument = (argv) => {
  const words = argv.filter((w, i) => w !== '--consent' && w !== '--max-usd' && argv[i - 1] !== '--max-usd');
  const [command] = words;
  if (!Object.hasOwn(NEEDS_FILE, command) || words[NEEDS_FILE[command]]) return;
  const line = HELP.split('\n').find((l) => l.startsWith(`df ${command} `));
  throw Object.assign(new Error(`usage: ${line.replace(/\s{2,}.*$/, '')}`), {code: 'BAD_REQUEST'});
};

export const run = async (argv, engine = createEngine()) => {
  requireFileArgument(argv);
  const [command, a, b, ...rest] = argv;
  const author = process.stdin.isTTY ? 'human' : 'agent'; // a piped shell is most likely an agent
  const commands = {
    capabilities: () => engine.capabilities(),
    list: () => engine.listProjects(),
    get: () => engine.getProject(a, b ? Number(b) : undefined),
    revisions: () => engine.listRevisions(a),
    create: () => engine.createProject({name: a, brief: json(b)}),
    rename: () => engine.renameProject(a, b),
    duplicate: () => engine.duplicateProject(a, b),
    archive: () => engine.archiveProject(a),
    import: () => engine.importAsset(a, b, {rights: json(rest[0])}),
    propose: () => engine.proposeEdit(a, opsFrom(b)),
    apply: () => engine.applyEdit(a, opsFrom(b), {baseRevision: rest[0] ? Number(rest[0]) : undefined, author}),
    restore: () => engine.restoreRevision(a, Number(b), {author}),
    approve: () => {
      person('approval');
      const {revision, hash} = engine.getProject(a);
      if (!engine.listJobs(a).some((j) => j.state === 'done' && j.quality === (b === 'publish' ? 'final' : b) && j.hash === hash)) throw Object.assign(new Error(`render a ${b === 'publish' ? 'final' : b} of this revision and watch it first`), {code: 'NOTHING_TO_APPROVE'});
      return engine.approve(a, {revision, kind: b, by: rest.join(' ')});
    },
    render: () => engine.requestRender(a, {quality: b, formats: rest.length ? rest : undefined}),
    jobs: () => engine.listJobs(a),
    job: () => engine.getJob(a, b),
    cancel: () => engine.cancelJob(a, b),
    retry: () => engine.requestRender(a, {resume: b}),
    qa: () => engine.getJobQa(a, b),
    transcript: async () => {
      const {transcriptOps} = await import('./media/transcript.mjs');
      return engine.applyEdit(a, transcriptOps(b, readFileSync(rest[0], 'utf8'), rest[0].split('.').pop().toLowerCase()), {author});
    },
    cuts: async () => (await import('./audio/index.mjs')).proposeCutOps(engine.getProject(a).doc, b, json(rest[0])),
    templates: async () => (await import('./templates/index.mjs')).listTemplates(),
    template: async () => {
      const {buildFromTemplate} = await import('./templates/index.mjs');
      return buildFromTemplate(b, {doc: engine.getProject(a).doc, script: rest[0] ? readFileSync(rest[0], 'utf8') : undefined, assetIds: rest.slice(1)});
    },
    storyboard: () => engine.getStoryboard(a),
    storyboardPlan: () => engine.planStoryboard(a, b.endsWith('.json') ? json(b) : {script: readFileSync(b, 'utf8')}),
    storyboardApprove: () => {
      person('approval');
      return engine.approveStoryboard(a, {hash: b, by: rest.join(' '), confirm: true});
    },
    continuity: () => engine.continuityCheck(a),
    episode: () => engine.importEpisode(a, {name: [b, ...rest].find((w) => w && w !== '--layers'), look: [b, ...rest].includes('--layers') ? 'layers' : 'legacy'}),
    research: () => {
      const fetch = [b, ...rest].includes('--fetch');
      const file = [b, ...rest].find((w) => w && w !== '--fetch');
      // Typing --fetch is the person's consent for the addresses in their own file.
      return engine.checkResearch(a, {...(file ? json(file) : {}), ...(fetch ? {fetch, consent: true} : {})});
    },
    broll: () => engine.planBroll(a),
    discover: () => engine.discoverResearch(a, json(b)),
    revise: () => engine.proposeRevision(a, {request: [b, ...rest].join(' ')}),
    variant: () => engine.planVariant(a, json(b)),
    motion: () => engine.planMotion(a, json(b)),
    review: () => engine.reviewRender(a, outsideFlags([b, ...rest])),
    footage: () => engine.analyseFootage(a, b, outsideFlags(rest)),
    slides: () => engine.planSlides(a, {file: b, images: rest.length ? rest : undefined}),
    slidePages: () => engine.importSlidePages(a, b),
    capture: () => engine.planCapture(json(a)),
    captureRun: () => {
      const allowRemote = rest.includes('--allow-remote');
      if (allowRemote) person('capturing a page on another machine');
      return engine.runCapture(a, json(b), {allowRemote});
    },
    captureScenes: () => engine.planFromCapture(a, json(b)),
    assets: () => engine.planAssets(a, json(b)),
    sound: () => engine.findSound(a, {type: b, mood: rest.join(' ')}),
    catalog: () => {
      if (a !== '--remove' && a !== '--purge') return engine.searchCatalog([a, b, ...rest].filter(Boolean).join(' '));
      person('removing from the catalogue');
      return a === '--purge' ? engine.purgeCatalog() : engine.removeCatalogItem(b);
    },
    deliverable: () => engine.deliverableReport(a, {use: b}),
    catalogAdd: () => engine.addFromCatalog(a, b),
    quarantine: () => {
      if (!b) return engine.listQuarantine(a);
      if (b === '--inspect') return engine.inspectQuarantine(a, rest[0]);
      if (b === '--purge') {
        person('emptying the quarantine');
        return engine.purgeQuarantine(a, {entry: rest[0]});
      }
      if (b !== '--release') throw Object.assign(new Error('use --inspect, --purge or --release'), {code: 'BAD_REQUEST'});
      person('releasing a quarantined file');
      return engine.releaseQuarantine(a, rest[0], {rights: rest[1] ? json(rest[1]) : undefined, confirm: true});
    },
    recover: () => {
      const words = [a, b, ...rest].filter(Boolean);
      const [project] = words.filter((w) => !w.startsWith('--'));
      const elsewhere = words.includes('--elsewhere');
      if (elsewhere) person('removing what another machine or container left');
      return engine.recover(project, {cache: words.includes('--cache'), elsewhere});
    },
    voiceConsent: () => {
      if (!b) return engine.listVoiceConsents(a);
      person('a voice consent');
      return engine.recordVoiceConsent(a, {...json(b), confirm: true});
    },
    clearedImport: () => {
      person('a rights declaration');
      return engine.importCleared(a, b, json(rest[0]));
    },
    confirmRights: () => {
      person('a rights confirmation');
      return engine.confirmAssetRights(a, b, {...json(rest[0]), confirm: true});
    },
    rights: () => {
      person('a rights declaration');
      return engine.setAssetRights(a, b, json(rest[0]));
    },
    rightsCheck: async () => {
      const {rights} = assetIn(engine, a, b);
      const {checkRights} = await import('./assets/rights.mjs');
      return {assetId: b, rights, result: checkRights(rights, {commercial: rest[0] !== 'noncommercial', modify: true})};
    },
    assetSearch: async () => {
      const {openCatalog, searchAssets} = await import('./assets/index.mjs');
      const {ws} = await import('../scripts/lib/workspace.mjs');
      return searchAssets(a ?? '', {kind: b, catalog: openCatalog(ws('assets'))});
    },
    // A .cube file may be given as it is, with a strength after it.
    derive: () => engine.deriveAsset(a, b, {type: rest[0], options: /\.cube$/i.test(rest[1] ?? '') ? {cube: readFileSync(rest[1], 'utf8'), ...(rest[2] ? {strength: Number(rest[2])} : {})} : json(rest[1])}),
    waveform: async () => {
      const asset = assetIn(engine, a, b);
      const {waveform} = await import('./media/waveform.mjs');
      return waveform({projectDir: engine.projectDir(a), asset, buckets: rest[0] ? Number(rest[0]) : undefined});
    },
    compose: () => engine.proposeComposition(a, {formats: b ? [b, ...rest] : undefined}),
    layout: () => engine.getLayout(a, {format: b, time: Number(rest[0] ?? 0)}),
    export: async () => (await import('./text-export.mjs')).textExport(engine.getProject(a), b),
    voices: () => engine.voicePlan(a),
    rig: () => engine.importRig(a, readFileSync(b, 'utf8'), {replace: rest[0] === 'replace'}),
    mouth: () => engine.proposeMouthCues(a, b === 'align' ? {} : json(b), {align: b === 'align' || rest[0] === 'align'}),
    align: () => engine.alignLine(a, b, readFileSync(rest[0], 'utf8')),
    transcribeLocal: () => engine.transcribeLocal(a, b, {language: rest[0]}),
    alignLocal: () => engine.alignLocal(a, b),
    whisperModel: async () => {
      const models = await import('./audio/whisper-models.mjs');
      if (!a) return models.listWhisperModels();
      // A download of many megabytes is the person's decision.
      person('downloading a model');
      return models.downloadWhisperModel(a);
    },
    beats: () => engine.detectBeats(a, b),
    beatEdits: () => engine.proposeBeatEdits(a, {trackId: b, maxShift: rest[0] ? Number(rest[0]) : undefined}),
    cueMusic: () => engine.cueMusic(a, json(b)),
    timemap: () => engine.getSourceTimeMap(a, b),
    frame: () => engine.proposeFraming(a, json(b)),
    subjects: () => engine.detectSubjects(a, {assetId: b, from: rest[0] === undefined ? undefined : Number(rest[0]), to: rest[1] === undefined ? undefined : Number(rest[1])}),
    fonts: async () => {
      const {fontStatus, installCjkFonts} = await import('./fonts/index.mjs');
      if (a !== 'install') return fontStatus();
      person('installing the Chinese, Japanese and Korean fonts');
      return installCjkFonts();
    },
    detector: async () => {
      const {detectorStatus, installDetector} = await import('./subjects/models.mjs');
      if (a !== 'install') return detectorStatus();
      person('installing the subject detector');
      return installDetector();
    },
    plan: async () => (await import('./brain/index.mjs')).planRequest({project: engine.getProject(a), ...asked([b, ...rest]), onUsage: (await import('./usage.mjs')).planningUsage(engine.projectDir(a))}),
    route: async () => (await import('./brain/index.mjs')).explainRoute({project: engine.getProject(a), ...asked([b, ...rest])}),
    models: () => models(argv.slice(1)),
  };
  if (!Object.hasOwn(commands, command)) return (await providerCommands(engine, argv)?.()) ?? HELP;
  return commands[command]();
};

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const result = await run(process.argv.slice(2));
    console.log(typeof result === 'string' ? result : JSON.stringify(result ?? {ok: true}, null, 2));
  } catch (error) {
    console.error(JSON.stringify({error: {code: error.code ?? 'FAILED', message: error.message, details: error.details}}));
    process.exitCode = 1;
  }
}
