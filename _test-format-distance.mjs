import assert from 'node:assert/strict';
import { formatDistance } from './src/ui/format.js';

const config = { unit: 'm', kmThreshold: 1000 };

assert.equal(formatDistance(0, config), '0 m');
assert.equal(formatDistance(940, config), '940 m');
assert.equal(formatDistance(999.6, config), '1000 m', 'rounds up but stays under threshold at 999.6');
assert.equal(formatDistance(1000, config), '1.0 km', 'exactly at threshold rolls over to km');
assert.equal(formatDistance(1234, config), '1.2 km');
assert.equal(formatDistance(10000, config), '10.0 km');

console.log('format-distance: all assertions passed');
