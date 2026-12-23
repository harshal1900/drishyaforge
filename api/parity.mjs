// The capability registry: every engine capability and where a client can reach it. test/parity.test.mjs checks it
// against the CLI, the REST routes and the MCP tools, so a new entry point cannot appear without being recorded
// here, and a missing one needs a stated reason. Change REGISTRY_VERSION when a name is removed or changes meaning.
// The portable skill and the plugins add no operations of their own: they drive the CLI or MCP.
export const REGISTRY_VERSION = 1;

const APPROVAL = 'approval is a person\'s act; agents have no way to do it';
const GAP = 'not wired yet';
const row = (id, {cli = [], rest = [], mcp = [], why = {}}) => ({id, cli, rest, mcp, why});

export const CAPABILITIES = [
  row('capabilities', {cli: ['capabilities'], rest: ['GET capabilities'], mcp: ['capabilities']}),
  row('session', {rest: ['GET session'], why: {cli: 'a browser sign-in detail', mcp: 'same'}}),
  row('project.create', {cli: ['create'], rest: ['POST projects'], mcp: ['project_create']}),
  row('project.list', {cli: ['list'], rest: ['GET projects'], mcp: ['project_list']}),
  row('project.read', {cli: ['get'], rest: ['GET projects/:id', 'GET projects/:id/revisions/:n'], mcp: ['project_get']}),
  row('project.rename-archive', {cli: ['rename', 'archive'], rest: ['PATCH projects/:id'], why: {mcp: 'left to the person, so an agent cannot hide work'}}),
  row('project.duplicate', {cli: ['duplicate'], rest: ['POST projects/:id/duplicate'], mcp: ['project_duplicate']}),
  row('revision.list', {cli: ['revisions'], rest: ['GET projects/:id/revisions'], mcp: ['revision_list']}),
  row('revision.restore', {cli: ['restore'], rest: ['POST projects/:id/restore'], mcp: ['revision_restore']}),
  row('edit.propose', {cli: ['propose'], rest: ['POST projects/:id/propose'], mcp: ['edit_propose']}),
  row('edit.apply', {cli: ['apply'], rest: ['POST projects/:id/edits'], mcp: ['edit_apply']}),
  row('asset.import', {cli: ['import'], rest: ['POST projects/:id/assets'], mcp: ['asset_import', 'upload_url_create']}),
  row('asset.rights-set', {rest: ['PATCH projects/:id/assets/:id'], why: {cli: GAP, mcp: 'rights are declared by the person, not rewritten by an agent'}}),
  row('asset.rights-check', {mcp: ['asset_rights_check'], why: {cli: GAP, rest: 'project reads already carry rights warnings'}}),
  row('asset.search', {mcp: ['asset_search'], why: {cli: GAP, rest: GAP}}),
  row('asset.derive', {rest: ['POST projects/:id/assets/:id/derive'], mcp: ['asset_derive'], why: {cli: GAP}}),
  row('asset.content', {rest: ['GET projects/:id/assets/:id/content'], why: {cli: 'the file is already on disk', mcp: 'same'}}),
  row('asset.waveform', {rest: ['GET projects/:id/assets/:id/waveform'], mcp: ['waveform_get'], why: {cli: GAP}}),
  row('layout', {rest: ['GET projects/:id/layout'], mcp: ['layout_get'], why: {cli: GAP}}),
  row('transcript.import', {cli: ['transcript'], rest: ['POST projects/:id/transcript'], mcp: ['transcript_propose']}),
  row('transcript.cuts', {cli: ['cuts'], rest: ['POST projects/:id/cuts'], mcp: ['cuts_propose']}),
  row('transcribe', {cli: ['transcribe'], rest: ['POST projects/:id/transcribe', 'POST projects/:id/transcribe/estimate'], why: {mcp: GAP}}),
  row('template.list', {cli: ['templates'], rest: ['GET templates'], mcp: ['template_list']}),
  row('template.build', {cli: ['template'], rest: ['POST projects/:id/template'], mcp: ['template_propose']}),
  row('plan', {cli: ['plan'], rest: ['POST projects/:id/plan'], mcp: ['plan_request']}),
  row('model.routing', {cli: ['route', 'models'], why: {rest: 'operator configuration', mcp: 'same'}}),
  row('provider.status', {cli: ['providers'], rest: ['GET providers', 'GET projects/:id/providers'], mcp: ['provider_status']}),
  row('media.search', {cli: ['search'], rest: ['POST projects/:id/media/search'], mcp: ['media_search']}),
  row('media.thumbnail', {rest: ['GET projects/:id/media/thumbnail'], why: {cli: 'a picture for a user interface', mcp: 'same'}}),
  row('media.add', {cli: ['add'], rest: ['POST projects/:id/media'], mcp: ['media_add']}),
  row('media.estimate', {cli: ['estimate'], rest: ['POST projects/:id/generate/estimate'], mcp: ['media_estimate']}),
  row('media.generate', {cli: ['generate'], rest: ['POST projects/:id/generate'], mcp: ['media_generate']}),
  row('media.job', {cli: ['generation'], rest: ['POST projects/:id/generate/jobs/:id'], mcp: ['media_job']}),
  row('storyboard.read', {cli: ['storyboard'], rest: ['GET projects/:id/storyboard'], mcp: ['storyboard_get']}),
  row('storyboard.plan', {cli: ['storyboardPlan'], rest: ['POST projects/:id/storyboard'], mcp: ['storyboard_propose']}),
  row('storyboard.approve', {cli: ['storyboardApprove'], rest: ['POST projects/:id/storyboard/approvals'], why: {mcp: APPROVAL}}),
  row('research.check', {cli: ['research'], rest: ['POST projects/:id/research'], mcp: ['research_check']}),
  row('broll.plan', {cli: ['broll'], rest: ['POST projects/:id/broll'], mcp: ['broll_plan']}),
  row('revision.propose', {cli: ['revise'], rest: ['POST projects/:id/revise'], mcp: ['revision_propose']}),
  row('variant.plan', {cli: ['variant'], rest: ['POST projects/:id/variants'], mcp: ['variant_propose']}),
  row('footage.review', {cli: ['review'], rest: ['POST projects/:id/review'], mcp: ['footage_review']}),
  row('footage.analyse', {cli: ['footage'], rest: ['GET projects/:id/assets/:id/footage'], mcp: ['footage_analyse']}),
  row('intake.slides', {cli: ['slides'], rest: ['POST projects/:id/slides'], mcp: ['slides_read', 'slides_propose']}),
  row('intake.capture-plan', {cli: ['capture'], rest: ['POST capture'], mcp: ['capture_plan']}),
  row('intake.capture-scenes', {cli: ['captureScenes'], rest: ['POST projects/:id/capture'], mcp: ['capture_propose']}),
  row('render.start', {cli: ['render'], rest: ['POST projects/:id/jobs'], mcp: ['render_start']}),
  row('render.status', {cli: ['jobs', 'job'], rest: ['GET projects/:id/jobs'], mcp: ['job_list', 'job_status']}),
  row('render.cancel', {cli: ['cancel'], rest: ['POST projects/:id/jobs/:id/cancel'], mcp: ['job_cancel']}),
  row('render.retry', {rest: ['POST projects/:id/jobs/:id/retry'], mcp: ['job_retry'], why: {cli: 'run render again'}}),
  row('artifact.read', {rest: ['GET projects/:id/jobs/:id/files/:id'], mcp: ['export_list', 'download_url_create'], why: {cli: 'the files are already on disk'}}),
  row('text.export', {rest: ['GET projects/:id/export/:file'], why: {cli: GAP, mcp: GAP}}),
  row('approve', {cli: ['approve'], rest: ['POST projects/:id/approvals'], why: {mcp: APPROVAL}}),
];
