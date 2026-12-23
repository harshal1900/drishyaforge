// One function per template. Each adds scenes through the context made in index.mjs.
const round = (t) => Math.round(t * 1000) / 1000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Time to say or read a line, about 15 characters a second. */
const reading = (text) => round(clamp(text.length / 15 + 0.8, 2.5, 30));
const headline = (line) => line.title ?? (line.text.length <= 70 ? line.text : undefined);

/** The next unused visual, or the one the line names. */
const picker = (c) => {
  const pool = [...c.visuals];
  return (line) => {
    if (line?.assetId) {
      const named = c.doc.assets.find((a) => a.id === line.assetId);
      if (named.kind === 'video' || named.kind === 'image') {
        const i = pool.findIndex((a) => a.id === named.id);
        if (i >= 0) pool.splice(i, 1);
        return named;
      }
    }
    return pool.shift();
  };
};

// A clip keeps its own sound only when the brief says the footage is the voice.
const media = (c, asset, extra = {}) => ({
  id: c.newId('media'), type: asset.kind, assetId: asset.id, ...(asset.kind === 'video' && c.doc.brief.narration?.mode !== 'original' ? {muted: true} : {}), enter: {...c.look.enter}, ...extra,
});
const voiced = (c) => ['tts', 'recorded'].includes(c.doc.brief.narration?.mode);
const push = (c, seconds, focus = {x: 0.5, y: 0.5}) => [{t: 0, scale: 1, ...focus}, {t: round(seconds), scale: c.look.push, ...focus}];
const words = (c, type, text, extra = {}) => ({id: c.newId(type), type, text, enter: {...c.look.textEnter}, ...extra});
const backdrop = (c) => ({id: c.newId('bg'), type: 'color', color: 'background'});

/** The line as speech or caption; a line with its own recording carries it. */
const speech = (c, line, extra = {}) => {
  if (!c.asCaption) return [];
  const recorded = c.doc.assets.find((a) => a.id === line.assetId && a.kind === 'audio');
  return [{id: c.newId('line'), text: line.text, ...(recorded ? {assetId: recorded.id, ...(recorded.duration ? {seconds: recorded.duration} : {})} : {}), ...extra}];
};
const seconds = (c, line) => {
  const recorded = c.doc.assets.find((a) => a.id === line.assetId && a.kind === 'audio');
  return recorded?.duration ? round(recorded.duration + 0.6) : reading(line.text);
};

const endCard = (c, length = 2.6) => {
  const {name, logoAssetId, tagline, cta} = c.brand;
  if (!name && !logoAssetId) c.need('cta', 'give a brand name or logo for the closing card', false);
  if (!cta) c.need('cta', 'no call to action was given, so the closing card has none', false);
  if (!name && !logoAssetId && !tagline && !cta) return;
  c.scene({role: 'cta', title: 'Closing card', duration: length, layers: [backdrop(c), {id: c.newId('end'), type: 'endCard'}], narration: []});
};

const explainer = (c) => {
  const next = picker(c);
  c.lines.forEach((line, i) => {
    const role = line.role ?? (i === 0 ? 'hook' : i === c.lines.length - 1 ? 'payoff' : 'explain');
    const duration = seconds(c, line);
    const isDiagram = !line.assetId && (line.items?.length || /->|→/.test(line.text));
    const asset = isDiagram ? undefined : next(line);
    const layers = [backdrop(c)];
    if (asset) layers.push(media(c, asset, {fit: 'contain', box: {x: 0.08, y: line.title ? 0.24 : 0.1, w: 0.84, h: 0.6}, zoom: push(c, duration)}));
    else if (isDiagram) layers.push({id: c.newId('diagram'), type: 'diagram', ...(line.items ? {items: line.items} : {text: line.text})});
    if (line.title) layers.push(words(c, 'title', line.title, {highlight: line.highlight, box: asset || isDiagram ? {x: 0.08, y: 0.05, w: 0.84, h: 0.14} : undefined}));
    else if (!asset && !isDiagram) {
      if (!c.asCaption) layers.push(words(c, c.look.words, line.text, {highlight: line.highlight}));
      else if (headline(line)) layers.push(words(c, c.look.words, headline(line), {highlight: line.highlight}));
      else c.need(role, `nothing to show for: "${line.text.slice(0, 60)}" (add a picture or a short title)`, false);
    }
    c.scene({role, duration, layers, narration: speech(c, line)});
  });
};

