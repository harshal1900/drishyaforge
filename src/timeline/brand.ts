// Brand colours and font laid over the engine's defaults. Document values are untrusted, so both are checked.
import config from '../../config/studio.json';
import type {Doc} from './types.ts';

const COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%]+\))$/i;
const safe = (value: unknown, fallback: string) => (typeof value === 'string' && COLOR.test(value) ? value : fallback);

export const palette = (doc: Doc) => {
  const c = doc.brief.brand?.colors ?? {};
  return {
    primary: safe(c.primary, config.colors.blue), secondary: safe(c.secondary, config.colors.amber),
    background: safe(c.background, config.colors.background), text: safe(c.text, config.colors.text),
  };
};
export type Palette = ReturnType<typeof palette>;
/** A layer colour: a brand colour name or a literal. */
export const pick = (name: string | undefined, colors: Palette, fallback: string) => (name && name in colors ? colors[name as keyof Palette] : safe(name, fallback));

export const BRAND_FONT = 'df-brand';
/** A font asset is loaded under a fixed name; otherwise the brand names an installed family. */
export const fontFamily = (doc: Doc) => {
  const font = doc.brief.brand?.font;
  if (font && doc.assets.some((a) => a.id === font && a.kind === 'font')) return `'${BRAND_FONT}', ${config.typography.body}`;
  return font && /^[\w -]{1,60}$/.test(font) ? `'${font}', ${config.typography.body}` : config.typography.body;
};
