// Chapter marks written into long videos, so a player can jump between parts.
/** Joins scenes into parts of at least `minSeconds`. Short videos, and ones with fewer than three parts, get none. */
export const chapterMarks = ({chapters, seconds}, {minSeconds = 10, minTotal = 60} = {}) => {
  const marks = [];
  for (const {title, start, end} of chapters) {
    const last = marks.at(-1);
    if (last && last.end - last.start < minSeconds) last.end = end;
    else marks.push({title, start, end});
  }
  if (marks.length > 1 && marks.at(-1).end - marks.at(-1).start < minSeconds) {
    const tail = marks.pop();
    marks.at(-1).end = tail.end;
  }
  return seconds >= minTotal && marks.length >= 3 ? marks : [];
};

const escape = (text) => text.replace(/[=;#\\\n]/g, '\\$&');
export const ffmetadata = (marks) => ';FFMETADATA1\n' + marks.map(({title, start, end}) =>
  `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(start * 1000)}\nEND=${Math.round(end * 1000)}\ntitle=${escape(title)}\n`).join('');
