// A small JavaScript client for the REST API in api/server.mjs, with no dependencies. See docs/REST_API.md.
// Every route has one method: path values first, then the request body or the query. test/client.test.mjs keeps
// this table and the server's routes the same. Approval methods record a person's decision: call them only for one.

/** [HTTP method, path under /api/v1, kind]. `:x` takes the next argument. kind: undefined JSON, 'file' returns a Response. */
export const OPERATIONS = {
  session: ['GET', 'session'],
  capabilities: ['GET', 'capabilities'],
  templates: ['GET', 'templates'],
  providers: ['GET', 'providers'],
  listProjects: ['GET', 'projects'],
  createProject: ['POST', 'projects'],
  getProject: ['GET', 'projects/:id'],
  updateProject: ['PATCH', 'projects/:id'],
  duplicateProject: ['POST', 'projects/:id/duplicate'],
  listRevisions: ['GET', 'projects/:id/revisions'],
  getRevision: ['GET', 'projects/:id/revisions/:n'],
  restoreRevision: ['POST', 'projects/:id/restore'],
  propose: ['POST', 'projects/:id/propose'],
  applyEdits: ['POST', 'projects/:id/edits'],
  plan: ['POST', 'projects/:id/plan'],
  buildTemplate: ['POST', 'projects/:id/template'],
  importTranscript: ['POST', 'projects/:id/transcript'],
  proposeCuts: ['POST', 'projects/:id/cuts'],
  uploadAsset: ['POST', 'projects/:id/assets', 'upload'],
  setAssetRights: ['PATCH', 'projects/:id/assets/:assetId'],
  deriveAsset: ['POST', 'projects/:id/assets/:assetId/derive'],
  assetContent: ['GET', 'projects/:id/assets/:assetId/content', 'file'],
  waveform: ['GET', 'projects/:id/assets/:assetId/waveform'],
  timeMap: ['GET', 'projects/:id/assets/:assetId/timemap'],
  footage: ['GET', 'projects/:id/assets/:assetId/footage'],
  analyseFootage: ['POST', 'projects/:id/assets/:assetId/footage'],
  confirmAssetRights: ['POST', 'projects/:id/assets/:assetId/confirmations'],
  layout: ['GET', 'projects/:id/layout'],
  listJobs: ['GET', 'projects/:id/jobs'],
  startRender: ['POST', 'projects/:id/jobs'],
  cancelJob: ['POST', 'projects/:id/jobs/:jobId/cancel'],
  retryJob: ['POST', 'projects/:id/jobs/:jobId/retry'],
  jobQa: ['GET', 'projects/:id/jobs/:jobId/qa'],
  jobFile: ['GET', 'projects/:id/jobs/:jobId/files/:name', 'file'],
  approve: ['POST', 'projects/:id/approvals'],
  exportFile: ['GET', 'projects/:id/export/:file', 'file'],
  projectProviders: ['GET', 'projects/:id/providers'],
  searchMedia: ['POST', 'projects/:id/media/search'],
  mediaThumbnail: ['GET', 'projects/:id/media/thumbnail', 'file'],
  addMedia: ['POST', 'projects/:id/media'],
  estimateGeneration: ['POST', 'projects/:id/generate/estimate'],
  generate: ['POST', 'projects/:id/generate'],
  generationJob: ['POST', 'projects/:id/generate/jobs/:jobId'],
  generationJobs: ['GET', 'projects/:id/generate/jobs'],
  cancelGeneration: ['POST', 'projects/:id/generate/jobs/:jobId/cancel'],
  estimateTranscription: ['POST', 'projects/:id/transcribe/estimate'],
  transcribe: ['POST', 'projects/:id/transcribe'],
  planAssets: ['POST', 'projects/:id/asset-plan'],
  findSound: ['POST', 'projects/:id/sound'],
  searchCatalog: ['GET', 'catalog'],
  getCredits: ['GET', 'credits'],
  addFromCatalog: ['POST', 'projects/:id/catalog'],
  listQuarantine: ['GET', 'projects/:id/quarantine'],
  inspectQuarantine: ['GET', 'projects/:id/quarantine/:entry'],
  purgeQuarantine: ['POST', 'projects/:id/quarantine/purge'],
  listVoiceConsents: ['GET', 'projects/:id/voice-consents'],
  recordVoiceConsent: ['POST', 'projects/:id/voice-consents'],
  deliverableReport: ['GET', 'projects/:id/deliverable'],
  getVoicePlan: ['GET', 'projects/:id/voice-plan'],
  importRig: ['POST', 'projects/:id/rigs'],
  proposeMouthCues: ['POST', 'projects/:id/mouth-cues'],
  alignLine: ['POST', 'projects/:id/align'],
  proposeFraming: ['POST', 'projects/:id/framing'],
  proposeComposition: ['POST', 'projects/:id/compose'],
  detectSubjects: ['POST', 'projects/:id/subjects'],
  transcribeLocal: ['POST', 'projects/:id/transcribe-local'],
  alignLocal: ['POST', 'projects/:id/align-local'],
  detectBeats: ['POST', 'projects/:id/beats'],
  proposeBeatEdits: ['POST', 'projects/:id/beat-edits'],
  cueMusic: ['POST', 'projects/:id/music-cue'],
  checkContinuity: ['GET', 'projects/:id/continuity'],
  getStoryboard: ['GET', 'projects/:id/storyboard'],
  planStoryboard: ['POST', 'projects/:id/storyboard'],
  approveStoryboard: ['POST', 'projects/:id/storyboard/approvals'],
  checkResearch: ['POST', 'projects/:id/research'],
  discoverResearch: ['POST', 'projects/:id/research/discover'],
  planBroll: ['POST', 'projects/:id/broll'],
  proposeRevision: ['POST', 'projects/:id/revise'],
  planVariant: ['POST', 'projects/:id/variants'],
  planMotion: ['POST', 'projects/:id/motion'],
  reviewRender: ['POST', 'projects/:id/review'],
  planSlides: ['POST', 'projects/:id/slides'],
  planCapture: ['POST', 'capture'],
  planFromCapture: ['POST', 'projects/:id/capture'],
  runCapture: ['POST', 'projects/:id/capture/run'],
};

