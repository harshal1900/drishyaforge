// Opens Remotion Studio, reading media from your workspace.
import {mkdirSync} from 'node:fs';
import {publicDir, remotion} from './lib/studio.mjs';

mkdirSync(publicDir(), {recursive: true});
remotion(['studio', 'src/index.ts', `--public-dir=${publicDir()}`]);
