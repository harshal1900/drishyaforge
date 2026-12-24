// One JSON line for each security-relevant event. Only named fields are written, and their values are redacted, so
// request bodies, project text, tokens, links and paths cannot end up in the log.
import {redact} from '../scripts/lib/jobs.mjs';

const FIELDS = ['action', 'outcome', 'reason', 'tenant', 'subject', 'projectId', 'jobId', 'entry', 'bytes'];

export const scrubText = (value) => redact(String(value))
  .replace(/[\w-]{16,}\.[\w-]{16,}(?:\.[\w-]*)?/g, '<token>')
  .replace(/Bearer\s+\S+/gi, 'Bearer <token>')
  .replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/'"]+){2,}/g, '<path>')
  .slice(0, 200);

export const createAudit = ({write = (line) => process.stderr.write(line), now = () => new Date()} = {}) => (event) => {
  const entry = {at: now().toISOString()};
  for (const key of FIELDS) if (event[key] !== undefined) entry[key] = typeof event[key] === 'number' ? event[key] : scrubText(event[key]);
  write(`${JSON.stringify(entry)}\n`);
};
