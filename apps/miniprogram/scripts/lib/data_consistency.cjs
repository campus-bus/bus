const { isDeepStrictEqual } = require('node:util')
const { resolveSegmentSeconds, TIME_BANDS } = require('../../src/utils/time_bands.ts')

const FILES = ['departures.json', 'route_params.json', 'route_stops.json', 'route_paths.json', 'stations.json', 'arrival_predictions.json']

function withoutCoordinates(value) {
  if (Array.isArray(value)) return value.map(withoutCoordinates)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => key !== 'lat' && key !== 'lng')
      .map(([key, child]) => [key, withoutCoordinates(child)]))
  }
  return value
}

function clockOf(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')
}

function validateData(source, runtime) {
  const errors = []
  const tripOverrides = source['trip_overrides.json'] || []
  for (const file of FILES) {
    if (source[file] === undefined || runtime[file] === undefined) errors.push(`${file} 缺少源数据或运行数据`)
  }
  if (errors.length) return errors

  for (const file of ['departures.json', 'route_params.json', 'arrival_predictions.json']) {
    if (!isDeepStrictEqual(source[file], runtime[file])) errors.push(`${file} 与源数据不一致，可能漏同步`)
  }
  for (const file of ['route_stops.json', 'stations.json']) {
    if (!isDeepStrictEqual(withoutCoordinates(source[file]), withoutCoordinates(runtime[file]))) {
      errors.push(`${file} 的非坐标字段与源数据不一致`)
    }
  }
  const sourcePaths = source['route_paths.json']
  const runtimePaths = runtime['route_paths.json']
  for (const key of new Set([...Object.keys(sourcePaths), ...Object.keys(runtimePaths)])) {
    if (!sourcePaths[key] || !runtimePaths[key] || sourcePaths[key].length !== runtimePaths[key].length) {
      errors.push(`路线 ${key} 的路径点数量不一致`)
    }
  }

  const departures = runtime['departures.json']
  const patterns = runtime['route_params.json']
  const routeStops = runtime['route_stops.json']
  const predictions = runtime['arrival_predictions.json']
  if (!Array.isArray(departures) || !Array.isArray(patterns) || !Array.isArray(predictions)) {
    errors.push('departures、route_params、arrival_predictions 必须是数组')
    return errors
  }

  const departureById = new Map()
  for (const departure of departures) {
    if (departureById.has(departure.recordId)) errors.push(`重复 recordId: ${departure.recordId}`)
    departureById.set(departure.recordId, departure)
  }

  const patternByKey = new Map()
  for (const pattern of patterns) {
    if (patternByKey.has(pattern.routeKey)) errors.push(`重复 routeKey: ${pattern.routeKey}`)
    patternByKey.set(pattern.routeKey, pattern)
    if (pattern.stops.length !== pattern.stopCount) errors.push(`${pattern.routeKey} stopCount 与实际站数不符`)
    let expectedCumulative = 0
    pattern.stops.forEach((stop, index) => {
      if (stop.stopSeq !== index + 1) errors.push(`${pattern.routeKey} 站序错误: ${stop.stopSeq}`)
      if (index === 0 && stop.finalSegmentSeconds !== 0) errors.push(`${pattern.routeKey} 首站段秒数必须为 0`)
      if (index > 0 && (!Number.isFinite(stop.finalSegmentSeconds) || stop.finalSegmentSeconds <= 0)) {
        errors.push(`${pattern.routeKey} 非首发段秒数必须大于 0: ${stop.stopSeq}`)
      }
      for (const [band, timed] of Object.entries(stop.timeSegmentSeconds || {})) {
        if (!TIME_BANDS.some((item) => item.key === band)) errors.push(`${pattern.routeKey} 未知时段: ${band}`)
        if (!timed || !Number.isFinite(timed.seconds) || timed.seconds <= 0) errors.push(`${pattern.routeKey} 时段秒数无效: ${band}`)
        if (!Number.isInteger(timed?.sampleCount) || timed.sampleCount < 2) errors.push(`${pattern.routeKey} 时段样本数至少为 2: ${band}`)
      }
      expectedCumulative += stop.finalSegmentSeconds
      if (stop.cumulativeSeconds !== expectedCumulative) errors.push(`${pattern.routeKey} 累计秒数错误: ${stop.stopSeq}`)
      const stopAtSamePosition = routeStops[pattern.routeKey]?.[index]
      if (!stopAtSamePosition || stopAtSamePosition.name !== stop.currentStop) {
        errors.push(`路线停靠点 ${pattern.routeKey} 第 ${index + 1} 站与路线参数不一致`)
      }
    })
    if (pattern.totalSeconds !== expectedCumulative) errors.push(`${pattern.routeKey} totalSeconds 与站间秒数总和不一致`)
    if ((routeStops[pattern.routeKey] || []).length !== pattern.stops.length) errors.push(`${pattern.routeKey} 路线停靠点数量不一致`)
    if (!runtimePaths[pattern.routeKey] || runtimePaths[pattern.routeKey].length < 2) errors.push(`${pattern.routeKey} 缺少有效路径`)
  }

  const overrideKeys = new Set()
  for (const override of tripOverrides) {
    const departure = departureById.get(override.departureId)
    if (!departure) errors.push(`班次覆盖引用无效: ${override.departureId}`)
    if (departure && override.routeKey && override.routeKey !== departure.routeKey) errors.push(`班次覆盖路线不符: ${override.departureId}`)
    const pattern = patternByKey.get(override.routeKey || departure?.routeKey)
    for (const segment of override.segments || []) {
      const key = `${override.departureId}|${segment.stopSeq}`
      if (overrideKeys.has(key)) errors.push(`重复班次覆盖: ${key}`)
      overrideKeys.add(key)
      const stop = pattern?.stops[segment.stopSeq - 1]
      if (!stop) errors.push(`班次覆盖站序无效: ${override.departureId}|${segment.stopSeq}`)
      if (segment.stopSeq === 1) errors.push(`班次覆盖不能作用于首站: ${override.departureId}`)
      if (!Number.isFinite(segment.seconds) || segment.seconds <= 0) errors.push(`班次覆盖秒数无效: ${key}`)
    }
  }

  const predictionsByDeparture = new Map()
  const predictionKeys = new Set()
  const expectedCumulativeByDeparture = new Map()
  for (const prediction of predictions) {
    const departure = departureById.get(prediction.departureId)
    if (!departure) {
      errors.push(`预测 ${prediction.departureId} 没有对应发车记录`)
      continue
    }
    const pattern = patternByKey.get(prediction.routeKey)
    if (!pattern) {
      errors.push(`预测 ${prediction.departureId} 没有对应路线`)
      continue
    }
    if (prediction.routeKey !== departure.routeKey || prediction.dateType !== departure.dateType) {
      errors.push(`预测 ${prediction.departureId} 的路线或日期类型不一致`)
    }
    for (const field of ['route', 'shiftName', 'tripSeq', 'departureTime', 'departureMinutes', 'departureStation']) {
      if (prediction[field] !== departure[field]) errors.push(`预测 ${prediction.departureId} 的路线名或发车字段 ${field} 不一致`)
    }
    for (const field of ['driver', 'vehicleNo', 'confidence', 'remark']) {
      const expected = departure[field] || (field === 'confidence' ? 'confirmed' : '')
      if (prediction[field] !== expected) errors.push(`预测 ${prediction.departureId} 的发车字段 ${field} 不一致`)
    }
    const key = `${prediction.departureId}|${prediction.stopSeq}`
    if (predictionKeys.has(key)) errors.push(`重复预测: ${key}`)
    predictionKeys.add(key)
    const list = predictionsByDeparture.get(prediction.departureId) || []
    list.push(prediction)
    predictionsByDeparture.set(prediction.departureId, list)

    const stop = pattern.stops[prediction.stopSeq - 1]
    if (!stop || stop.currentStop !== prediction.stopName) errors.push(`预测 ${key} 的站序与站名不一致`)
    const previousCumulative = prediction.stopSeq === 1 ? 0 : (expectedCumulativeByDeparture.get(prediction.departureId) || 0)
    const resolution = stop && stop.stopSeq > 1
      ? resolveSegmentSeconds({
          departureId: departure.recordId,
          stop,
          departureMinutes: departure.departureMinutes,
          cumulativeSeconds: previousCumulative,
          tripOverrides,
        })
      : { seconds: 0, source: 'route', confidence: 'default', timeBand: undefined }
    const expectedCumulative = previousCumulative + resolution.seconds
    expectedCumulativeByDeparture.set(prediction.departureId, expectedCumulative)
    if (prediction.cumulativeSeconds !== expectedCumulative) errors.push(`预测 ${key} 累计秒数不一致`)
    if (prediction.segmentSeconds !== undefined && prediction.segmentSeconds !== resolution.seconds) {
      errors.push(`预测 ${key} 当前段秒数不一致`)
    }
    if (prediction.estimateSource !== undefined && prediction.estimateSource !== resolution.source) errors.push(`预测 ${key} 估算来源不一致`)
    if (prediction.estimateConfidence !== undefined && prediction.estimateConfidence !== resolution.confidence) errors.push(`预测 ${key} 估算置信度不一致`)
    if (prediction.timeBand !== resolution.timeBand) errors.push(`预测 ${key} 时段标记不一致`)
    if (prediction.arrivalMinutes !== departure.departureMinutes + expectedCumulative / 60) {
      errors.push(`预测 ${key} 到站分钟数不等于发车时间加累计秒数`)
    }
    const expectedSeconds = departure.departureMinutes * 60 + expectedCumulative
    if (prediction.arrivalTime !== clockOf(expectedSeconds)) errors.push(`预测 ${key} 到站时刻错误`)
    if (stop && (prediction.isDepartureStop !== stop.isDepartureStop || prediction.isReturnStop !== stop.isReturnStop)) {
      errors.push(`预测 ${key} 首发/回程标记错误`)
    }
  }

  for (const departure of departures) {
    const pattern = patternByKey.get(departure.routeKey)
    const count = predictionsByDeparture.get(departure.recordId)?.length || 0
    if (!pattern || count !== pattern.stopCount) errors.push(`预测数 ${departure.recordId} 为 ${count}，应为 ${pattern?.stopCount ?? '未知'}`)
  }
  return errors
}

module.exports = { validateData }
