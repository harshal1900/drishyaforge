# Cue environmental sounds to narration

Add the optional `environmentSounds` list inside a scene's `props`. Place the WAV files in the episode's `assets/` folder and record their sources and licences. The following example drops street noise to a quarter of its initial level when the narrator says “headphones”. The train continues at the same level.

```json
{
  "environmentSounds": [
    {"file": "assets/street.wav", "at": [0, 0], "volume": 0.8,
     "changes": [{"at": "headphones", "volume": 0.2}]},
    {"file": "assets/train.wav", "at": [0, 0], "volume": 0.4}
  ]
}
```

- Use a [narration moment](EPISODE_FORMAT.md#moments) for each start and change. A phrase uses subtitle timing. A pair such as `["headphones", 0.2]` adds seconds. Put changes in increasing frame order within the scene.
- Each volume is an absolute level from 0 to 1 multiplied by the effects volume. Changes take effect on the cue frame. Each WAV plays once and becomes silent at the scene boundary.
- Profiles must have `audio.effects.enabled` turned on. Disabling effects silences these tracks along with template effects. Videos without spoken lines remain silent.
- Leave headroom when layering sounds. Check the final mix and listen for clicks at abrupt level changes.
