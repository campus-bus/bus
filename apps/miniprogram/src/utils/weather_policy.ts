export type WeatherFreshness = 'fresh' | 'stale' | 'expired'

export function weatherFreshnessAt(
  updatedAt: number,
  now: number,
  freshMs = 60 * 60 * 1000,
  maxStaleMs = 6 * 60 * 60 * 1000,
): WeatherFreshness {
  const age = now - updatedAt
  if (!Number.isFinite(updatedAt) || updatedAt <= 0 || age < 0 || age > maxStaleMs) return 'expired'
  return age < freshMs ? 'fresh' : 'stale'
}
