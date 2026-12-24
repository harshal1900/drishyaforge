// Remote-only tools that hand out signed links. They replace paths: a remote client never sees one.
import {z} from './deps.mjs';
import {uploadName} from '../api/http.mjs';
import {MAX_TTL_SECONDS} from '../api/signed.mjs';
import {EngineError, ID} from '../engine/schema.mjs';
import {DATA_NOTE} from './tools.mjs';

const id = z.string().regex(ID, 'not a valid id');
const line = z.string().max(500);
const ttlSeconds = z.int().min(30).max(MAX_TTL_SECONDS).default(300);
const tool = (name, description, shape, run, readOnlyHint) => ({
  name, description: `${description} ${DATA_NOTE}`, input: z.strictObject(shape), run,
  annotations: {readOnlyHint, destructiveHint: false, openWorldHint: false},
});

export const fileTools = ({signer, origin, maxUploadBytes}) => [
  tool('upload_url_create', 'Get a one-time link to upload a file into a project: send the bytes with PUT before it expires. The upload creates a new revision.',
    {projectId: id, name: z.string().min(1).max(200), ttlSeconds,
      rights: z.strictObject({status: z.enum(['unverified', 'owned', 'licensed', 'public-domain']), license: line.optional(), creator: line.optional(), source: line.optional()})
        .describe('Only what the person told you. Never infer or invent a licence.')},
    ({projectId, name, rights, ttlSeconds: ttl}, {engine, identity}) => {
      engine.getProject(projectId);
      const {token, expiresAt} = signer.sign({op: 'put', tenant: identity.tenant, subject: identity.subject, projectId, name: uploadName(name), rights, maxBytes: maxUploadBytes}, ttl);
      return {url: `${origin}/uploads/${token}`, method: 'PUT', maxBytes: maxUploadBytes, expiresAt};
    }, false),
  tool('download_url_create', 'Get an expiring link to one finished render file listed by export_list.',
    {projectId: id, jobId: id, name: z.string().min(1).max(200), ttlSeconds},
    ({projectId, jobId, name, ttlSeconds: ttl}, {engine, identity}) => {
      const job = engine.getJob(projectId, jobId);
      if (job.state !== 'done' || !job.artifacts.some((a) => a.name === name)) throw new EngineError('NOT_FOUND', 'no such finished file');
      const {token, expiresAt} = signer.sign({op: 'get', tenant: identity.tenant, subject: identity.subject, projectId, jobId, name, ...(identity.costAdmin === true ? {costAdmin: true} : {})}, ttl);
      return {url: `${origin}/files/${token}`, expiresAt};
    }, true),
];