const tutorial = (c) => {
  const next = picker(c);
  let recording, offset = 0;
  if (!c.visuals.length) c.need('demo', 'record the screen or add screenshots; the steps are shown as text only');
  c.lines.forEach((line, i) => {
    const duration = seconds(c, line);
    // A screen recording carries on across steps until a step names another picture.
    let asset = line.assetId || !recording ? next(line) : undefined;
    if (asset?.kind === 'video') { recording = asset; offset = 0; }
    asset ??= recording;
    const layers = [backdrop(c)];
    if (asset) {
      const focus = line.focus ?? undefined;
      layers.push(media(c, asset, {
        fit: 'contain', enter: {type: 'fade'}, ...(asset.kind === 'video' ? {in: round(offset)} : {}),
        ...(focus ? {zoom: [{t: 0, scale: 1, ...focus}, {t: 0.8, scale: 1.6, ...focus}]} : {}),
      }));
      if (asset.kind === 'video') {
        offset += duration;
        if (asset.duration && offset > asset.duration + 0.5) c.warn('RECORDING_SHORT', `step ${i + 1} runs past the end of the recording; its last frame is held`);
      }
      if (line.title) layers.push(words(c, 'lowerThird', line.title));
    } else layers.push(words(c, 'title', headline(line) ?? `Step ${i + 1}`));
    c.scene({role: 'demo', duration, layers, narration: speech(c, line)});
  });
};

const story = (c) => {
  const find = (who) => c.cast.find((m) => m.id === who || m.name.toLowerCase() === String(who).toLowerCase());
  if (!c.cast.length) { c.need('explain', 'add a character to the project cast'); return; }
  // Unnamed lines take turns between the first two of the cast.
  const turns = c.cast.slice(0, 2);
  const who = c.lines.map((line, i) => (line.who && find(line.who)) || turns[i % turns.length]);
  for (const line of c.lines) if (line.who && !find(line.who)) c.warn('UNKNOWN_CHARACTER', `there is no character "${line.who}"; characters are ${c.cast.map((m) => m.name).join(', ')}`);
  const present = c.cast.filter((m) => who.includes(m));
  const width = 0.88 / present.length;
  c.lines.forEach((line, i) => {
    const speaker = who[i];
    const layers = [{id: c.newId('bg'), type: 'color', color: '#1b2547'}, ...present.map((m, n) => ({
      id: c.newId('actor'), type: 'character', character: m.character, ...(m.inCast ? {actorId: m.id} : {}), speaks: m === speaker,
      expression: m === speaker ? line.expression : undefined, pose: m === speaker ? line.pose : 'rest',
      box: present.length > 1 ? {x: round(0.06 + n * width), y: 0.28, w: round(width * 0.9), h: 0.55} : undefined,
      // Side by side in every shape: people talking should not be stacked.
      formats: present.length > 1 ? Object.fromEntries(['portrait', 'vertical'].map((f) => [f, {box: {x: round(0.04 + n * (0.92 / present.length)), y: 0.34, w: round(0.88 / present.length), h: 0.42}}])) : undefined,
    }))];
    if (line.title) layers.push(words(c, 'title', line.title, {box: {x: 0.1, y: 0.07, w: 0.8, h: 0.16}}));
    const said = speech(c, line, {...(speaker.voice ? {voice: speaker.voice} : {}), ...(speaker.inCast ? {speakerId: speaker.id} : {})});
    if (!c.asCaption) layers.push(words(c, 'callout', `${speaker.name}: ${line.text}`.slice(0, 500), {box: {x: 0.1, y: 0.06, w: 0.8, h: 0.2}}));
    c.scene({role: line.role ?? (i === c.lines.length - 1 ? 'payoff' : 'explain'), duration: seconds(c, line), ...(speaker.inCast ? {speakerId: speaker.id} : {}), layers, narration: said});
  });
};

