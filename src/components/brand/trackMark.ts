/** A visual fingerprint, not a measured waveform. No audio analysis or network access. */
export function trackMarkPath(seed: string): string {
  let hash = 2166136261;
  for (const char of seed) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619);
  const heights = [0, 1, 2, 3, 4].map((i) => 4 + ((hash >>> (i * 5)) & 15));
  return heights.map((height, index) => {
    const x = 4 + index * 4;
    const y = 12 - Math.floor(height / 2);
    const direction = index % 2 === 0 ? 1 : -1;
    return `M ${x - direction} ${y + 1} L ${x + direction} ${y} V ${y + height - 1} L ${x - direction} ${y + height}`;
  }).join(' ');
}
