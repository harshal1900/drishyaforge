# Voices, languages and lip-sync

Narration is off unless the project asks for it, and nothing here is installed or downloaded unless you do it. Nothing on this page has been run with a real model yet; see "Not verified".

`df voices <project>` (also `GET /projects/:id/voice-plan` and the MCP tool `voice_plan`) lists, without recording or sending anything, which voice reads each line, what of its direction will not be performed, and what each language can be asked for on this computer. A line no voice can read is `blocked`; it is never read by the English voice instead.

## What speaks what

| Voice | Languages | Delivery | Pace | Pitch, liveliness, stress | Set up |
| --- | --- | --- | --- | --- | --- |
| Local voice (Kokoro, Apache-2.0) | English; with eSpeak NG also Hindi, Spanish, French, Italian, Portuguese | conversational | 0.5 to 2 | none | `setup -- --addon tts` |
| Piper with installed packs | Gujarati, English (and your own models) | conversational, or the model's recorded styles | 0.5 to 2 | none | below |
| Indic Parler-TTS (Apache-2.0) | Hindi, Gujarati, English | conversational; excited and sad only if you ask | 0.8 to 1.25, described | pitch and liveliness, described | below |
| OpenAI-compatible speech with instructions | the service's | all | the service's | asked in words | [PROVIDERS.md](PROVIDERS.md) |
| ElevenLabs | the service's | conversational, quiet, whisper, excited | the service's | none | [PROVIDERS.md](PROVIDERS.md) |
| Your own recording | any | as you read it | | | import the file |

There is no Hindi Piper pack: the published Hindi voices are non-commercial or their terms could not be verified. Hindi is spoken by the local voice (its Hindi voices are graded C by their publisher) or by Indic Parler-TTS. `addons/voices/models.json` also lists what was left out and why.

A line's direction is `delivery`, `speed`, `pitch` (-12 to 12), `intensity` (`low`, `medium`, `high`) and `emphasis` (words to stress); `brief.narration` can set the first four for every line. What a voice cannot do is reported as a warning and never imitated with volume or speed. With `brief.narration.strict` the render stops before anything is recorded instead.

## Set up

### eSpeak NG, for Hindi and other languages in the local voice

Install eSpeak NG yourself (GPL-3.0; `brew install espeak-ng`, your Linux package manager, or the Windows installer from its releases) and set `DRISHYAFORGE_ESPEAK_BIN` to the `espeak-ng` program. It only turns text into sounds; the local voice speaks them.

### Voice packs

```
npm run voices -- list                 # licence, size and state of each
npm run voices -- install <id> --yes   # downloads it; --yes accepts the licence shown
npm run voices -- verify <id>          # reads every byte again
```

Each file is pinned to a publisher revision and kept only if its size and SHA-256 match. Piper packs go to `<workspace>/addons/voices/<id>/`; the Kokoro packs go to the local voice's model folder, so it does not fetch its own copy.

### Piper, for Gujarati

Install the program in an environment of your own, for example `python -m venv piper-env` then `piper-env/bin/pip install piper-tts==1.9.2` (GPL-3.0). Set `DRISHYAFORGE_PIPER_BIN` to its `piper` program, add `piper` to `DRISHYAFORGE_VOICE_PROVIDERS`, and install a pack. `DRISHYAFORGE_PIPER_PACKS` chooses between two packs of one language; `DRISHYAFORGE_PIPER_VOICES` uses your own models instead. The packs' credits are added to the project's credits.

### Indic Parler-TTS, for expressive Hindi and Gujarati

It is large (about 3.8 GB) and slow without a graphics card.

1. `python -m venv parler-env`, then in it `pip install git+https://github.com/huggingface/parler-tts.git@d108732cd57788ec86bc857d99a6cabd66663d68 soundfile`.
2. On Hugging Face, accept the terms of `ai4bharat/indic-parler-tts` with your own account and download it to a folder: `huggingface-cli download ai4bharat/indic-parler-tts --revision 660bc53c64ae83150613264111708a0465211237 --local-dir <folder>`.
3. Download the description tokenizer's small files: `huggingface-cli download google/flan-t5-large --include "tokenizer*" "spiece.model" "special_tokens_map.json" "config.json" --local-dir <tokenizer folder>`.
4. Set `DRISHYAFORGE_PARLER_PYTHON` (the environment's `python`), `DRISHYAFORGE_PARLER_MODEL` and `DRISHYAFORGE_PARLER_TOKENIZER`, and add `indic-parler` to `DRISHYAFORGE_VOICE_PROVIDERS`.

The engine runs `tts/indic_parler.py` with that Python, offline. The publisher recommends Divya and Rohit (Hindi), Neha and Yash (Gujarati), Mary and Thoma (English). It has not tested emotions for these three languages; `DRISHYAFORGE_PARLER_UNTESTED_EMOTIONS=yes` offers `excited` and `sad` anyway.

## Alignment and lip-sync

At render, a scene without its own `mouthCues` gets them for each speaker who is drawn in it, from the take that will be heard. The saved project is not changed. The timing comes from the first of these that is available, and the render says which was used:

1. the voice model itself (local voice with `DRISHYAFORGE_KOKORO_TIMESTAMPS=yes`, which uses the timestamped model);
2. a transcript of the recording with one timed word per segment;
3. Montreal Forced Aligner with a model for the language (`DRISHYAFORGE_MFA_BIN`, `DRISHYAFORGE_MFA_MODELS`);
4. whisper.cpp (`DRISHYAFORGE_WHISPER_BIN`, `DRISHYAFORGE_WHISPER_MODEL`), if it heard at least half the words;
5. an estimate from the loudness of the take: words laid over the stretches of speech by their length.

Sounds become mouth shapes (visemes) from phone times, or from spelling: Hindi and Gujarati spelling is read letter by letter, including the unwritten vowel both drop at the end of a word; Latin spelling is a rough guess; other scripts only open and close. Everything not from phone times is marked approximate. `brief.narration.lipSync: false` turns this off. The built-in example figures (pip, moss) only open and shut their mouths; lip-sync needs a rig.

## Not verified

Tests use stand-ins. To verify on a machine with the models (cloud acceptance):

1. Hindi with eSpeak NG and the local voice: a listener checks pronunciation, numbers and the danda pause.
2. The timestamped model returns one duration per sound, and the mouth follows the voice.
3. `npm run voices -- install` for each pack, then `verify`; a Gujarati line with Piper 1.9.2, on Windows too.
4. Indic Parler-TTS loads offline, keeps one process across lines, and speaker names and pace are obeyed.
5. MFA and whisper.cpp alignment on Hindi and Gujarati takes; how close the loudness estimate is.
6. A rendered dialogue with a rig: mouth shapes, and a change of outfit between scenes.
7. Every `audio.mix.processing` step with a full ffmpeg, by ear.