const presentation = (c) => {
  const next = picker(c);
  c.lines.forEach((line, i) => {
    const duration = seconds(c, line);
    const asset = next(line);
    const layers = [backdrop(c)];
    if (asset) {
      layers.push(media(c, asset, {zoom: push(c, duration), colorGrade: c.look.grade}));
      if (line.title) layers.push(words(c, 'lowerThird', line.title));
    } else {
      layers.push(words(c, 'title', line.title ?? (c.asCaption ? headline(line) : line.text) ?? `Part ${i + 1}`, {highlight: line.highlight}));
      c.need('establishing', `section ${i + 1} has no picture; a title card is used`, false);
    }
    c.scene({role: line.role ?? (i === 0 ? 'establishing' : 'explain'), duration, layers, narration: speech(c, line)});
  });
};

const social = (c) => {
  const next = picker(c);
  if (!c.visuals.length) c.need('hero', 'add real pictures or clips of what is offered; none are generated');
  c.lines.forEach((line, i) => {
    const role = line.role ?? (i === 0 ? 'hook' : 'hero');
    const duration = round(clamp(seconds(c, line), 2, 8));
    const asset = next(line);
    const layers = [backdrop(c)];
    if (asset) layers.push(media(c, asset, {zoom: push(c, duration), colorGrade: c.look.grade}));
    else if (c.visuals.length) c.need(role, `shot ${i + 1} has no picture left`, false);
    const text = line.title ?? (line.text.length <= 90 ? line.text : undefined);
    if (text) layers.push(words(c, c.look.words, text, {highlight: line.highlight, box: asset ? {x: 0.07, y: 0.56, w: 0.8, h: 0.2} : undefined}));
    // Text already on screen in full is not repeated as a caption.
    c.scene({role, duration, layers, narration: voiced(c) || text !== line.text ? speech(c, line) : []});
  });
  endCard(c);
};

/** Footage speaks for itself: one scene per clip, with type and inserts placed where the words are said. */
const talkingHead = (c) => {
  const clip = c.assets.find((a) => a.kind === 'video' && a.hasAudio !== false);
  if (!clip) { c.need('presenter', 'add your own footage with sound'); return; }
  if (!(clip.duration > 0)) { c.need('presenter', 'the footage has no known length'); return; }
  c.narrationMode = 'original';
  const duration = round(Math.min(3600, clip.duration));
  const segments = c.doc.transcripts?.[clip.id]?.segments ?? [];
  if (!segments.length) c.warn('NO_TRANSCRIPT', 'without a transcript there are no captions and overlays are spaced evenly');
  const inserts = c.visuals.filter((a) => a.id !== clip.id);
  const punches = c.look.punch ? segments.flatMap((s, i) => {
    const t = round(clamp(s.start, 0, duration));
    const before = i % 2 ? 1.14 : 1, after = i % 2 ? 1 : 1.14;
    return i ? [{t: Math.max(0, round(t - 0.01)), scale: before, y: 0.35}, {t, scale: after, y: 0.35}] : [{t: 0, scale: 1, y: 0.35}];
  }) : [];
  const layers = [{id: c.newId('media'), type: 'video', assetId: clip.id, ...(punches.length ? {zoom: punches} : {})}];
  if (c.brand.name && duration > 1) layers.push(words(c, 'lowerThird', c.brand.name, {at: 0.5, duration: round(Math.min(3, duration - 0.5)), exit: {type: 'fade'}}));
  const bare = (t) => t.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, '');
  const total = Math.max(c.lines.length, inserts.length);
  const timeOf = (i, phrase) => {
    const said = phrase && segments.find((s) => bare(s.text).includes(bare(phrase)));
    return round(clamp(said ? said.start : (duration * (i + 0.5)) / total, 0, Math.max(0, duration - 1)));
  };
  c.lines.forEach((line, i) => {
    const at = timeOf(i, line.highlight?.[0] ?? line.text);
    layers.push(words(c, c.look.words === 'kinetic' ? 'kinetic' : 'callout', line.title ?? line.text, {
      highlight: line.highlight, at, duration: round(Math.min(2.8, duration - at)), exit: {type: 'fade'},
      box: {x: 0.08, y: 0.56, w: 0.8, h: 0.22},
    }));
  });
  inserts.forEach((asset, i) => {
    const at = timeOf(i, c.lines[i]?.highlight?.[0]);
    const length = round(Math.min(3, duration - at, asset.duration ?? 3));
    layers.push(media(c, asset, {at, duration: length, box: {x: 0.56, y: 0.08, w: 0.38, h: 0.32}, mask: 'rounded', exit: {type: 'fade'}}));
  });
  c.scene({role: 'explain', title: clip.name, duration, layers, narration: []});
  if (c.brand.cta) endCard(c);
};

