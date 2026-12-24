// Audio planning for the engine: what voices can do, where the cuts and the music dips go.
export {proposeCuts, proposeCutOps} from './cuts.mjs';
export {directLine, negotiateVoice, requireVoice, enableExpressiveProvider, registerExpressiveProvider, removeExpressiveProvider, synthesizeExpressive, voiceCapabilities, expressiveChain, loadExpressiveFromEnv} from './voice.mjs';
export {planMix, trackGain} from './plan.mjs';
export {BUNDLED_FILTERS, cleanupFilter, derivedAudioArgs, loudnormFilter, measureArgs, parseLoudnorm, processingChain} from './filters.mjs';
export {previewLine, previewPlan} from './preview.mjs';
export {alignWords, mouthCues, parseTimings} from './word-timings.mjs';
export {detectFilters, ffmpegMixArgs, gainExpression, mixDocumentArgs, parseFilterList, stemNames} from './ffmpeg-mix.mjs';
export {detectBeats} from './beats.mjs';
export {localSpeechFromEnv, mfaAligner, parseMfa, parseMfaPhones, parseWhisperCpp, whisperCpp} from './recognisers.mjs';
export {MIX_VERSION, mixKey, planRenderAudio} from './render-plan.mjs';
export {planSoundtrack} from './soundtrack-plan.mjs';
export {runMix, runMixSync} from './ffmpeg-command.mjs';
export {builtInReads, lineLanguage, spokenText, voiceLanguages} from './language.mjs';
export {cueMusic, proposeBeatEdits, timelineBeats} from './beat-edit.mjs';
