# Browser capture (optional)

Install with `npm run setup -- --capture`. Then `npm run capture -- episodes/<id>/capture.config.mjs`.

```js
export default {
  url: 'http://localhost:4173/',
  server: ['node', 'episodes/<id>/demo/server.mjs'],  // optional; must print its address when ready
  out: 'episodes/<id>/captures',
  viewport: {width: 1280, height: 800},
  target: 'body',
  scenarios: [{name: 'main', record: false, steps: [
    {waitFor: '#app', shot: 'start', mark: {button: '#go'}},
    {click: '#go'}, {waitFor: '#result', shot: 'result'},
  ]}],
};
```

The result is `captures/manifest.json` with screenshot sizes and the positions of marked elements. Capture only pages you are allowed to record, and never ones showing private data or needing a sign-in.
