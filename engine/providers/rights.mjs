// Provenance for everything a provider makes or hands over. Generated media is always labelled as AI-generated.
// Terms are recorded as allowing a use only when the person says so after reading them; otherwise the rights
// stay unverified and the export lists them that way.
import {createHash} from 'node:crypto';

export const termsFrom = (value) => {
  const said = new Set(String(value ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (!said.size) return null;
  return {commercial: said.has('commercial'), modify: said.has('modify'), redistribute: said.has('redistribute'), attributionRequired: said.has('attribution')};
};

export const generatedRights = ({provider, model, input, type, terms, termsUrl, now}) => ({
  status: terms ? 'licensed' : 'unverified',
  ...(terms ? {license: 'CUSTOM', terms, evidence: {url: termsUrl, checkedAt: now, method: 'declared by the person in their configuration'}} : {}),
  type, provider, creator: `${provider}${model ? ` (${model})` : ''}`, title: `AI-generated ${type}`, sourcePage: termsUrl,
  aiGenerated: true, ...(model ? {model} : {}), generatedAt: now,
  // Enough to recognise the request again without keeping its text in the record.
  inputSha256: createHash('sha256').update(String(input)).digest('hex'),
  limitations: ['AI-generated: label it where a platform or the law requires'], modifications: [],
});
