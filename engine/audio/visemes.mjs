// Mouth shapes from the letters of Hindi (Devanagari) and Gujarati words. Their spelling is close to their
// sound: each syllable gives the closing consonant and the vowel, including the unwritten "a" both languages
// drop at the end of a word. Still a guess from spelling, so cues made this way are marked approximate.

// Offsets within the Devanagari block; the Gujarati block lays the same letters out 0x180 higher.
const VOWELS = {0x05: 'aa', 0x06: 'aa', 0x07: 'ih', 0x08: 'ee', 0x09: 'oo', 0x0a: 'oo', 0x0b: 'ih', 0x0d: 'ee', 0x0f: 'ee', 0x10: 'ee', 0x11: 'oh', 0x13: 'oh', 0x14: 'oh'};
const SIGNS = {0x3e: 'aa', 0x3f: 'ih', 0x40: 'ee', 0x41: 'oo', 0x42: 'oo', 0x43: 'ih', 0x45: 'ee', 0x47: 'ee', 0x48: 'ee', 0x49: 'oh', 0x4b: 'oh', 0x4c: 'oh'};
const VIRAMA = 0x4d, NUKTA = 0x3c, ANUSVARA = 0x02;
const consonant = (c) => {
  if (c >= 0x15 && c <= 0x19) return 'ih'; // velar: the lips do nothing of their own
  if (c >= 0x1a && c <= 0x1e) return 'ch';
  if (c >= 0x1f && c <= 0x23) return 'ih';
  if (c >= 0x24 && c <= 0x27) return 'th'; // dental
  if (c >= 0x2a && c <= 0x2d) return 'pp';
  return {0x28: 'ih', 0x2e: 'mm', 0x2f: 'ee', 0x30: 'ih', 0x32: 'ih', 0x33: 'ih', 0x35: 'ff', 0x36: 'ch', 0x37: 'ch', 0x38: 'ss', 0x39: 'aa'}[c] ?? null;
};
const offset = (ch) => {
  const code = ch.codePointAt(0);
  if (code >= 0x900 && code <= 0x97f) return code - 0x900;
  return code >= 0xa80 && code <= 0xaff ? code - 0xa80 : null;
};

/** The visemes of one Devanagari or Gujarati word in order, or null when it is written in another script. */
export const indicVisemes = (word) => {
  const letters = [...String(word).normalize('NFD')].map(offset).filter((c) => c !== null);
  if (!letters.length) return null;
  const out = [];
  let syllables = 0;
  for (let i = 0; i < letters.length; i++) {
    const c = letters[i];
    if (VOWELS[c]) { out.push(VOWELS[c]); syllables++; continue; }
    if (c === ANUSVARA) {
      const next = letters[i + 1];
      if (next >= 0x2a && next <= 0x2e) out.push('mm');
      continue;
    }
    let shape = consonant(c);
    if (!shape) continue;
    if (letters[i + 1] === NUKTA) {
      // फ़ is f, ज़ is z.
      if (c === 0x2b) shape = 'ff';
      if (c === 0x1c) shape = 'ss';
      i++;
    }
    out.push(shape);
    const next = letters[i + 1];
    if (next === VIRAMA) i++;
    else if (SIGNS[next]) { out.push(SIGNS[next]); syllables++; i++; }
    else if (i < letters.length - 1 || !syllables) { out.push('aa'); syllables++; }
  }
  return out.filter((v, i) => v !== out[i - 1]);
};
