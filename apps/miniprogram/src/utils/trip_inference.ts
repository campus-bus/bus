export interface TripAssignment {
  departureId: string
  departureTime: string
  routeKey: string
  source: 'auto' | 'manual' | 'unmatched'
  confidence: 'high' | 'medium' | 'low' | 'manual' | 'unmatched'
  predictedBoardTime?: string
  deltaSeconds?: number
  ambiguous?: boolean
}

export function tripStatusTextOf(trip: TripAssignment | null, availableTripCount: number): string {
  if (availableTripCount === 0) return '当天该线路未安排班次，可继续记录为未匹配样本'
  if (!trip) return '尚未匹配班次'
  if (trip.source === 'unmatched') return '未匹配班次，请人工选择'
  const source = trip.source === 'manual' ? '人工选择' : trip.ambiguous ? '自动匹配 · 有歧义' : `自动匹配 · ${trip.confidence === 'high' ? '高置信度' : trip.confidence === 'medium' ? '中置信度' : '需核对'}`
  return `${trip.departureId} · ${trip.departureTime} 发车 · ${source}`
}

interface DepartureInput {
  recordId: string
  routeKey: string
  dateType: string
  departureTime: string
  departureMinutes: number
}

interface PredictionInput {
  departureId: string
  routeKey: string
  dateType: string
  stopSeq: number
  arrivalMinutes: number
  arrivalTime: string
}

export function inferTrip(input: {
  routeKey: string
  stopSeq: number
  boardingAt: number
  dateType: string
  departures: DepartureInput[]
  predictions: PredictionInput[]
}): TripAssignment | null {
  if (!Number.isFinite(input.boardingAt)) return null
  const date = new Date(input.boardingAt)
  const boardingSeconds = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds()
  const departureById = new Map(input.departures
    .filter((departure) => departure.routeKey === input.routeKey && departure.dateType === input.dateType)
    .map((departure) => [departure.recordId, departure]))
  const candidates = input.predictions
    .filter((prediction) => departureById.has(prediction.departureId) && prediction.stopSeq === input.stopSeq &&
      prediction.routeKey === input.routeKey && prediction.dateType === input.dateType)
    .map((prediction) => ({
      prediction,
      deltaSeconds: Math.round(boardingSeconds - prediction.arrivalMinutes * 60),
    }))
    .filter((candidate) => candidate.deltaSeconds >= -120 && candidate.deltaSeconds <= 900)
    .sort((a, b) => {
      const dueDifference = (a.deltaSeconds >= 0 ? 0 : 1) - (b.deltaSeconds >= 0 ? 0 : 1)
      if (dueDifference) return dueDifference
      const absoluteDifference = Math.abs(a.deltaSeconds) - Math.abs(b.deltaSeconds)
      return absoluteDifference || b.prediction.arrivalMinutes - a.prediction.arrivalMinutes
    })
  if (!candidates.length) return null

  const best = candidates[0]
  const delta = best.deltaSeconds
  const absolute = Math.abs(delta)
  const ambiguous = candidates.length > 1 &&
    Math.abs(Math.abs(candidates[1].deltaSeconds) - absolute) <= 60
  const confidence = ambiguous ? 'low' : absolute <= 120 ? 'high' : absolute <= 300 ? 'medium' : 'low'
  const departure = departureById.get(best.prediction.departureId)!
  return {
    departureId: departure.recordId,
    departureTime: departure.departureTime,
    routeKey: departure.routeKey,
    source: 'auto',
    confidence,
    predictedBoardTime: best.prediction.arrivalTime,
    deltaSeconds: delta,
    ambiguous,
  }
}
