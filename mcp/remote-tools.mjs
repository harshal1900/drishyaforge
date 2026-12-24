// What a remote (multi-tenant) client may call. An allowlist: a tool added to mcp/tools.mjs is not exposed here until
// someone decides it is safe without access to this server's disk, the operator's keys or the operator's money.
import path from 'node:path';
import {createEngine} from '../engine/index.mjs';
import {EngineError} from '../engine/schema.mjs';
import {limitsFromEnv, REMOTE_LIMITS} from '../engine/limits.mjs';

export const SCOPES = ['df:read', 'df:write', 'df:render'];
export const scopeFor = (tool) => (['render_start', 'job_cancel', 'job_retry'].includes(tool.name) ? 'df:render' : tool.annotations?.readOnlyHint ? 'df:read' : 'df:write');

export const REMOTE_TOOLS = [
  'capabilities', 'project_create', 'project_list', 'project_get', 'project_duplicate', 'asset_rights_check',
  'template_list', 'template_propose', 'transcript_propose', 'cuts_propose', 'edit_propose', 'edit_apply',
  'storyboard_get', 'storyboard_propose', 'continuity_check', 'research_check', 'broll_plan', 'variant_propose', 'footage_review', 'footage_analyse',
  'slides_propose', 'capture_plan', 'capture_propose',
  'assets_plan', 'sound_find', 'deliverable_report', 'voice_plan', 'rig_propose', 'mouth_cues_propose', 'line_align', 'framing_propose', 'compose_propose', 'timemap_get', 'beat_edits_propose', 'music_cue_propose',
  'render_start', 'job_status', 'job_list', 'job_cancel', 'job_retry', 'job_qa', 'export_list', 'text_export', 'layout_get', 'waveform_get', 'revision_list', 'revision_restore',
];
/** Why the others are left out; the parity registry and docs use the same words. */
export const LOCAL_ONLY = {
  research_discover: 'sends search words and reads pages from this server; a tenant has no consent switch of its own',
  asset_import: 'reads a path on the server; remote clients upload through a signed URL',
  asset_search: 'uses the operator\'s shared catalogue and network',
  catalog_add: 'reads the operator\'s shared catalogue',
  provider_status: 'outside providers use the operator\'s keys and budget; needs a per-tenant billing hook',
  media_search: 'same', media_add: 'same', media_estimate: 'same', media_generate: 'same', media_job: 'same', media_jobs: 'same', media_job_cancel: 'same',
  motion_propose: 'names the operator\'s video provider; needs a per-tenant billing hook to be of use',
  asset_derive: 'long media processing on the server; needs a worker queue and per-tenant quota',
  plan_request: 'may spend the operator\'s model budget; needs a per-tenant planner',
  revision_propose: 'same',
  capture_run: 'opens pages from a browser on the server',
  slides_read: 'reads a path on the server; remote clients send an outline to slides_propose',
  transcribe_local: 'runs programs the operator installed; needs a worker queue and per-tenant quota',
  subjects_detect: 'runs a model on the operator machine; needs a worker queue and per-tenant quota',
  align_local: 'same',
  beats_detect: 'long media processing on the server; needs a worker queue and per-tenant quota',
};

/** One engine per tenant, in its own folder. Its renders never use the voice services the operator pays for. */
export const tenantEngines = (tenantsDir, options = {}) => {
  const engines = new Map();
  return (tenant) => {
    if (!engines.has(tenant)) engines.set(tenant, createEngine({limits: limitsFromEnv(process.env, REMOTE_LIMITS), ...options, dir: path.join(tenantsDir, tenant, 'projects'), localVoiceOnly: true, remote: true}));
    return engines.get(tenant);
  };
};

const HIDDEN_KEYS = new Set(['file', 'dir', 'pid', 'projectDir', 'importRoots']);
const ABSOLUTE = /(?:[A-Za-z]:)?(?:[\\/][^\s\\/'"]+){2,}/g;

/** Removes server locations from anything sent out. `roots` are the folders that must never be named. */
export const cleaner = (roots) => {
  const found = roots.map((r) => path.resolve(r));
  const walk = (value, key) => {
    if (typeof value === 'string') return key === 'message' || found.some((r) => value.includes(r)) ? value.replace(ABSOLUTE, '<path>') : value;
    if (Array.isArray(value)) return value.map((v) => walk(v, key));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([k]) => !HIDDEN_KEYS.has(k)).map(([k, v]) => [k, walk(v, k)]));
  };
  return (value) => walk(value);
};

const activeJobs = (engine) => engine.listProjects({includeArchived: true}).flatMap((p) => engine.listJobs(p.id))
  .filter((j) => !['done', 'failed', 'cancelled'].includes(j.state) && !j.stale);

/** Locally these can send something out or spend, so they are not read-only there; a remote engine refuses all of that. */
const READ_ONLY_REMOTELY = ['research_check', 'footage_review', 'footage_analyse'];

/** The remote form of the shared definitions. */
export const remoteTools = (tools, {maxActiveJobs = 2, extra = []} = {}) => [
  ...tools.filter((t) => REMOTE_TOOLS.includes(t.name)).map((tool) => {
    if (READ_ONLY_REMOTELY.includes(tool.name)) return {...tool, annotations: {...tool.annotations, readOnlyHint: true, openWorldHint: false}};
    if (tool.name === 'capabilities') {
      return {...tool, run: async (args, context) => {
        const {importRoots, ...rest} = await tool.run(args, context);
        return {...rest, remote: {tools: REMOTE_TOOLS, uploads: 'upload_url_create', downloads: 'download_url_create'}};
      }};
    }
    if (tool.name === 'export_list') {
      return {...tool, run: async (args, context) => ({exports: (await tool.run(args, context)).exports
        .map(({files, ...rest}) => ({...rest, files: files.map(({path: _, ...file}) => file)}))})};
    }
    if (tool.name === 'render_start' || tool.name === 'job_retry') {
      return {...tool, run: (args, context) => {
        if (activeJobs(context.engine).length >= maxActiveJobs) throw new EngineError('BUSY', 'wait for a running render to finish, or cancel it');
        return tool.run(args, context);
      }};
    }
    return tool;
  }),
  ...extra,
];
