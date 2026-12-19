// Keep moving panels above two lines of subtitles, including the 36px entrance.
export const captionGap = 44;

export const fitPortraitCode = (code: string, width: number, height: number, numbers: boolean) => {
  // Window header, borders, vertical padding and a little rounding room.
  const chrome = 90;
  const available = width - (numbers ? 100 : 56);
  const lengths = code.split('\n').map(line => line.replaceAll('\t', '  ').length);
  // Prefer intact lines. Wrap long commands at the minimum readable size.
  for (let size = 42; size >= 32; size--) {
    const columns = Math.floor(available / (size * 0.61));
    if (columns < 1 || (size > 32 && lengths.some(n => n > columns))) continue;
    const rows = lengths.reduce((sum, n) => sum + Math.max(1, Math.ceil(n / columns)), 0);
    const needed = chrome + rows * Math.ceil(size * 1.4);
    if (needed <= height) return {size, height: needed};
  }
  throw new Error('Layout check: split this code or terminal excerpt into shorter steps to keep portrait text at least 32px.');
};
