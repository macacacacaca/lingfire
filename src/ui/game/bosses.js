import { withPicture } from './art.js';
import { BOSSES_HIGH } from './bosses-high.js';
import { BOSSES_LOW } from './bosses-low.js';

// BOSSES[realm] guards the way from `realm` to the next one.
export const BOSSES = [...BOSSES_LOW, ...BOSSES_HIGH].map((boss, realm) => withPicture('boss', realm, boss));
