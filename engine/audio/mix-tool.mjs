// Which FFmpeg mixes the sound: the bundled one, unless the requested clean-up needs filters only the person's has.
import {userFfmpeg} from '../media/system-ffmpeg.mjs';
import {BUNDLED_FILTERS, processingChain} from './filters.mjs';

/** `{filters, run?}`; `run` is set only when the person's ffmpeg is to be used. `processing` is mix.processing. */
export const mixTool = async (processing, filters, {given, env = process.env} = {}) => {
  const lacks = (have) => Object.values(processing ?? {}).flatMap((options) => processingChain(options, {filters: have}).skipped);
  const needed = lacks(filters ?? BUNDLED_FILTERS);
  if (!needed.length) return {filters};
  const own = given ?? (env.DRISHYAFORGE_FFMPEG ? await userFfmpeg({env}) : null);
  // It must be able to do the whole mix, not only the clean-up.
  return own && needed.every((f) => own.filters.includes(f)) && ['amix', 'adelay', 'volume', 'loudnorm'].every((f) => own.filters.includes(f))
    ? {filters: own.filters, run: own.run} : {filters};
};
