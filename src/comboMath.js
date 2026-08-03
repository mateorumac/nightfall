/**
 * Pure streak -> multiplier mapping, kept free of THREE/DOM dependencies so it's usable
 * (and testable) from anywhere: RingCourse's live scoring and the best-combo display on
 * the menu/game-over screens both need it.
 */
export function multiplierForCombo(combo, comboConfig) {
  let multiplier = 1;
  for (const threshold of comboConfig.tierThresholds) {
    if (combo >= threshold) multiplier += 1;
  }
  return Math.min(multiplier, comboConfig.maxMultiplier);
}
