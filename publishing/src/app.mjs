// Puts the parts together. Only the mock mode exists: the adapters in src/live are not loaded, and nothing here reaches the internet.
import {createManualAdapter} from './adapters/manual.mjs';
import {createMockPlatform} from './adapters/mock.mjs';
import {createNotifiers} from './notify.mjs';
import {createPublisher} from './publisher.mjs';
import {createService} from './service.mjs';
import {openStore} from './store.mjs';
import {dataHome, refuse} from './util.mjs';

/** mode 'live-private' is assembled by src/live/private.mjs, which supplies the adapters and the policy. */
export const createApp = ({home = dataHome(), now = Date.now, adapters, faults = {}, baseUrl, mode = 'mock', policy} = {}) => {
  const env = process.env.DRISHYAFORGE_PUBLISH_MODE || 'mock';
  if (mode === 'mock' && env !== 'mock') refuse(`Only mock mode exists here. "${env}" publishing is not available from this command.`);
  if (mode !== 'mock' && !(mode === 'live-private' && adapters && policy)) refuse(`Unknown mode: ${mode}`);
  const store = openStore(home, now);
  // A data folder belongs to one mode for good, so a mock approval can never turn into a real upload.
  const owner = store.setting('mode') ?? (store.get('SELECT 1 FROM episodes LIMIT 1') ? 'mock' : mode);
  if (owner !== mode) { store.close(); refuse(`This data folder belongs to ${owner} mode.`); }
  store.setting('mode', mode);
  const service = createService(store, {notifiers: createNotifiers(home), baseUrl, policy});
  const publisher = createPublisher(service, adapters ?? {youtube: createMockPlatform(home, 'youtube', faults.youtube), linkedin: createManualAdapter('linkedin')});
  return {store, service, publisher, mode, close: store.close};
};
