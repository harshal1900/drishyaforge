// The resolved profile and cast for the video being rendered. Empty for episodes that use neither.
import {createContext} from 'react';
import type {Cast} from './dialogue';
import type {Video} from './profile';

export const VideoContext = createContext<{video?: Video; cast?: Cast}>({});
