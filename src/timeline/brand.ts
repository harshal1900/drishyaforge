// Brand colours and font laid over the engine's defaults. Document values are untrusted, so both are checked.
import config from '../../config/studio.json' with {type: 'json'};
import type {Doc} from './types.ts';
// @ts-ignore plain JavaScript module shared with Node
import {fontStack, withScripts} from '../../engine/style.mjs';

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

/** The CSS family of a catalog font id, or undefined to keep the inherited one. */
export const family = (id: string | undefined): string | undefined => (id && fontStack(id) ? withScripts(fontStack(id)) : undefined);

export const BRAND_FONT = 'df-brand';
/** A font asset is loaded under a fixed name; otherwise the brand names an installed family. The person's font comes first. */
export const fontFamily = (doc: Doc): string => {
  const font = doc.brief.brand?.font;
  const body = withScripts(config.typography.body);
  if (font && doc.assets.some((a) => a.id === font && a.kind === 'font')) return `'${BRAND_FONT}', ${body}`;
  return font && /^[\w -]{1,60}$/.test(font) ? `'${font}', ${body}` : body;
};
