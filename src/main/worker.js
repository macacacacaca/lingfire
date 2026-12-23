// Runs in its own process, so reading gigabytes of transcripts never freezes the menu or window.
import { Tracker } from '../core/tracker.js';

const [dataDir, settings] = process.argv.slice(2);
const tracker = new Tracker(dataDir, JSON.parse(settings));

for (const type of ['state', 'live', 'problem']) {
  tracker.on(type, (value) => process.parentPort.postMessage({ type, value }));
}
process.parentPort.on('message', ({ data }) => {
  if (data.type === 'refresh') tracker.refresh();
  if (data.type === 'watch') tracker.watch(data.isOn);
  if (data.type === 'settings') tracker.configure(data.settings);
});
tracker.start();
