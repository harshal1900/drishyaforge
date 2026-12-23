// Says whether this computer is ready to make videos. `npm run doctor -- --json` prints the same as data.
import {readiness} from './lib/readiness.mjs';
import {remotionResult} from './lib/studio.mjs';

const result = await readiness({ffmpeg: remotionResult});
if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
else {
  const mark = {ok: 'OK  ', missing: 'MISS', optional: '--  '};
  for (const check of result.checks) console.log(mark[check.state], check.name.padEnd(24), check.detail, check.remedy ? `-> ${check.remedy}` : '');
  const failed = result.checks.filter((c) => c.state === 'missing').length;
  console.log(failed ? `\n${failed} item(s) need attention.` : '\nReady.');
}
process.exitCode = result.ready ? 0 : 1;
