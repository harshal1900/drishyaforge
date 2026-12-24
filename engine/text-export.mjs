// The text a revision can be exported as, for the command line and MCP: the same files the REST route serves.
import {creditsFor, creditsText} from './assets/rights.mjs';
import {layoutNarration} from './narration-layout.mjs';
import {EngineError} from './schema.mjs';
import {captionCues, toSrt, toTranscriptText, toVtt} from './timing.mjs';

const CUES = {'captions.srt': toSrt, 'captions.vtt': toVtt, 'transcript.txt': toTranscriptText};
export const TEXT_EXPORTS = [...Object.keys(CUES), 'credits.txt', 'manifest.json'];

/** Cues timed as the video is rendered: scenes stretch to fit the lines as recorded. */
export const exportCues = (doc) => captionCues(layoutNarration(doc).doc);

/** `project` is what getProject answers. The manifest names no file locations. */
export const textExport = (project, file) => {
  if (!TEXT_EXPORTS.includes(file)) throw new EngineError('BAD_REQUEST', `choose one of: ${TEXT_EXPORTS.join(', ')}`);
  if (file === 'credits.txt') return creditsText(creditsFor(project.doc));
  if (file === 'manifest.json') {
    const {id: projectId, name, revision, hash, schemaVersion, approvals, doc} = project;
    return JSON.stringify({projectId, name, revision, hash, schemaVersion, approvals, document: {...doc, assets: doc.assets.map(({file: _, ...asset}) => asset)}}, null, 2) + '\n';
  }
  const cues = exportCues(project.doc);
  if (!cues.length) throw new EngineError('NOT_FOUND', 'this revision has no caption text');
  return CUES[file](cues);
};
