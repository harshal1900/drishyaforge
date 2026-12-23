// The contract for optional image, video, voice and music generation. The built-in services are in engine/providers; this is for adapters of your own, and none runs until code
// registers one and a person enables it. Jobs are asynchronous; cost is shown and approved before submitting.
//   adapter: {id, local, paid?, capabilities: {image?: {aspects[]}, video?: {aspects[], maxSeconds}, voice?: {maxSeconds}, music?: {maxSeconds}},
//             estimate(request) -> {amount, currency}, submit(request) -> {jobId}, status(jobId) -> {state, progress?, files?},
//             cancel(jobId), rights(jobId) -> rights record}
import {EngineError} from '../schema.mjs';

const METHODS = ['estimate', 'submit', 'status', 'cancel', 'rights'];
const CREDENTIAL = /(key|token|secret|password|credential|authorization)/i;
const STATES = ['queued', 'running', 'done', 'failed', 'cancelled'];
const adapters = new Map();
const enabled = new Set();

export const registerGenerator = (adapter) => {
  if (!/^[\w-]+$/.test(adapter?.id ?? '') || !adapter.capabilities || !METHODS.every((m) => typeof adapter[m] === 'function')) {
    throw new EngineError('BAD_REQUEST', `a generator needs id, capabilities and ${METHODS.join(', ')}`);
  }
  adapters.set(adapter.id, adapter);
};
export const enableGenerator = (id, {by} = {}) => {
  if (!adapters.has(id) || typeof by !== 'string' || !by.trim()) throw new EngineError('CONSENT_REQUIRED', 'a person enables a registered generator by name');
  enabled.add(id);
};
export const removeGenerator = (id) => { enabled.delete(id); adapters.delete(id); };
export const listGenerators = () => [...adapters.values()].map(({id, local, paid, capabilities}) => ({id, local: !!local, paid: !!paid, capabilities, enabled: enabled.has(id)}));

const use = (id) => {
  if (!enabled.has(id)) throw new EngineError('UNAVAILABLE', 'no generation provider is enabled; supply the footage or picture instead');
  return adapters.get(id);
};

/** Whether this adapter can do the request, with each reason it cannot. */
export const negotiate = (id, request) => {
  const can = adapters.get(id)?.capabilities?.[request?.kind];
  if (!can) return {ok: false, unsupported: [`no ${request?.kind} generation`]};
  const unsupported = [];
  if (request.aspect && !can.aspects?.includes(request.aspect)) unsupported.push(`aspect ${request.aspect}`);
  if ((request.kind === 'video' || can.maxSeconds !== undefined) && !(request.seconds <= can.maxSeconds)) unsupported.push(`a length of ${request.seconds} s`);
  return {ok: !unsupported.length, unsupported};
};

/** `approval`: {by, maxAmount} from a person; needed whenever the adapter is paid, remote or quotes a cost. */
export const submitGeneration = async (id, request, {approval} = {}) => {
  const adapter = use(id);
  const keys = (o) => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keys(v)]) : []);
  if (keys(request).some((k) => CREDENTIAL.test(k))) throw new EngineError('BAD_REQUEST', 'requests must not carry credentials');
  const fit = negotiate(id, request);
  if (!fit.ok) throw new EngineError('UNSUPPORTED', `${id} cannot do ${fit.unsupported.join(', ')}`);
  const cost = await adapter.estimate(request);
  const free = adapter.local === true && !adapter.paid && cost?.amount === 0;
  if (!free && !(typeof approval?.by === 'string' && approval.by.trim() && Number.isFinite(cost?.amount) && cost.amount <= approval.maxAmount)) {
    throw new EngineError('APPROVAL_REQUIRED', `a person must approve sending this to ${id} (estimated cost ${cost?.amount ?? 'unknown'} ${cost?.currency ?? ''})`);
  }
  const {jobId} = await adapter.submit(request);
  return {provider: id, jobId, cost};
};

export const generationStatus = async (id, jobId) => {
  const status = await use(id).status(jobId);
  if (!STATES.includes(status?.state)) throw new EngineError('PROVIDER_FAILED', `${id} reported an unknown state`);
  return status;
};
export const cancelGeneration = (id, jobId) => use(id).cancel(jobId);
export const generationRights = (id, jobId) => use(id).rights(jobId);