export class ApiError extends Error {
  constructor(status, {code = 'HTTP_ERROR', message = `the request failed with status ${status}`, details} = {}) {
    super(message);
    this.name = 'ApiError';
    Object.assign(this, {status, code, details});
  }
}

/**
 * `baseUrl` is the server's own address, e.g. http://127.0.0.1:4317. `headers` carry a hosted service's sign-in.
 * The session cookie and CSRF token are fetched on first use and again after the server restarts.
 */
export const createClient = ({baseUrl = 'http://127.0.0.1:4317', headers = {}, fetch: send = globalThis.fetch} = {}) => {
  const origin = new URL(baseUrl).origin;
  let session;

  const failure = async (res) => new ApiError(res.status, (await res.json().catch(() => null))?.error);

  const signIn = async () => {
    const res = await send(`${origin}/api/v1/session`, {headers, redirect: 'error'});
    if (!res.ok) throw await failure(res);
    const {csrf} = await res.json();
    const cookie = res.headers.get('set-cookie')?.split(';')[0];
    return {csrf, cookie};
  };

  const request = async (method, path, {body, raw, extra = {}} = {}, retry = true) => {
    session ??= signIn();
    let held;
    try { held = await session; } catch (error) { session = undefined; throw error; }
    const writing = method !== 'GET';
    const attempt = () => send(`${origin}/api/v1/${path}`, {
      method,
      redirect: 'error',
      headers: {
        ...headers,
        ...(held.cookie ? {cookie: held.cookie} : {}),
        ...(writing ? {origin, 'x-df-csrf': held.csrf, 'content-type': 'application/json'} : {}),
        ...extra,
      },
      ...(writing ? {body: raw ?? JSON.stringify(body ?? {})} : {}),
    });
    // Only reads are sent twice: a connection the server dropped may or may not have carried a write out.
    const res = await attempt().catch((error) => { if (writing) throw error; return attempt(); });
    // A restarted server no longer knows the session. It refuses before doing anything, so asking again is safe.
    if (res.status === 403 && retry) {
      const error = await failure(res);
      if (!/start a session|did not come from/.test(error.message)) throw error;
      session = undefined;
      return request(method, path, {body, raw, extra}, false);
    }
    if (!res.ok) throw await failure(res);
    return res;
  };

  const call = async (name, args) => {
    const [method, template, kind] = OPERATIONS[name];
    const wanted = template.match(/:\w+/g) ?? [];
    if (args.length < wanted.length || args.slice(0, wanted.length).some((v) => v === undefined || v === '')) {
      throw new TypeError(`${name} needs: ${wanted.map((w) => w.slice(1)).join(', ')}`);
    }
    let next = 0;
    let path = template.replace(/:\w+/g, () => encodeURIComponent(String(args[next++])));
    const input = args[next];
    if (kind === 'upload') {
      // input: {name, data, rights, type?}. `data` is the file's bytes.
      const {name: fileName, data, rights, type = 'application/octet-stream'} = input ?? {};
      const info = Buffer.from(JSON.stringify({name: fileName, rights})).toString('base64url');
      return (await request(method, path, {raw: data, extra: {'content-type': type, 'x-df-asset': info}})).json();
    }
    if (method === 'GET') {
      const query = new URLSearchParams(Object.entries(input ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
      if (query.size) path += `?${query}`;
    }
    const res = await request(method, path, {body: input});
    return kind === 'file' ? res : res.json();
  };

  return Object.fromEntries(Object.keys(OPERATIONS).map((name) => [name, (...args) => call(name, args)]));
};
