// A lock between renders on one machine. Each contender writes a file of its own name, then looks at the others, so
// clearing a dead holder's file can never remove a live holder's.
import {randomBytes} from 'node:crypto';
import {mkdirSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {alive, beat, OWNER, ownedBy, QUIET_MS, TAG, writtenAt} from '../owner.mjs';

export {alive};
const HOLDER = new RegExp(String.raw`\.${OWNER}-[0-9a-f]{8}\.lock$`);

const contend = (dir, name, {foreignMs = QUIET_MS} = {}) => {
  mkdirSync(dir, {recursive: true});
  const mine = `${name}.${TAG}-${randomBytes(4).toString('hex')}.lock`;
  const file = path.join(dir, mine);
  const held = () => readdirSync(dir).some((other) => {
    const found = other !== mine && other.startsWith(`${name}.`) && HOLDER.exec(other);
    if (!found) return false;
    const seen = statSync(path.join(dir, other), {throwIfNoEntry: false});
    if (!seen) return false;
    // Not merely a live process id: one given to another program since the lock was written holds nothing.
    if (ownedBy(Number(found[1]), writtenAt(seen), {place: found[2], foreignMs})) return true;
    rmSync(path.join(dir, other), {force: true});
    return false;
  });
  const holding = () => {
    const stop = beat(file);
    return () => { stop(); rmSync(file, {force: true}); };
  };
  /** One try: the release function, or null when someone else holds it. */
  return () => {
    if (held()) return null;
    writeFileSync(file, '', {flag: 'wx'});
    if (!held()) return holding();
    rmSync(file, {force: true});
    return null;
  };
};
/** One try, without waiting: the release function, or null when someone else holds `name`. */
export const tryAcquire = (dir, name) => contend(dir, name)();

// Uneven waits, so two that arrived together do not keep colliding.
const jitter = (delayMs) => delayMs * (0.5 + Math.random());

/** Waits until nobody else holds `name` in `dir`, and answers the function that lets it go. Aborting stops waiting. */
export const acquire = async (dir, name, {signal, delayMs = 100} = {}) => {
  const attempt = contend(dir, name);
  for (;;) {
    if (signal?.aborted) throw signal.reason;
    const release = attempt();
    if (release) return release;
    await new Promise((resolve) => setTimeout(resolve, jitter(delayMs)));
  }
};

/**
 * The same lock for short synchronous work, such as rewriting one record. `foreignMs` is how long a silent holder on
 * another machine is believed; work that takes milliseconds need not wait as long as a render's.
 */
export const acquireSync = (dir, name, {delayMs = 5, timeoutMs = 30_000, foreignMs} = {}) => {
  const attempt = contend(dir, name, {foreignMs}), until = Date.now() + timeoutMs;
  for (;;) {
    const release = attempt();
    if (release) return release;
    if (Date.now() > until) throw new Error(`could not lock ${name}`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, jitter(delayMs));
  }
};
