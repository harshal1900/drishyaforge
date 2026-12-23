// How each selectable style moves. `creator` is high motion; `restrained` stays out of the way.
export const STYLE_PRESETS = {
  creator: {enter: {type: 'pop', easing: 'spring'}, textEnter: {type: 'pop', easing: 'spring'}, words: 'kinetic', transition: {type: 'zoom', seconds: 0.25}, push: 1.16, grade: 'vivid', punch: true, particles: true},
  restrained: {enter: {type: 'fade', easing: 'easeOut'}, textEnter: {type: 'rise', easing: 'easeOut'}, words: 'title', transition: {type: 'fade', seconds: 0.4}, push: 1.05, grade: 'none', punch: false, particles: false},
  cinematic: {enter: {type: 'fade', easing: 'easeInOut', seconds: 0.8}, textEnter: {type: 'fade', easing: 'easeInOut', seconds: 0.8}, words: 'title', transition: {type: 'fade', seconds: 0.6}, push: 1.14, grade: 'moody', punch: false, particles: true},
  'warm-commercial': {enter: {type: 'zoomIn', easing: 'easeOut'}, textEnter: {type: 'rise', easing: 'spring'}, words: 'title', transition: {type: 'slide', seconds: 0.25}, push: 1.12, grade: 'warm', punch: false, particles: true},
};
