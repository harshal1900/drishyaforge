// Runs a planned mix within command-line limits (Windows stops at 32767 characters, Linux at 128 KB per argument):
// a long filter graph goes through a file, and the batches of a mix with very many inputs run first.
import {randomBytes} from 'node:crypto';
import {rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';

/** Above this the filter graph is passed in a file. */
export const COMMAND_LIMIT = 8000;
export const commandLength = (args) => args.reduce((sum, a) => sum + String(a).length + 3, 0);

// ffmpeg 7 reads any option's value from a file with `-/name`; `-filter_complex_script` is older and gone in 8.
const FILE_OPTIONS = ['-/filter_complex', '-filter_complex_script'];
const unknownOption = (error) => /unrecognized option|option not found/i.test(error?.message ?? '') || /unrecognized option/i.test(String(error?.stderr ?? ''));

/** The command to try, and the older spelling if it has one; `file` is what to remove afterwards. */
export const fileCommand = (args, dir, limit = COMMAND_LIMIT) => {
  const at = args.indexOf('-filter_complex');
  if (at < 0 || commandLength(args) <= limit) return {tries: [args]};
  const file = path.resolve(dir, `filter-${process.pid}-${randomBytes(4).toString('hex')}.txt`);
  writeFileSync(file, args[at + 1]);
  return {file, tries: FILE_OPTIONS.map((option) => [...args.slice(0, at), option, file, ...args.slice(at + 2)])};
};

const commands = (mix) => [...(mix.steps ?? []), {args: mix.args}];
const clean = (mix) => { for (const s of mix.steps ?? []) rmSync(s.output, {force: true}); };

/** `mix` is ffmpegMixArgs' result or a planRenderAudio entry; `run(args, options)` runs ffmpeg. */
export const runMix = async (mix, run, {signal, limit} = {}) => {
  try {
    for (const {args} of commands(mix)) {
      const {file, tries} = fileCommand(args, path.dirname(args.at(-1)), limit);
      try {
        try { await run(tries[0], {signal}); } catch (error) {
          if (tries.length < 2 || signal?.aborted || !unknownOption(error)) throw error;
          await run(tries[1], {signal});
        }
      } finally {
        if (file) rmSync(file, {force: true});
      }
    }
  } finally {
    clean(mix);
  }
};

/** The same for scripts that run ffmpeg synchronously. */
export const runMixSync = (mix, run, {limit} = {}) => {
  try {
    for (const {args} of commands(mix)) {
      const {file, tries} = fileCommand(args, path.dirname(args.at(-1)), limit);
      try {
        try { run(tries[0]); } catch (error) {
          if (tries.length < 2 || !unknownOption(error)) throw error;
          run(tries[1]);
        }
      } finally {
        if (file) rmSync(file, {force: true});
      }
    }
  } finally {
    clean(mix);
  }
};
