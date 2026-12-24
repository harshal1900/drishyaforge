// Says whether this computer is ready to make videos. `npm run doctor -- --json` prints the same as data.
// `--hosted [--host-module <file>]` asks instead whether it may serve other people, and fails on anything unproven.
import {hostedReadiness} from './lib/hosted.mjs';
import {readiness} from './lib/readiness.mjs';
import {ffmpegResult} from './lib/studio.mjs';

const result = await readiness({ffmpeg: ffmpegResult});
if (process.argv.includes('--hosted')) {
  const at = process.argv.indexOf('--host-module');
  const hosted = await hostedReadiness({hostModule: at < 0 ? process.env.DRISHYAFORGE_HOST_MODULE : process.argv[at + 1]});
  result.checks.push(...hosted);
  result.ready = result.checks.every((c) => c.state !== 'missing');
}
if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
else {
  const mark = {ok: 'OK  ', missing: 'MISS', optional: '--  '};
  for (const check of result.checks) console.log(mark[check.state], check.name.padEnd(24), check.detail, check.remedy ? `-> ${check.remedy}` : '');
  const failed = result.checks.filter((c) => c.state === 'missing').length;
  console.log(failed ? `\n${failed} item(s) need attention.` : '\nReady.');
}
process.exitCode = result.ready ? 0 : 1;
