// The review pages. Plain forms and no scripts, so they work on a phone-sized screen and have little to attack.
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);

const CSS = `*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f6f6f4;color:#1c1c1a}
main{max-width:720px;margin:auto;padding:16px}h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:0}
section{background:#fff;border:1px solid #ddd;border-radius:10px;padding:14px;margin:14px 0}
.banner{background:#7a4b00;color:#fff;padding:8px 16px;font-size:.9rem}.warn{border-color:#b3261e;background:#fdeceb}
label{display:block;margin:10px 0 2px;font-weight:600}input[type=text],input[type=password],input[type=datetime-local],textarea,select{width:100%;padding:8px;font:inherit;border:1px solid #bbb;border-radius:6px;background:#fff}
.inline{display:inline-block;font-weight:400;margin-right:14px}textarea{min-height:110px}video{width:100%;max-height:70vh;background:#000;border-radius:6px}img{max-width:100%;border-radius:6px}
button{font:inherit;padding:10px 16px;margin:8px 8px 0 0;border-radius:8px;border:1px solid #555;background:#fff;cursor:pointer;min-height:44px}
button.go{background:#175e37;border-color:#175e37;color:#fff}button.stop{border-color:#b3261e;color:#b3261e}
code{font-size:.85em;word-break:break-all}.muted{color:#666;font-size:.9rem}table{width:100%;border-collapse:collapse;font-size:.85rem}td{border-top:1px solid #eee;padding:4px;vertical-align:top;word-break:break-word}`;

