// Offline only. Input is a complete single-model Claude Code stream-json session.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

function check(condition) {
  if (!condition) throw new Error('Incomplete or incompatible benchmark trace');
}

export function measure(lines) {
  const events = lines.trim().split(/\r?\n/).map(line => JSON.parse(line));
  const first = events[0];
  const last = events.at(-1);
  check(first.type === 'system' && first.subtype === 'init' && first.session_id && first.model);
  check(events.filter(e => e.type === 'result').length === 1 &&
    last.type === 'result' && last.subtype === 'success' && last.is_error === false &&
    last.session_id === first.session_id);
  const requested = new Set(), returned = new Set(), failed = new Set();
  let messages = 0;
  for (const e of events) {
    check(!e.session_id || e.session_id === first.session_id);
    check(!e.parent_tool_use_id);
    if (e.type !== 'assistant' && e.type !== 'user') continue;
    if (e.type === 'assistant') {
      messages++;
      check(Array.isArray(e.message.content) && e.message.model === first.model);
    }
    if (!Array.isArray(e.message.content)) continue;
    for (const b of e.message.content) {
      if (b.type === 'tool_use') {
        check(e.type === 'assistant' && b.id && !['Agent','Task'].includes(b.name));
        requested.add(b.id);
      } else if (b.type === 'tool_result') {
        check(e.type === 'user' && requested.has(b.tool_use_id));
        returned.add(b.tool_use_id);
        if (b.is_error) failed.add(b.tool_use_id);
      }
    }
  }
  check(messages && requested.size === returned.size);
  const tokens = {};
  for (const key of ['input_tokens','cache_creation_input_tokens','cache_read_input_tokens','output_tokens']) {
    const n = last.usage?.[key];
    check(Number.isSafeInteger(n) && n >= 0);
    tokens[key] = n;
  }
  check(tokens.output_tokens > 0);
  return {model:first.model,tokens,totalTokens:Object.values(tokens).reduce((a,b)=>a+b,0),
    requests:requested.size,results:returned.size,errors:failed.size};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 3);
    console.log(JSON.stringify(measure(readFileSync(process.argv[2], 'utf8')),null,2));
  } catch {
    console.error('Expected one complete single-model stream-json file. No metrics produced.');
    process.exitCode = 1;
  }
}
