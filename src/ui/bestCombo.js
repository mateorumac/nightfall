const BEST_COMBO_KEY = 'nightfall.bestCombo';

export function getBestCombo() {
  const raw = localStorage.getItem(BEST_COMBO_KEY);
  if (!raw) return { streak: 0, multiplier: 1 };
  try {
    const parsed = JSON.parse(raw);
    return { streak: Number(parsed.streak) || 0, multiplier: Number(parsed.multiplier) || 1 };
  } catch {
    return { streak: 0, multiplier: 1 };
  }
}

/** Returns true if this streak is a new best (and persists it, along with the multiplier
 *  it reached). Mirrors submitScore()'s contract in bestScore.js. */
export function submitCombo(streak, multiplier) {
  const best = getBestCombo();
  if (streak <= best.streak) return false;
  localStorage.setItem(BEST_COMBO_KEY, JSON.stringify({ streak, multiplier }));
  return true;
}
