export const MAX_SEGMENT_SECONDS = 1800

export type SegmentDurationStatus = 'valid' | 'invalid' | 'review'

export function segmentDurationStatus(seconds: number): SegmentDurationStatus {
  if (!Number.isFinite(seconds) || !Number.isInteger(seconds) || seconds <= 0) return 'invalid'
  return seconds > MAX_SEGMENT_SECONDS ? 'review' : 'valid'
}
