#!/usr/bin/env node
import {boot} from './boot.mjs';

// An installed package has no `npm run setup` of its own, so these are reached from here.
const script = {setup: '../scripts/setup.mjs', doctor: '../scripts/doctor.mjs', bench: '../scripts/bench/timeline-bench.mjs'}[process.argv[2]];
if (script) process.argv.splice(2, 1);
await boot(script ?? '../engine/cli.mjs');
