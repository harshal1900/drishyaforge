// `df` commands for outside media. A model, price, key and consent come only from the person's environment.
import {readFileSync} from 'node:fs';
import {createMediaService, projectMedia} from './index.mjs';

export const PROVIDER_HELP = `df providers                             what is configured (no keys are shown)
df search <provider> <image|video|audio> "<words>" --consent
df add <project> <ref> --consent         import a search result with its licence
df estimate <project> <request.json>     {"kind": "...", "prompt": "..."} or {"kind": "narration"}
df generate <project> <request.json> [--consent] [--max-usd <amount>]
df generation <project> <jobId> --consent
df generations <project>                 pending and finished video jobs
df generationCancel <project> <jobId> [--consent]
df transcribe <project> <assetId> [--consent] [--max-usd <amount>]`;

/** The command for these arguments, or undefined when they are not one of ours. */
export const providerCommands = (engine, args, {create = createMediaService} = {}) => {
  const words = [...args];
  const flag = words.indexOf('--max-usd');
  const maxUsd = flag < 0 ? undefined : Number(words.splice(flag, 2)[1]);
  const consent = words.includes('--consent');
  const [command, a, b, ...rest] = words.filter((w) => w !== '--consent');
  const json = () => JSON.parse(readFileSync(b, 'utf8'));
  const on = () => projectMedia(create(), engine, a);
  const commands = {
    providers: () => create().status(),
    search: () => create().search(rest.join(' '), {provider: a, kind: b, consent}),
    add: () => on().add(b, {consent}),
    estimate: () => on().estimate(json()),
    generate: () => on().generate(json(), {consent, maxUsd}),
    generation: () => on().job(b, {consent}),
    generations: () => on().jobs(),
    generationCancel: () => on().cancel(b, {consent}),
    transcribe: () => on().transcribe(b, {consent, maxUsd}),
  };
  return Object.hasOwn(commands, command) ? commands[command] : undefined;
};
