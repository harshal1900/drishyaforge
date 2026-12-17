// Puts the parts together. Only the mock mode exists: the adapters in src/live are not loaded, and nothing here reaches the internet.
import {createManualAdapter} from './adapters/manual.mjs';
import {createMockPlatform} from './adapters/mock.mjs';
import {createNotifiers} from './notify.mjs';
import {createPublisher} from './publisher.mjs';
import {createService} from './service.mjs';
import {openStore} from './store.mjs';
import {dataHome, refuse} from './util.mjs';

export const createApp = ({home = dataHome(), now = Date.now, adapters, faults = {}, baseUrl} = {}) => {
  const mode = process.env.DRISHYAFORGE_PUBLISH_MODE || 'mock';
  if (mode !== 'mock') refuse(`Only mock mode exists. "${mode}" publishing is not available.`);
  const store = openStore(home, now);
  const service = createService(store, {notifiers: createNotifiers(home), baseUrl});
  const publisher = createPublisher(service, adapters ?? {youtube: createMockPlatform(home, 'youtube', faults.youtube), linkedin: createManualAdapter('linkedin')});
  return {store, service, publisher, close: store.close};
};
