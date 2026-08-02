const BEST_SCORE_KEY = 'nightfall.bestScore';

export function getBestScore() {
  return Number(localStorage.getItem(BEST_SCORE_KEY)) || 0;
}

/** Returns true if this score is a new best (and persists it). */
export function submitScore(score) {
  const best = getBestScore();
  if (score <= best) return false;
  localStorage.setItem(BEST_SCORE_KEY, String(score));
  return true;
}