export const MOCK_BANNER = 'MOCK MODE: nothing is sent to YouTube, LinkedIn or email.';
export const LIVE_BANNER = 'LIVE, FIRST-UPLOAD MODE: approving allows one PRIVATE YouTube upload. Captions and comments are not sent.';
export const layout = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><div class="banner">${MOCK_BANNER}</div><main>${body}</main></body></html>`;

const hidden = (csrf, version) => `<input type="hidden" name="csrf" value="${esc(csrf)}">${version ? `<input type="hidden" name="version" value="${esc(version)}">` : ''}`;
const form = (action, csrf, inner, version) => `<form method="post" action="${esc(action)}">${hidden(csrf, version)}${inner}</form>`;
const button = (label, cls = '') => `<button class="${cls}">${esc(label)}</button>`;

export const loginPage = (next, message = '') => layout('Sign in', `<h1>Sign in</h1>${message ? `<section class="warn">${esc(message)}</section>` : ''}
<section><form method="post" action="/login"><input type="hidden" name="next" value="${esc(next)}"><label for="p">Passphrase</label><input id="p" type="password" name="passphrase" autocomplete="current-password" required>${button('Sign in', 'go')}</form></section>`);

export const listPage = ({episodes, paused, csrf, auditOk}) => layout('Episodes', `<h1>Episodes</h1>
${paused ? '<section class="warn"><b>Publishing is paused.</b> Videos already scheduled on a platform are not held by this pause; open the episode and cancel it.</section>' : ''}
${auditOk ? '' : '<section class="warn"><b>The audit log has been altered.</b></section>'}
<section>${episodes.length ? episodes.map((e) => `<p><a href="/e/${esc(e.id)}">${esc(e.id)}</a> <span class="muted">${esc(e.status.replace(/_/g, ' '))}</span></p>`).join('') : 'Nothing submitted yet.'}</section>
${form(paused ? '/resume' : '/pause', csrf, button(paused ? 'Resume publishing' : 'Pause all publishing', 'stop'))}
${form('/logout', csrf, button('Sign out'))}`);

const local = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const field = (label, name, value, tag = 'input') => `<label for="${name}">${label}</label>${tag === 'area' ? `<textarea id="${name}" name="${name}">\n${esc(value)}</textarea>` : `<input type="${tag === 'input' ? 'text' : tag}" id="${name}" name="${name}" value="${esc(value)}">`}`;
const select = (label, name, value, options) => `<label for="${name}">${label}</label><select id="${name}" name="${name}">${options.map(([v, t]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;

const QUESTIONS = {madeForKids: 'Is this made for children?', syntheticMedia: 'Does it show realistic altered or synthetic content?', paidPromotion: 'Does it include paid promotion?'};

const editForm = (id, version, manifest, csrf, zone) => {
  const {youtube: y, linkedin: l} = manifest.platforms;
  const videos = Object.entries(manifest.assets.videos).filter(([, v]) => v).map(([k]) => [k, k]);
  const thumbs = [['', 'none'], ...manifest.assets.thumbnails.map((t) => [t, t.split('/').pop()])];
  const common = (p, c) => `<label class="inline"><input type="checkbox" name="${p}.enabled"${c.enabled ? ' checked' : ''}> Publish here</label>
${select('Video', `${p}.video`, c.video, videos)}${select('Thumbnail', `${p}.thumbnail`, c.thumbnail ?? '', thumbs)}${field(`Schedule (this computer's time, ${esc(zone)}; empty means on approval)`, `${p}.scheduleAt`, local(c.scheduleAt), 'datetime-local')}`;
  return form(`/e/${id}/edit`, csrf, `
<section><h2>Disclosures (required)</h2>${Object.entries(QUESTIONS).map(([key, q]) => `<p>${q}<br>${['yes', 'no'].map((v) => `<label class="inline"><input type="radio" name="d.${key}" value="${v}"${manifest.disclosures[key] === (v === 'yes') ? ' checked' : ''}> ${v}</label>`).join('')}</p>`).join('')}</section>
<section><h2>YouTube</h2>${common('youtube', y)}${select('Visibility', 'youtube.visibility', y.visibility, [['private', 'private'], ['unlisted', 'unlisted'], ['public', 'public']])}
${field('Title', 'youtube.title', y.title)}${field('Description', 'youtube.description', y.description, 'area')}${field('Tags, separated by commas', 'youtube.tags', y.tags.join(', '))}${field('First comment', 'youtube.comment', y.comment, 'area')}</section>
<section><h2>LinkedIn (you post it yourself)</h2>${common('linkedin', l)}${field('Post', 'linkedin.text', l.text, 'area')}${field('First comment', 'linkedin.comment', l.comment, 'area')}</section>
${button('Save changes (needs approval again)')}`, version);
};

const HANDOFF = {post_video: 'I posted the video', add_thumbnail: 'I added the thumbnail', add_captions: 'I added the captions', add_first_comment: 'I added the first comment', pin_comment: 'I pinned the comment'};

const jobSection = (id, job, manifest, csrf, asset, now) => {
  const c = manifest.platforms[job.platform];
  const open = job.steps.filter((s) => s.manual && s.status === 'todo');
  const act = (action, label, extra = '', cls = '') => form(`/e/${id}/${action}`, csrf, `<input type="hidden" name="platform" value="${job.platform}">${extra}${button(label, cls)}`);
  return `<section${['failed', 'outcome_unknown', 'blocked', 'needs_reconnect', 'cancel_failed'].includes(job.state) ? ' class="warn"' : ''}><h2>${job.platform}: ${esc(job.state.replace(/_/g, ' '))}</h2>
${job.error ? `<p>${esc(job.error)}</p>` : ''}${job.data.publishAt > now ? `<p><b>Scheduled (or possibly scheduled) on ${job.platform} for ${esc(new Date(job.data.publishAt).toLocaleString())}.</b> Use "Cancel publishing" to stop it.</p>` : ''}
<p class="muted">${job.steps.map((s) => `${esc(s.name)}: ${esc(s.status.replace('_', ' '))}`).join(' · ')}</p>
${job.state === 'manual_pending' && open.length ? `${job.platform === 'linkedin' ? `${c.scheduleAt ? `<p><b>Planned time:</b> ${esc(new Date(c.scheduleAt).toLocaleString())} (use LinkedIn's own scheduler).</p>` : ''}
<label>Post text</label><textarea readonly>\n${esc(c.text)}</textarea><label>First comment</label><textarea readonly>\n${esc(c.comment)}</textarea>
<p>${asset(manifest.assets.videos[c.video], 'Download video')} · ${asset(c.thumbnail, 'Download thumbnail')} · ${asset(manifest.assets.subtitles?.[c.video], 'Download captions')}</p>` : ''}
${open.map((s) => act('tick', HANDOFF[s.name] ?? s.name, `<input type="hidden" name="step" value="${s.name}">`)).join('')}` : ''}
${job.state === 'outcome_unknown' ? `<p>Look at ${job.platform} first, then say what you found.</p>${act('resolve', 'It is there', `<input type="hidden" name="happened" value="yes">${job.steps.some((s) => s.name === 'upload' && s.status === 'sending') ? '<label>Video id on the platform</label><input type="text" name="externalId" required>' : ''}`)}${act('resolve', 'It is not there: send again', '<input type="hidden" name="happened" value="no">', 'stop')}` : ''}
${['failed', 'needs_reconnect'].includes(job.state) ? act('retry', job.state === 'needs_reconnect' ? 'I reconnected: try again' : 'Try again') : ''}</section>`;
};

export const episodePage = ({id, status, version, manifest, current, approval, jobs, csrf, audit, stale, plan, now, note, message, zone, paused}) => {
  const url = (file) => `/asset/${id}/${version}?f=${encodeURIComponent(file)}`;
  const asset = (file, label) => (file ? `<a href="${esc(url(file))}">${label}</a>` : `<span class="muted">no file for "${label.replace('Download ', '')}"</span>`);
  const canApprove = !stale && (status === 'awaiting_approval' || status === 'approval_expired');
  return layout(manifest.title, `<p><a href="/">All episodes</a></p><h1>${esc(manifest.title)}</h1>
<p><b>${esc(status.replace(/_/g, ' '))}</b> · version <code>${esc(version.slice(0, 12))}</code></p>
${paused ? '<section class="warn"><b>Publishing is paused.</b> Do not post anything by hand until you resume.</section>' : ''}
${message ? `<section class="warn">${esc(message)}</section>` : ''}${note ? `<section>${esc(note)}</section>` : ''}
${stale ? `<section class="warn">The files changed after this version was submitted. It cannot be approved.${form(`/e/${id}/refresh`, csrf, button('Load the new version'))}</section>` : ''}
${Object.entries(manifest.assets.videos).filter(([, f]) => f).map(([k, f]) => `<section><h2>${esc(k)} video</h2><video controls preload="metadata" src="${esc(url(f))}"></video><p>${asset(manifest.assets.subtitles?.[k], 'Subtitles')}</p></section>`).join('')}
<section><h2>Thumbnails</h2>${manifest.assets.thumbnails.map((t) => `<p><img alt="${esc(t)}" src="${esc(url(t))}"><br><span class="muted">${esc(t.split('/').pop())}</span></p>`).join('') || 'None.'}</section>
<section><h2>Sources</h2>${current.references.map((r) => `<p><a href="${/^https?:\/\//.test(r.url) ? esc(r.url) : '#'}" rel="noreferrer noopener" target="_blank">${esc(r.title)}</a></p>`).join('') || 'None recorded.'}</section>
${jobs.map((j) => jobSection(id, j, manifest, csrf, asset, now)).join('')}
${editForm(id, version, current, csrf, zone)}
<section><h2>What would happen</h2>${plan.map((l) => `<p class="muted">${esc(l)}</p>`).join('')}</section>
${canApprove ? `<section><h2>Approve this exact version</h2>${form(`/e/${id}/approve`, csrf, `${Object.entries(manifest.platforms).filter(([, c]) => c.enabled).map(([p]) => `<label class="inline"><input type="checkbox" name="platform" value="${p}" checked> ${p}</label>`).join('')}<br>${button('Approve', 'go')}`, version)}
${form(`/e/${id}/revise`, csrf, `${field('What should change?', 'note', '')}${button('Request changes')}`)}${form(`/e/${id}/reject`, csrf, button('Reject', 'stop'))}</section>` : ''}
${approval ? `<section><p>Approved ${esc(new Date(approval.at).toLocaleString())} by ${esc(approval.actor)}.</p>${form(`/e/${id}/cancel`, csrf, button('Cancel publishing', 'stop'))}</section>` : jobs.some((j) => j.data.publishAt > now || j.state === 'running') ? `<section class="warn">${form(`/e/${id}/cancel`, csrf, button('Cancel publishing', 'stop'))}</section>` : ''}
<section><h2>History</h2><table>${audit.map((a) => `<tr><td>${esc(new Date(a.at).toLocaleString())}</td><td>${esc(a.actor)}</td><td>${esc(a.action.replace(/_/g, ' '))} ${esc(a.detail)}</td></tr>`).join('')}</table></section>`);
};
