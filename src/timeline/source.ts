import {staticFile} from 'remotion';

/** A staged file name when rendering; a full or same-origin URL when a player supplies the files. */
export const fileSrc = (file: string) => (/^(https?:|blob:|data:|\/)/.test(file) ? file : staticFile(file));
