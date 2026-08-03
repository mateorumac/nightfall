import assert from 'node:assert/strict';
import { MilestoneTracker } from './src/milestones.js';

const config = {
  milestones: {
    ringThresholds: [10, 25, 50, 100],
    distanceThresholds: [1000, 5000, 10000],
  },
};

// --- Ring thresholds fire once each, in order, only when actually crossed ---
{
  const tracker = new MilestoneTracker(config);
  assert.deepEqual(tracker.checkRings(5), [], 'below first threshold -> nothing fires');
  assert.deepEqual(tracker.checkRings(10), [10], 'crossing 10 fires exactly [10]');
  assert.deepEqual(tracker.checkRings(10), [], 'staying at 10 does not re-fire');
  assert.deepEqual(tracker.checkRings(24), [], 'below 25 -> nothing new');
  assert.deepEqual(tracker.checkRings(30), [25], 'crossing 25 fires exactly [25]');
  // A big jump across multiple thresholds in one call fires all of them, in order.
  assert.deepEqual(tracker.checkRings(150), [50, 100], 'jumping past 50 and 100 at once fires both, in order');
  assert.deepEqual(tracker.checkRings(200), [], 'nothing left to fire past the max threshold');

  console.log('milestones: ring thresholds passed');
}

// --- Distance thresholds behave the same way ---
{
  const tracker = new MilestoneTracker(config);
  assert.deepEqual(tracker.checkDistance(500), []);
  assert.deepEqual(tracker.checkDistance(1000), [1000]);
  assert.deepEqual(tracker.checkDistance(1000), [], 'no re-fire at the same distance');
  assert.deepEqual(tracker.checkDistance(12000), [5000, 10000], 'jumping past two thresholds fires both in order');

  console.log('milestones: distance thresholds passed');
}

// --- New-best fires exactly once per category, only on an actual improvement ---
{
  const tracker = new MilestoneTracker(config);
  assert.equal(tracker.checkNewBest('score', 5, 10), false, 'below stored best -> no fire');
  assert.equal(tracker.checkNewBest('score', 11, 10), true, 'crossing stored best fires once');
  assert.equal(tracker.checkNewBest('score', 15, 10), false, 'already fired this run -> no re-fire even as it climbs further');
  assert.equal(tracker.checkNewBest('combo', 3, 10), false, 'independent category, still below its own best');
  assert.equal(tracker.checkNewBest('combo', 11, 10), true, 'independent category fires independently');
  assert.equal(tracker.checkNewBest('distance', 0, 0), false, 'equal to stored best (0) is not an improvement');

  console.log('milestones: new-best flags passed');
}

// --- reset() clears all fired state for a new run ---
{
  const tracker = new MilestoneTracker(config);
  tracker.checkRings(50);
  tracker.checkDistance(5000);
  tracker.checkNewBest('score', 100, 10);

  tracker.reset();

  assert.deepEqual(tracker.checkRings(50), [10, 25, 50], 'ring thresholds re-fire after reset, in order');
  assert.deepEqual(tracker.checkDistance(5000), [1000, 5000], 'distance thresholds re-fire after reset');
  assert.equal(tracker.checkNewBest('score', 100, 10), true, 'new-best flags re-fire after reset');

  console.log('milestones: reset() passed');
}

console.log('milestones: all assertions passed');