const shot = (c, role, asset, length, line, extra = {}) => {
  const duration = round(asset.kind === 'video' && asset.duration ? Math.max(0.5, Math.min(length, asset.duration)) : length);
  const layers = [media(c, asset, {zoom: push(c, duration), colorGrade: c.look.grade, ...extra})];
  if (role === 'action' && c.look.particles) layers.push({id: c.newId('specks'), type: 'particles', variant: 'fall', count: 26, color: '#ffd9a0', opacity: 0.6});
  const text = line ? line.title ?? (line.text.length <= 60 ? line.text : undefined) : undefined;
  if (text) layers.push(words(c, 'title', text, {highlight: line.highlight, box: {x: 0.08, y: 0.62, w: 0.8, h: 0.14}}));
  else if (line && !c.asCaption) c.warn('TEXT_TOO_LONG', `"${line.text.slice(0, 40)}…" is too long for a short shot; give it a title`);
  c.scene({role, duration, layers, narration: line && (voiced(c) || text === undefined) ? speech(c, line) : []});
};

const AD_ROLES = ['hook', 'detail', 'action', 'detail', 'hero', 'reveal'];
/** Quick rhythm, close shots, about ten seconds with the closing card. */
const productAd = (c) => {
  if (!c.visuals.length) { c.need('detail', 'add close shots of the real food or product; none are generated'); return endCard(c, 2.4); }
  if (c.visuals.length < 3) c.need('detail', 'three or more different shots make a better ad', false);
  const next = picker(c);
  const count = Math.min(8, Math.max(c.visuals.length, c.lines.length));
  for (let i = 0; i < count; i++) {
    const line = c.lines[i];
    const asset = next(line);
    if (!asset) { c.need(AD_ROLES[i % AD_ROLES.length], `no picture for "${line.text.slice(0, 40)}"`, false); continue; }
    shot(c, line?.role ?? (i === 0 ? 'hook' : AD_ROLES[i % AD_ROLES.length]), asset, i === 0 ? 1.6 : 1.3, line);
  }
  endCard(c, 2.4);
};

const SHOT_LIST = [['establishing', 3.5], ['action', 2.5], ['hero', 3], ['detail', 2], ['lifestyle', 3], ['hero', 2.5], ['reveal', 3]];
/** A shot list filled from what was supplied: by the role a line names, else in the order given. */
const commercial = (c) => {
  const lines = [...c.lines];
  const next = picker(c);
  const filled = new Set();
  for (const [role, length] of SHOT_LIST) {
    const at = lines.findIndex((l) => l.role === role);
    const line = at >= 0 ? lines.splice(at, 1)[0] : lines[0] && !lines[0].role ? lines.shift() : undefined;
    const asset = next(line);
    // The ad needs a setting and at least one look at the product; further shots are welcome, not essential.
    if (!asset) { c.need(role, `supply a ${role} shot; it is left out rather than faked`, ['establishing', 'hero'].includes(role) && !filled.has(role)); continue; }
    filled.add(role);
    shot(c, role, asset, length, line, role === 'establishing' ? {enter: {type: 'fade', seconds: 1}} : {});
  }
  if (lines.length) c.warn('LINES_UNUSED', `${lines.length} script line(s) did not fit the shot list`);
  endCard(c, 3);
};

export const BUILDERS = {
  'educational-explainer': explainer, 'technical-tutorial': tutorial, 'character-story': story, 'presentation-documentary': presentation,
  'social-marketing': social, 'creator-talking-head': talkingHead, 'vertical-product-ad': productAd, 'cinematic-commercial': commercial,
};
