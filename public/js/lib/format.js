// Small number formatting helpers.

export function average(values) {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((total, value) => total + value, 0) / values.length);
}

export function formatScore(score) {
  return score === null ? "Pending" : `${score}%`;
}
