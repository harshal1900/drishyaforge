// What first-upload mode allows. Used by the upload, the live review page and the dry-run; reaches no network.
import {refuse} from '../util.mjs';

export const PRIVATE_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
const STEPS = ['upload', 'thumbnail'];

export const privatePolicy = (manifest, chosen) => {
  const y = manifest.platforms.youtube;
  if (chosen.length !== 1 || chosen[0] !== 'youtube') refuse('First-upload mode: approve YouTube only (untick linkedin).');
  if (y.visibility !== 'private' || y.scheduleAt) refuse('First-upload mode: set YouTube visibility to "private" with no schedule.');
  if (manifest.disclosures.paidPromotion) refuse('First-upload mode cannot upload a paid promotion.');
};

const steps = ({config}) => [{name: 'upload'}, ...(config.thumbnail ? [{name: 'thumbnail'}] : [])];

export const privateOnly = (adapter) => ({...adapter, steps, run: (step, ctx) => (STEPS.includes(step) ? adapter.run(step, ctx) : refuse(`First-upload mode cannot do "${step}".`))});

/** For the review page: it can show the plan but has no way to send. */
export const planOnly = () => ({platform: 'youtube', kind: 'live, private only', resumable: new Set(STEPS), steps,
  run: async () => refuse('The review page cannot upload. Use the upload command.'), unschedule: async () => refuse('Nothing was scheduled.')});
