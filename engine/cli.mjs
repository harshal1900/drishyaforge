#!/usr/bin/env node
// Command line over the engine API. Output is JSON. Usage: npm run df -- <command> [args]
import {readFileSync} from 'node:fs';
import {createEngine} from './index.mjs';
import {PROVIDER_HELP, providerCommands} from './providers/cli.mjs';

const HELP = `df capabilities
df list | get <project> [revision] | revisions <project>
df create "<name>" [brief.json]
df rename <project> "<name>" | duplicate <project> | archive <project>
df import <project> <file> [rights.json]
df propose <project> <ops.json>          show what would change
df apply <project> <ops.json> [baseRevision]
df restore <project> <revision>
df approve <project> <preview|final|publish> <your name>   (a person runs this)
df render <project> <preview|final> <format>...
df jobs <project> | job <project> <jobId> | cancel <project> <jobId>
df transcript <project> <assetId> <file.srt|vtt|json>
df cuts <project> <assetId>              propose jump cuts from the transcript
df template <project> <templateId> [script.txt] [assetId...]
df templates
df plan <project> "<request>" [--context file.json]
                                         propose a plan with the offline planner or a configured model
${PROVIDER_HELP}`;

const json = (file) => (file ? JSON.parse(readFileSync(file, 'utf8')) : undefined);

// `df plan`, `template` and `cuts` print {ops, …}; that output can be given to propose and apply as it is.
const opsFrom = (file) => { const value = json(file); return value?.ops ?? value; };

export const run = async (argv, engine = createEngine()) => {
  const [command, a, b, ...rest] = argv;
  const author = process.stdin.isTTY ? 'human' : 'agent'; // a piped shell is most likely an agent
  const commands = {
    capabilities: () => engine.capabilities(),
    list: () => engine.listProjects(),
    get: () => engine.getProject(a, b ? Number(b) : undefined),
    revisions: () => engine.listRevisions(a),
    create: () => engine.createProject({name: a, brief: json(b)}),
    rename: () => engine.renameProject(a, b),
    duplicate: () => engine.duplicateProject(a),
    archive: () => engine.archiveProject(a),
    import: () => engine.importAsset(a, b, {rights: json(rest[0])}),
    propose: () => engine.proposeEdit(a, opsFrom(b)),
    apply: () => engine.applyEdit(a, opsFrom(b), {baseRevision: rest[0] ? Number(rest[0]) : undefined, author}),
    restore: () => engine.restoreRevision(a, Number(b), {author}),
    approve: () => {
      // Approval is a human act: an agent's piped, non-interactive shell is refused.
      if (!process.stdin.isTTY) throw Object.assign(new Error('approval must be typed by a person in a terminal'), {code: 'HUMAN_REQUIRED'});
      const {revision, hash} = engine.getProject(a);
      if (!engine.listJobs(a).some((j) => j.state === 'done' && j.quality === b && j.hash === hash)) throw Object.assign(new Error(`render a ${b} of this revision and watch it first`), {code: 'NOTHING_TO_APPROVE'});
      return engine.approve(a, {revision, kind: b, by: rest.join(' ')});
    },
    render: () => engine.requestRender(a, {quality: b, formats: rest.length ? rest : undefined}),
    jobs: () => engine.listJobs(a),
    job: () => engine.getJob(a, b),
    cancel: () => engine.cancelJob(a, b),
    transcript: async () => {
      const {transcriptOps} = await import('./media/transcript.mjs');
      return engine.applyEdit(a, transcriptOps(b, readFileSync(rest[0], 'utf8'), rest[0].split('.').pop().toLowerCase()), {author});
    },
    cuts: async () => (await import('./audio/index.mjs')).proposeCutOps(engine.getProject(a).doc, b),
    templates: async () => (await import('./templates/index.mjs')).listTemplates(),
    template: async () => {
      const {buildFromTemplate} = await import('./templates/index.mjs');
      return buildFromTemplate(b, {doc: engine.getProject(a).doc, script: rest[0] ? readFileSync(rest[0], 'utf8') : undefined, assetIds: rest.slice(1)});
    },
    plan: async () => {
      const {planRequest} = await import('./brain/index.mjs');
      const words = [b, ...rest];
      const flag = words.indexOf('--context');
      const context = flag < 0 ? undefined : json(words.splice(flag, 2)[1]);
      return planRequest({project: engine.getProject(a), request: words.join(' '), context});
    },
  };
  if (!Object.hasOwn(commands, command)) return (await providerCommands(engine, argv)?.()) ?? HELP;
  return commands[command]();
};

if (process.argv[1]?.endsWith('cli.mjs')) {
  try {
    const result = await run(process.argv.slice(2));
    console.log(typeof result === 'string' ? result : JSON.stringify(result ?? {ok: true}, null, 2));
  } catch (error) {
    console.error(JSON.stringify({error: {code: error.code ?? 'FAILED', message: error.message, details: error.details}}));
    process.exitCode = 1;
  }
}
