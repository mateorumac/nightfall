import assert from 'node:assert/strict';

class MemoryStorage {
  constructor() { this._data = new Map(); }
  getItem(key) { return this._data.has(key) ? this._data.get(key) : null; }
  setItem(key, value) { this._data.set(key, String(value)); }
}
globalThis.localStorage = new MemoryStorage();

const { getBestDistance, submitDistance } = await import('./src/ui/bestDistance.js');

assert.equal(getBestDistance(), 0, 'no stored value -> zero default');

assert.equal(submitDistance(940), true, 'first submission is always a new best');
assert.equal(getBestDistance(), 940);

assert.equal(submitDistance(500), false, 'a lower distance is not a new best');
assert.equal(getBestDistance(), 940, 'stored value unchanged');

assert.equal(submitDistance(5000), true, 'a higher distance is a new best');
assert.equal(getBestDistance(), 5000);

assert.equal(submitDistance(5000), false, 'an equal distance is not a new best');

console.log('best-distance: all assertions passed');
