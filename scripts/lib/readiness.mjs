// What this computer is ready for. Read-only: nothing is installed, downloaded or sent, and no setting's value is printed.
import {accessSync, constants, existsSync, readFileSync, statfsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {addonBase, addonNames, addonState, addonVersion} from '../../engine/addons.mjs';
import {root, voiceModelDir, workspaceDir} from './workspace.mjs';

/** VA-001: the first patched releases of the voice add-on's two affected libraries. */
export const VOICE_FLOORS = {sharp: '0.35.6', tar: '8.0.2'};
const FILTERS = ['amix', 'loudnorm', 'sidechaincompress', 'afftdn', 'rubberband', 'lut3d', 'deshake', 'vidstabtransform', 'minterpolate'];
const ENCODERS = ['libx264', 'aac'];

/** True when `version` is at least `floor`; a pre-release of the floor is not. */
export const atLeast = (version, floor) => {
  const [a, b] = [version, floor].map((v) => String(v).split('-')[0].split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return !String(version).includes('-');
};

/**
 * `repo` is the engine folder. `ffmpeg(args)` -> {status, stdout} runs the bundled FFmpeg; without it those checks are
 * skipped. `env` is read only to say which optional services are set up.
 */
export const readiness = async ({repo = root, env = process.env, ffmpeg, nodeVersion = process.versions.node, totalmem = os.totalmem(), freeBytes} = {}) => {
  const checks = [];
  // An installed package has no npm scripts to run, and `npm ci` alone would reinstall the wrong folder.
  const told = (remedy) => (repo.split(path.sep).includes('node_modules') ? remedy.replace('npm run setup', 'npx drishyaforge setup').replace('setup -- ', 'setup ') : remedy);
  const add = (group, name, state, detail, remedy) => checks.push({group, name, state, detail, ...(remedy && state !== 'ok' ? {remedy: told(remedy)} : {})});
  const need = (group, name, ok, detail, remedy) => add(group, name, ok ? 'ok' : 'missing', detail, remedy);
  const optional = (group, name, ok, detail, remedy) => add(group, name, ok ? 'ok' : 'optional', detail, remedy);
  const at = (p) => path.join(repo, p);
  // Installed as a dependency, the engine's own packages are beside it or further up, as Node looks for them.
  const hoisted = repo.split(path.sep).includes('node_modules');
  const version = (p) => {
    for (let dir = repo; ; dir = path.dirname(dir)) {
      try { return JSON.parse(readFileSync(path.join(dir, `${p}/package.json`), 'utf8')).version; } catch { /* not here */ }
      if (!hoisted || !p.startsWith('node_modules/') || dir === path.dirname(dir)) return null;
    }
  };
  const attempt = async (group, name, work) => { try { await work(); } catch (error) { add(group, name, 'optional', `could not be checked: ${String(error.message).slice(0, 200)}`); } };

  const [major, minor] = nodeVersion.split('.').map(Number);
  need('system', 'Node.js 22.18+', major > 22 || (major === 22 && minor >= 18), `v${nodeVersion}`, 'install Node.js 22.18 or newer');
  add('system', 'platform', 'ok', `${os.platform()} ${os.arch()}`);
  optional('system', 'memory', totalmem > 7e9, `${Math.round(totalmem / 2 ** 30)} GB (8 GB or more recommended)`);
  await attempt('system', 'free disk space', () => {
    const free = freeBytes ?? (({bavail, bsize}) => bavail * bsize)(statfsSync(repo));
    need('system', 'free disk space', free > 3e9, `${(free / 1e9).toFixed(1)} GB`, 'free at least 3 GB');
  });
  await attempt('system', 'workspace', () => {
    const dir = workspaceDir(env);
    if (existsSync(dir)) accessSync(dir, constants.W_OK);
    add('system', 'workspace', 'ok', existsSync(dir) ? dir : `${dir} (created on first use)`);
  });
  for (const old of ['episodes', 'history', 'preferences', 'public']) if (existsSync(at(old))) add('system', `old ${old}/ folder`, 'optional', 'no longer read: move its contents into the workspace');

  const engine = version('node_modules/remotion');
  need('engine', 'video engine', !!engine, engine ? `remotion ${engine}` : 'not installed', 'npm run setup');
  if (ffmpeg && version('node_modules/@remotion/cli')) {
    await attempt('engine', 'FFmpeg (bundled)', async () => {
      const run = (args) => ffmpeg(args);
      const about = run(['-version']);
      need('engine', 'FFmpeg (bundled)', about.status === 0, String(about.stdout ?? '').split('\n')[0] || 'comes with Remotion', 'npm run setup');
      if (about.status !== 0) return;
      // The same readers the engine decides by.
      const {parseFilterList} = await import('../../engine/audio/ffmpeg-mix.mjs');
      const {parseEncoderList} = await import('../../engine/media/system-ffmpeg.mjs');
      for (const [name, flag, wanted, parse] of [['FFmpeg filters', '-filters', FILTERS, parseFilterList], ['FFmpeg encoders', '-encoders', ENCODERS, parseEncoderList]]) {
        const listed = new Set(parse(String(run(['-hide_banner', flag]).stdout ?? '')));
        const lacks = wanted.filter((w) => !listed.has(w));
        optional('engine', name, !lacks.length, lacks.length ? `not offered by this build: ${lacks.join(', ')}` : wanted.join(', '), 'features needing these are refused or skipped');
      }
    });
  }
  // Add-ons live in the workspace (engine/addons.mjs); an older install beside the engine's code is still seen.
  const addon = (name) => { try { return addonState(name, env, repo); } catch { return {ok: false, installed: false, differs: []}; } };
  const has = (name, pkg) => { try { return addonVersion(name, pkg, env, repo); } catch { return null; } };
  const behind = (name, detail) => { const {installed, differs} = addon(name); return installed && differs.length ? `${detail}; out of date: ${differs.join(', ')}` : detail; };
  const sdk = has('mcp', '@modelcontextprotocol/sdk');
  optional('engine', 'MCP server', !!sdk && !(addon('mcp').installed && addon('mcp').differs.length), sdk ? behind('mcp', 'installed') : 'not installed', 'npm run setup -- --addon mcp');

  const voice = has('tts', 'kokoro-js');
  optional('voice', 'local voice', !!voice, voice ? behind('tts', `kokoro-js ${voice}`) : 'not installed', 'npm run setup -- --addon tts (read docs/VA-001.md first)');
  if (voice) {
    const at = (name) => path.join(addonBase('tts', env, repo), 'node_modules', name, 'package.json');
    const read = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')).version; } catch { return null; } };
    const old = Object.entries(VOICE_FLOORS).flatMap(([name, floor]) => {
      const found = read(at(name)) ?? read(at(`@huggingface/transformers/node_modules/${name}`));
      return found && !atLeast(found, floor) ? [`${name} ${found}`] : [];
    });
    need('voice', 'voice add-on advisories', !old.length, old.length ? `vulnerable versions installed: ${old.join(', ')}` : 'installed versions are patched; runtime compatibility unverified', 'npm run setup -- --addon tts');
  }
  await attempt('voice', 'voice model', () => {
    const models = voiceModelDir(env, {isInstalled: hoisted, engine: repo});
    optional('voice', 'voice model', existsSync(models), existsSync(models) ? 'downloaded' : 'about 330 MB, downloads on the first narrated video');
  });
  await attempt('voice', 'other languages and voices', async () => {
    const {espeakAvailable} = await import('../../engine/audio/espeak.mjs');
    const {packState, voiceCatalogue} = await import('../../engine/audio/voice-packs.mjs');
    const {voiceFromEnv} = await import('../../engine/providers/voice.mjs');
    optional('voice', 'eSpeak NG', espeakAvailable(env), espeakAvailable(env) ? 'configured; not run' : 'not configured (Hindi, Spanish, French, Italian and Portuguese in the local voice)', 'set DRISHYAFORGE_ESPEAK_BIN; see docs/VOICE.md');
    const packs = voiceCatalogue(repo).packs.filter((p) => packState(p, env) === 'installed').map((p) => p.id);
    optional('voice', 'voice packs', packs.length > 0, packs.join(', ') || 'none installed', 'npm run voices -- list (docs/VOICE.md)');
    for (const [id, name] of [['piper', 'Piper voice (Gujarati, English)'], ['indic-parler', 'Indic Parler-TTS (Hindi, Gujarati, English)']]) {
      const service = voiceFromEnv(id, env);
      optional('voice', name, !!service, service ? `configured; not run${service.languages ? `: ${service.languages.join(', ')}` : ''}` : 'not configured', 'see docs/VOICE.md');
    }
  });
  const capture = has('capture', 'playwright');
  optional('engine', 'browser capture', !!capture, capture ? behind('capture', 'installed') : 'not installed', 'npm run setup -- --capture');
  // Any other add-on this engine has a manifest for.
  for (const name of addonNames(repo).filter((n) => !['mcp', 'tts', 'capture', 'subject-detection'].includes(n))) {
    const state = addon(name);
    optional('add-ons', `${name} add-on`, state.ok, state.ok ? 'installed' : state.installed ? `out of date: ${state.differs.join(', ')}` : 'not installed', `npm run setup -- --addon ${name}`);
  }
  await attempt('add-ons', 'subject detector', async () => {
    const {detectorStatus} = await import('../../engine/subjects/models.mjs');
    const found = detectorStatus(env);
    const absent = Object.entries(found.models).filter(([, m]) => !m.installed).map(([name]) => name);
    optional('add-ons', 'subject detector', found.ready, found.ready ? 'installed; not run' : !found.runtime ? 'not installed' : `models missing: ${absent.join(', ')}`, 'npm run setup -- --addon subject-detection');
  });
  await attempt('intake', 'optional media tools', async () => {
    const {userFfmpeg, offered} = await import('../../engine/media/system-ffmpeg.mjs');
    await attempt('intake', 'full FFmpeg', async () => {
      const own = await userFfmpeg({env});
      optional('intake', 'full FFmpeg', !!own?.detected, own?.detected ? `offers: ${offered(own).join(', ')}` : own ? 'its filters could not be listed' : 'not configured (LUTs, stabilisation, motion analysis)', 'set DRISHYAFORGE_FFMPEG; see docs/MEDIA_INTAKE.md');
    });
    await attempt('intake', 'PDF pages', async () => {
      const {pdfRenderer} = await import('../../engine/media/slide-pages.mjs');
      let renderer;
      try { renderer = pdfRenderer(env); } catch { /* none set up */ }
      optional('intake', 'PDF pages', !!renderer, renderer ?? 'no renderer set up', 'npm run setup -- --addon pdf, or set DRISHYAFORGE_PDFTOPPM');
    });
    const office = !!env.DRISHYAFORGE_SOFFICE && existsSync(env.DRISHYAFORGE_SOFFICE);
    optional('intake', 'LibreOffice', office, office ? 'configured; not run' : 'not configured (.ppt, .odp, .key decks)', 'set DRISHYAFORGE_SOFFICE; see docs/MEDIA_INTAKE.md');
  });

  await attempt('providers', 'outside services', async () => {
    const {createMediaService} = await import('../../engine/providers/index.mjs');
    const status = createMediaService({env, dir: path.join(workspaceDir(env), 'providers')}).status();
    add('providers', 'paid and remote use', 'ok', status.consent ? 'consent is set: configured services may be used within the limits' : 'consent is not set, so nothing is sent');
    for (const kind of ['stock', 'voice']) {
      // The built-in voice counts only where its add-on is installed.
      const ready = status[kind].filter((p) => (p.id === 'kokoro' ? !!voice : p.configured)).map((p) => p.id);
      optional('providers', `${kind} services`, ready.length > 0, ready.join(', ') || 'none configured', 'see docs/PROVIDERS.md');
    }
  });
  await attempt('providers', 'upload screening', async () => {
    const {screeningFromEnv} = await import('../../engine/assets/screen.mjs');
    const {report} = screeningFromEnv(env);
    add('providers', 'upload screening', report.available ? 'ok' : report.mode === 'strict' ? 'missing' : 'optional', `${report.mode}: ${report.note}`, 'install ClamAV and set DRISHYAFORGE_SCAN=clamav or strict');
  });
  for (const [name, keys] of [['local transcription', ['DRISHYAFORGE_WHISPER_BIN', 'DRISHYAFORGE_WHISPER_MODEL']], ['forced alignment', ['DRISHYAFORGE_MFA_BIN', 'DRISHYAFORGE_MFA_MODELS']]]) {
    const set = keys.every((k) => env[k]);
    optional('providers', name, set, set ? 'configured; not run' : 'not configured', `set ${keys.join(' and ')}`);
  }
  const planner = !!(env.DRISHYAFORGE_BRAIN_CONFIG || env.DRISHYAFORGE_BRAIN_PROVIDER);
  optional('providers', 'planning model', planner, planner ? 'configured; not contacted' : 'offline rules only', 'see docs/AI_BRAIN.md');

  const validator = at('integrations/tooling/validate-packages.mjs');
  if (existsSync(validator)) {
    await attempt('engine', 'plugin manifests', async () => {
      const result = (await import(pathToFileURL(validator).href)).validate(repo);
      optional('engine', 'plugin manifests', result.ok, result.ok ? 'valid' : `${result.errors.length} problem(s)`, 'node integrations/tooling/validate-packages.mjs');
    });
  }
  return {ready: checks.every((c) => c.state !== 'missing'), checks};
};
