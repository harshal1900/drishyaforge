// Which scenes exist, what shapes they fit and which genres use them. To add a scene: add it here and in Episode.tsx.
export const allFormats = ['landscape', 'portrait', 'vertical', 'square'];
const wide = ['landscape', 'portrait'];

export const sceneTypes: Record<string, {formats: string[]; about: string}> = {
  story: {formats: wide, about: 'timed headlines, lists, comparisons, maps, pictures and code'},
  hook: {formats: wide, about: 'opening problem'},
  exchange: {formats: wide, about: 'request and reply'},
  compare: {formats: wide, about: 'two sides'},
  code: {formats: wide, about: 'code walkthrough'},
  architecture: {formats: wide, about: 'parts and messages'},
  appdemo: {formats: wide, about: 'captured screens of an app'},
  recording: {formats: wide, about: 'a screen recording'},
  finale: {formats: wide, about: 'closing reveal'},
  closing: {formats: wide, about: 'headline and takeaway'},
  dialogue: {formats: allFormats, about: 'drawn characters speaking'},
};

export const genres: Record<string, string[]> = {
  tutorial: ['story', 'code', 'appdemo', 'recording', 'compare', 'closing'],
  explainer: ['story', 'hook', 'exchange', 'compare', 'architecture', 'finale', 'closing'],
  'product-demo': ['appdemo', 'recording', 'story', 'closing'],
  presentation: ['story', 'compare', 'architecture', 'closing'],
  documentary: ['story', 'closing'],
  'character-story': ['dialogue', 'closing'],
  // Cinematic and vertical ads are templates of the project engine (engine/templates); these cover episode files.
  marketing: ['story', 'appdemo', 'recording', 'closing'],
  creator: ['story', 'recording', 'closing'],
};

/** Reasons why these scenes cannot be rendered in these shapes. */
export const sceneProblems = (templates: string[], formats: string[]) => templates.flatMap((t) => {
  const known = sceneTypes[t];
  if (!known) return [`unknown template "${t}" (${Object.keys(sceneTypes).join(', ')})`];
  return formats.filter((f) => !known.formats.includes(f)).map((f) => `template "${t}" does not support the ${f} shape`);
});
