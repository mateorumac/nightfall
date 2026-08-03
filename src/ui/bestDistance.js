const BEST_DISTANCE_KEY = 'nightfall.bestDistance';

export function getBestDistance() {
  return Number(localStorage.getItem(BEST_DISTANCE_KEY)) || 0;
}

/** Returns true if this distance (meters) is a new best (and persists it). Mirrors
 *  submitScore()'s contract in bestScore.js. */
export function submitDistance(distance) {
  const best = getBestDistance();
  if (distance <= best) return false;
  localStorage.setItem(BEST_DISTANCE_KEY, String(distance));
  return true;
}
