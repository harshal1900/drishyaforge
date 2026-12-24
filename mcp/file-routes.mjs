// The signed download and upload links of remote mode: GET /files/<token> and PUT /uploads/<token>. No bearer token
// is used here; the link itself says which tenant, which file and until when.
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import path from 'node:path';
import {confined, drain, sendFile, sendJson, sendText, streamToFile, uploadName} from '../api/http.mjs';
import {tempPrefix} from '../engine/owner.mjs';
import {redactCosts, sentAsIs} from '../engine/costs.mjs';
import {EngineError} from '../engine/schema.mjs';

const MAX_UPLOADS_PER_TENANT = 2;

/** `signer` from api/signed.mjs; `engineFor(tenant)` is the same tenant engine the tools use. */
export const fileRoutes = ({signer, engineFor, audit = () => {}}) => {
  const uploading = new Map();
  const routes = async ({req, res, pathname, refuse}) => {
    const match = /^\/(files|uploads)\/([\w.-]{1,4096})$/.exec(pathname);
    if (!match) return false;
    const download = match[1] === 'files';
    if (!(download ? ['GET', 'HEAD'] : ['PUT']).includes(req.method)) { await refuse(req, res, 405, 'METHOD_NOT_ALLOWED', 'method not allowed'); return true; }
    const claims = signer.verify(match[2], download ? 'get' : 'put');
    if (!claims) { await refuse(req, res, 403, 'FORBIDDEN', 'the link is not valid or has expired'); return true; }
    const {tenant, subject, projectId} = claims;
    const action = download ? 'file_download' : 'file_upload';
    try {
      const engine = await engineFor(tenant);
      if (download) {
        const target = confined(engine.projectDir(projectId), engine.artifactPath(projectId, claims.jobId, claims.name));
        audit({action, outcome: 'ok', tenant, subject, projectId, jobId: claims.jobId, bytes: target.size});
        if (claims.costAdmin !== true && claims.name.endsWith('.json')) {
          sendText(res, 'application/json', JSON.stringify(redactCosts(JSON.parse(await readFile(target.file, 'utf8'))), null, 2) + '\n', path.basename(target.file));
        } else if (claims.costAdmin === true || sentAsIs(claims.name)) await sendFile(req, res, target, {download: true});
        else await refuse(req, res, 404, 'NOT_FOUND', 'not found');
        return true;
      }
      const running = uploading.get(tenant) ?? 0;
      if (running >= MAX_UPLOADS_PER_TENANT) { await refuse(req, res, 429, 'BUSY', 'too many uploads at once'); return true; }
      if (Number(req.headers['content-length']) > claims.maxBytes) { await refuse(req, res, 413, 'PAYLOAD_TOO_LARGE', `this link allows ${claims.maxBytes} bytes`); return true; }
      if (!signer.spend(claims)) { await refuse(req, res, 403, 'FORBIDDEN', 'the link was already used'); return true; }
      uploading.set(tenant, running + 1);
      let folder;
      try {
        folder = await mkdtemp(tempPrefix('remote'));
        const file = path.join(folder, uploadName(claims.name));
        const bytes = await streamToFile(req, file, claims.maxBytes, {hold: (bytes) => engine.holdRoom?.(projectId, {bytes})});
        const {asset, project, reused} = await engine.importAsset(projectId, file, {rights: {...claims.rights, declaredBy: 'agent'}, origin: 'uploaded', maxBytes: claims.maxBytes});
        audit({action, outcome: 'ok', tenant, subject, projectId, bytes});
        const {file: _, ...shown} = asset;
        sendJson(res, 200, redactCosts({asset: shown, revision: project.revision, reused}));
      } finally {
        uploading.set(tenant, uploading.get(tenant) - 1);
        if (folder) await rm(folder, {recursive: true, force: true});
      }
    } catch (error) {
      const known = error instanceof EngineError;
      if (!known) console.error(error.message);
      audit({action, outcome: 'error', reason: known ? error.code : 'INTERNAL', tenant, subject, projectId});
      if (res.headersSent || res.destroyed) res.destroy();
      else {
        if (!(await drain(req))) res.setHeader('Connection', 'close');
        const status = !known ? 500 : error.code === 'NOT_FOUND' ? 404 : error.code === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        sendJson(res, status, {error: {code: known ? error.code : 'INTERNAL', message: status === 404 ? 'not found' : 'the file was not accepted'}});
      }
    }
    return true;
  };
  // These routes filter what they send themselves, by the link's own claim; any other handler is filtered for it.
  return Object.assign(routes, {filtersCosts: true});
};
