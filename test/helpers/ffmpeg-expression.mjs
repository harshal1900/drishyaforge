// Enough of ffmpeg's expression language to compare a generated gain curve with the rules it came from.
export const evaluate = (expression, t) => new Function('t', 'clip', 'min', 'max', 'pow', 'gte', 'gt', 'iff', 'sin', 'cos', 'floor', 'PI',
  `return ${expression.replace(/\bif\(/g, 'iff(').replaceAll('--', '- -')}`)(
  t, (x, a, b) => Math.min(b, Math.max(a, x)), Math.min, Math.max, Math.pow, (a, b) => Number(a >= b), (a, b) => Number(a > b), (c, a, b) => (c ? a : b), Math.sin, Math.cos, Math.floor, Math.PI);

/** The gain expression of each input, in input order. */
export const curves = (filter) => [...filter.matchAll(/volume='([^']+)':eval=frame/g)].map((m) => m[1]);
