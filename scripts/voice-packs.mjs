// Voice models you can choose to install. Nothing is downloaded without --yes.
//   npm run voices -- list
//   npm run voices -- install <id> --yes
//   npm run voices -- verify <id>
import {installPack, packState, verifyPack, voiceCatalogue} from '../engine/audio/voice-packs.mjs';

const [command = 'list', id, ...flags] = process.argv.slice(2);
try {
  if (command === 'list') {
    const {packs, excluded} = voiceCatalogue();
    for (const p of packs) console.log(`${p.id}  [${packState(p)}]  ${p.language}  ${p.engine}  ${Math.ceil(p.files.reduce((n, f) => n + f.bytes, 0) / 1e6)} MB  ${p.licence}\n    ${p.note ?? p.credit}`);
    console.log('\nLeft out because commercial use is not cleared:');
    for (const e of excluded) console.log(`  ${e.voice} (${e.licence}): ${e.reason}`);
    console.log('\nThe Piper program itself (GPL-3.0) is yours to install; see docs/VOICE.md.');
  } else if (command === 'install') {
    const made = await installPack(id, {accept: flags.includes('--yes'), onFile: (f) => console.log(`downloading ${f.path} (${Math.ceil(f.bytes / 1e6)} MB)`)});
    console.log(`${made.id}: ${made.state} in ${made.dir} (every file matched its SHA-256)`);
  } else if (command === 'verify') {
    const made = await verifyPack(id);
    console.log(made.ok ? `${id}: every file matches` : `${id}: missing or different: ${made.bad.join(', ')}`);
    if (!made.ok) process.exitCode = 1;
  } else throw new Error('use list, install <id> --yes, or verify <id>');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
