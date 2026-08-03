export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function formatDistance(meters, config) {
  const value = Math.max(0, meters);
  if (value >= config.kmThreshold) {
    return `${(value / 1000).toFixed(1)} km`;
  }
  return `${Math.round(value)} ${config.unit}`;
}
