// Manual handoff: the review page shows the files and text, and a person posts them. Nothing is automated.
export const createManualAdapter = (platform) => ({
  platform, kind: 'manual', resumable: new Set(),
  steps: ({manifest, config}) => [
    {name: 'post_video', manual: true},
    ...(config.thumbnail ? [{name: 'add_thumbnail', manual: true}] : []),
    ...(manifest.assets.subtitles?.[config.video] ? [{name: 'add_captions', manual: true}] : []),
    ...(config.comment ? [{name: 'add_first_comment', manual: true}] : []),
  ],
  run: async () => { throw new Error('A manual platform never sends anything'); },
  unschedule: async () => {},
});
