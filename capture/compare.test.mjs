// Run with node --test capture/compare.test.mjs when capture and Chromium are available.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
const {build} = require('esbuild');
const {formats} = require('../config/studio.json').output;

test('classroom comparison cards', async t => {
  // Exercise the real stage and cards without a video timeline or media files.
  const bundle = await build({
    nodePaths: require.resolve.paths('react'), bundle: true, write: false, jsx: 'automatic',
    stdin: {resolveDir: fileURLToPath(new URL('../src/story/', import.meta.url)), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {flushSync} from 'react-dom';
      import {CompareBeat} from './OtherBeats';
      import {useStage} from './Story';
      import {type} from '../studio/theme';
      const points = ['Follow the request from the browser to the server.',
                      'Find the response in the network panel.', 'Check the status code.'];
      const sides = ['How the browser sends a request to the server', 'HowTheServerBuildsTheResponseForTheBrowser']
        .map(label => ({label, points, accent: 'cyan'}));
      function Example() {
        return <CompareBeat area={useStage()} start={0} sides={sides} view="compare"/>;
      }
      document.body.style.fontFamily = type.body;
      const root = createRoot(document.body);
      flushSync(() => root.render(<Example/>));
    `},
    plugins: [{name: 'still-frame', setup(b) {
      b.onResolve({filter: /^remotion$/}, () => ({path: 'frame', namespace: 'fixture'}));
      b.onLoad({filter: /.*/, namespace: 'fixture'}, () => ({contents: `
        export const useVideoConfig = () => ({width: innerWidth, height: innerHeight, fps: 30});
        export const spring = () => 1, useCurrentFrame = () => 60, cancelRender = e => { throw e };
        export const interpolate = null, staticFile = null, Sequence = null, OffthreadVideo = null,
          Img = null, AbsoluteFill = null;
      `}));
    }}],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const format of ['portrait', 'vertical', 'landscape']) {
    await t.test(format, async () => {
      const page = await browser.newPage({viewport: formats[format]});
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.setContent('<style>*{box-sizing:border-box}body{margin:0}</style>');
      await page.addScriptTag({content: bundle.outputFiles[0].text});
      const cards = await page.locator('body > div > div').evaluateAll(nodes => nodes.map(card => {
        const [heading, ...points] = card.children;
        const {left, top, right, bottom} = card.getBoundingClientRect();
        return {left, top, right, bottom,
          wrapped: heading.offsetHeight > parseFloat(getComputedStyle(heading).lineHeight) * 1.5,
          fits: card.scrollWidth <= card.clientWidth && card.scrollHeight <= card.clientHeight,
          sizes: points.map(p => parseFloat(getComputedStyle(p).fontSize))};
      }));
      await page.close();
      assert.deepEqual(errors, []);
      assert.equal(cards.length, 2);
      const [a, b] = cards;
      assert.ok(format === 'landscape' ? a.right < b.left : a.bottom < b.top);
      for (const card of cards) {
        assert.ok(card.wrapped && card.fits, JSON.stringify(card));
        assert.deepEqual(card.sizes, [38, 38, 38]);
        assert.ok(card.bottom <= {portrait: 1150, vertical: 1536 - 24 - 2 * 46 * 1.3 - 16, landscape: 930}[format]);
      }
    });
  }
});
