/**
 * Pure fired-once threshold tracking, kept free of THREE/DOM/localStorage so it's
 * testable in isolation and reusable regardless of who owns it. Doesn't know *how* to
 * render or sound a milestone -- just which ones have newly crossed their line.
 */
export class MilestoneTracker {
  constructor(config) {
    this.config = config;
    this.reset();
  }

  reset() {
    this._firedRingThresholds = new Set();
    this._firedDistanceThresholds = new Set();
    this._firedNewBest = {};
  }

  /** Returns the ring-count thresholds newly crossed by `passed`, in ascending order. */
  checkRings(passed) {
    return this._checkThresholds(this.config.milestones.ringThresholds, passed, this._firedRingThresholds);
  }

  /** Returns the distance thresholds (meters) newly crossed by `distanceMeters`. */
  checkDistance(distanceMeters) {
    return this._checkThresholds(this.config.milestones.distanceThresholds, distanceMeters, this._firedDistanceThresholds);
  }

  _checkThresholds(thresholds, value, firedSet) {
    const fired = [];
    for (const threshold of thresholds) {
      if (value >= threshold && !firedSet.has(threshold)) {
        firedSet.add(threshold);
        fired.push(threshold);
      }
    }
    return fired;
  }

  /** Returns true the first time `current` exceeds `storedBest` for this category this
   *  run; false afterward (and false if it was never actually an improvement). */
  checkNewBest(category, current, storedBest) {
    if (this._firedNewBest[category]) return false;
    if (current > storedBest) {
      this._firedNewBest[category] = true;
      return true;
    }
    return false;
  }
}
