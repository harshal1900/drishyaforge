// A lock between renders on one machine. Each contender writes a file of its own name, then looks at the others, so
// clearing a dead holder's file can never remove a live holder's.
import {randomBytes} from 'node:crypto';
import {mkdirSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

/** Waits until nobody else holds `name` in `dir`, and answers the function that lets it go. Aborting stops waiting. */
export const acquire = async (dir, name, {signal, delayMs = 100} = {}) => {
  mkdirSync(dir, {recursive: true});
  const mine = `${name}.${process.pid}-${randomBytes(4).toString('hex')}.lock`;
  const file = path.join(dir, mine);
  const held = () => readdirSync(dir).some((other) => {
    const pid = other !== mine && other.startsWith(`${name}.`) && /\.(\d+)-[0-9a-f]{8}\.lock$/.exec(other)?.[1];
    if (!pid) return false;
    if (alive(Number(pid))) return true;
    rmSync(path.join(dir, other), {force: true});
    return false;
  });
  for (;;) {
    if (signal?.aborted) throw signal.reason;
    if (!held()) {
      writeFileSync(file, '', {flag: 'wx'});
      if (!held()) return () => rmSync(file, {force: true});
      rmSync(file, {force: true});
    }
    // Uneven waits, so two that arrived together do not keep colliding.
    await new Promise((resolve) => setTimeout(resolve, delayMs * (0.5 + Math.random())));
  }
};
