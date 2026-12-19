// Shows render jobs. Usage: npm run jobs [-- <job id> | --episode=<id>]   Prints JSON, the same record any client reads.
import {listJobs, readJob} from './lib/jobs.mjs';

const args = process.argv.slice(2);
const episode = args.find((a) => a.startsWith('--episode='))?.slice(10);
const id = args.find((a) => !a.startsWith('--'));
const out = id ? readJob(id) : listJobs({episode}).map(({id, episode, state, stale, startedAt, endedAt}) => ({id, episode, state: stale ? 'stale' : state, startedAt, endedAt}));
console.log(JSON.stringify(out, null, 2));
