import assert from 'node:assert/strict';
import { multiplierForCombo } from './src/comboMath.js';

const cfg = { tierThresholds: [2, 5, 9, 14], maxMultiplier: 5 };

assert.equal(multiplierForCombo(0, cfg), 1, 'combo 0 -> 1x');
assert.equal(multiplierForCombo(1, cfg), 1, 'combo 1 -> still 1x (below first threshold)');
assert.equal(multiplierForCombo(2, cfg), 2, 'combo 2 -> 2x (first threshold)');
assert.equal(multiplierForCombo(4, cfg), 2, 'combo 4 -> still 2x');
assert.equal(multiplierForCombo(5, cfg), 3, 'combo 5 -> 3x');
assert.equal(multiplierForCombo(9, cfg), 4, 'combo 9 -> 4x');
assert.equal(multiplierForCombo(14, cfg), 5, 'combo 14 -> 5x (cap)');
assert.equal(multiplierForCombo(100, cfg), 5, 'combo 100 -> still capped at 5x');

console.log('comboMath: all assertions passed');
