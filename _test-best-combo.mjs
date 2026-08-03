import assert from 'node:assert/strict';

class MemoryStorage {
  constructor() { this._data = new Map(); }
  getItem(key) { return this._data.has(key) ? this._data.get(key) : null; }
  setItem(key, value) { this._data.set(key, String(value)); }
}
globalThis.localStorage = new MemoryStorage();

const { getBestCombo, submitCombo } = await import('./src/ui/bestCombo.js');

assert.deepEqual(getBestCombo(), { streak: 0, multiplier: 1 }, 'no stored value -> zero default');

assert.equal(submitCombo(5, 3), true, 'first submission is always a new best');
assert.deepEqual(getBestCombo(), { streak: 5, multiplier: 3 });

assert.equal(submitCombo(3, 2), false, 'a lower streak is not a new best');
assert.deepEqual(getBestCombo(), { streak: 5, multiplier: 3 }, 'stored value unchanged');

assert.equal(submitCombo(9, 4), true, 'a higher streak is a new best');
assert.deepEqual(getBestCombo(), { streak: 9, multiplier: 4 });

assert.equal(submitCombo(9, 4), false, 'an equal streak is not a new best');

console.log('best-combo: all assertions passed');
