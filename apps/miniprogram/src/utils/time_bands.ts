export interface TimeBand {
  key: 'early' | 'morning' | 'midday' | 'afternoon' | 'evening' | 'night'
  label: string
  start: number
  end: number
}

export const TIME_BANDS: TimeBand[] = [
  { key: 'early', label: '早高峰', start: 7 * 60, end: 9 * 60 },
  { key: 'morning', label: '上午平峰', start: 9 * 60, end: 11 * 60 },
  { key: 'midday', label: '午间', start: 11 * 60, end: 14 * 60 },
  { key: 'afternoon', label: '下午平峰', start: 14 * 60, end: 17 * 60 },
  { key: 'evening', label: '晚高峰', start: 17 * 60, end: 19 * 60 },
  { key: 'night', label: '晚间', start: 19 * 60, end: 7 * 60 },
]

export function timeBandAt(minutes: number): TimeBand | null {
  if (!Number.isFinite(minutes)) return null
  const value = ((minutes % 1440) + 1440) % 1440
  return TIME_BANDS.find((band) => band.start < band.end
    ? value >= band.start && value < band.end
    : value >= band.start || value < band.end) || null
}

export function shouldEnableTimeBand(defaultSeconds: number, values: number[]): boolean {
  if (!(defaultSeconds > 0) || values.length < 2 || values.some((value) => !Number.isFinite(value) || value <= 0)) return false
  const min = Math.min(...values)
  const max = Math.max(...values)
  if (max - min > 15) return false
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const difference = Math.abs(mean - defaultSeconds)
  return difference >= 5 && difference / defaultSeconds >= 0.1
}

export interface SegmentTimeOverride {
  seconds: number
  sampleCount?: number
  confidence?: 'high' | 'medium' | 'low' | 'manual' | 'default'
  source?: string
}

export interface SegmentWithOverrides {
  stopSeq: number
  routeKey?: string
  finalSegmentSeconds: number
  timeSegmentSeconds?: Record<string, SegmentTimeOverride>
}

export interface TripOverride {
  departureId: string
  routeKey?: string
  segments: Array<{ stopSeq: number; seconds: number }>
  confidence?: 'high' | 'medium' | 'low' | 'manual' | 'default'
  source?: string
}

export function resolveSegmentSeconds(input: {
  departureId: string
  stop: SegmentWithOverrides
  departureMinutes: number
  cumulativeSeconds: number
  tripOverrides: TripOverride[]
}): { seconds: number; source: 'route' | 'time_band' | 'trip'; confidence: string; timeBand?: string } {
  const trip = input.tripOverrides.find((override) =>
    override.departureId === input.departureId &&
    (!override.routeKey || !input.stop.routeKey || override.routeKey === input.stop.routeKey))
  const segment = trip?.segments.find((item) => item.stopSeq === input.stop.stopSeq)
  if (trip && segment && Number.isFinite(segment.seconds) && segment.seconds >= 0) {
    return { seconds: segment.seconds, source: 'trip', confidence: trip.confidence || 'manual' }
  }

  const band = timeBandAt(input.departureMinutes + input.cumulativeSeconds / 60)
  const timed = band ? input.stop.timeSegmentSeconds?.[band.key] : undefined
  if (band && timed && Number.isFinite(timed.seconds) && timed.seconds >= 0) {
    return {
      seconds: timed.seconds,
      source: 'time_band',
      confidence: timed.confidence || 'medium',
      timeBand: band.key,
    }
  }
  return { seconds: input.stop.finalSegmentSeconds, source: 'route', confidence: 'default' }
}
