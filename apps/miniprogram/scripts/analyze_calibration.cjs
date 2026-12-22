#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { timeBandAt, shouldEnableTimeBand } = require('../src/utils/time_bands.ts')
const { segmentDurationStatus } = require('../src/utils/measurement_quality.ts')
const { DATA_VERSION } = require('../src/config.ts')

const ROOT = path.resolve(__dirname, '..')
const RAW_FILE = path.join(ROOT, 'data', 'calibration', 'manual_records_2026-12-19.txt')
const HISTORY_FILE = path.join(ROOT, 'data', 'calibration', 'history_measurements_2026-10-18.json')
const PARAMS_FILE = path.join(ROOT, 'data', 'source', 'route_params.json')
const REPORT_FILE = path.join(ROOT, 'data', 'calibration', 'analysis_2026-12-19.md')
const BEFORE_FILE = path.join(ROOT, 'data', 'calibration', 'route_params_before_2026-12-19.json')
const ROUTE_BY_NAME = {
  '环线1路': 'HX1_NORMAL',
  '就餐专线': 'HX1_DINING',
  '接驳1路': 'JB1_NORMAL',
  '接驳2路': 'JB2_NORMAL',
}

function segmentKey(routeKey, from, to) {
  return `${routeKey}|${from}|${to}`
}

function parseRecords(text, currentSegments, options = {}) {
  const records = []
  const excluded = []
  const seen = new Set()
  for (const [lineIndex, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const match = line.match(/^(?<date>\d{4}-\d{2}-\d{2})\s+(?<time>\d{2}:\d{2}(?::\d{2})?|上车时刻未知)\s+(?:样本(?<sampleId>[^\s]+)\s+)?(?:班次(?<trip>[^\s]+)\s+)?(?:数据(?<dataVersion>\d{4}-\d{2}-\d{2})\s+)?(?<route>.+?)\s+(?<from>.+?)(?:#(?<fromSeq>\d+))?→(?<to>.+?)(?:#(?<toSeq>\d+))?\s+(?<seconds>[^\s]+?)s$/)
    if (!match) throw new Error(`第 ${lineIndex + 1} 行格式无法识别: ${line}`)
    const fields = match.groups
    const routeKey = (fields.route.match(/\(([^)]+)\)/) || [])[1] || ROUTE_BY_NAME[fields.route]
    let trip
    if (fields.trip === '未匹配') {
      trip = { source: 'unmatched', confidence: 'unmatched' }
    } else if (fields.trip) {
      const [departureId, departureTime, source, confidence, extra] = fields.trip.split('/')
      if (!departureId || !departureTime || !source || !confidence || extra) {
        throw new Error(`第 ${lineIndex + 1} 行班次格式无法识别: ${fields.trip}`)
      }
      trip = { departureId, departureTime, source, confidence }
    }
    const record = {
      line: lineIndex + 1,
      date: fields.date,
      time: fields.time === '上车时刻未知' ? null : fields.time,
      routeKey,
      from: fields.from,
      to: fields.to,
      fromSeq: fields.fromSeq ? Number(fields.fromSeq) : undefined,
      toSeq: fields.toSeq ? Number(fields.toSeq) : undefined,
      seconds: Number(fields.seconds),
      sampleId: fields.sampleId,
      trip,
      dataVersion: fields.dataVersion,
    }
    const reasons = []
    let skipElapsed = false
    if (!currentSegments.has(segmentKey(routeKey, record.from, record.to))) {
      reasons.push('当前路线不存在此物理站间段，属于旧路线或已改线')
    }
    const quality = segmentDurationStatus(record.seconds)
    if (quality === 'invalid') {
      reasons.push('计时秒数必须是有限正整数')
      skipElapsed = true
    } else if (quality === 'review') {
      reasons.push('超过1800秒，需人工复核')
    }
    if (record.dataVersion) {
      const currentVersion = options.dataVersion ?? DATA_VERSION
      if (record.dataVersion !== currentVersion) {
        reasons.push(`数据版本 ${record.dataVersion} 与当前 ${currentVersion} 不符，需人工核对`)
      } else {
        const patterns = options.patterns ?? JSON.parse(fs.readFileSync(BEFORE_FILE, 'utf8'))
        const pattern = patterns.find((item) => item.routeKey === routeKey)
        const from = Number.isInteger(record.fromSeq) ? pattern?.stops[record.fromSeq - 1] : undefined
        const to = Number.isInteger(record.toSeq) ? pattern?.stops[record.toSeq - 1] : undefined
        if (!from || !to || from.stopSeq !== record.fromSeq || to.stopSeq !== record.toSeq ||
          record.toSeq !== record.fromSeq + 1 || from.currentStop !== record.from ||
          to.currentStop !== record.to || to.prevStop !== record.from) {
          reasons.push('当前版本站序、站名或相邻关系不符')
        }
      }
    }
    const fingerprint = record.sampleId
      ? `id:${record.sampleId}`
      : ['legacy', record.date, record.time, record.routeKey, record.from, record.to,
        record.fromSeq, record.toSeq, record.seconds, record.trip?.departureId, record.trip?.source].join('|')
    if (seen.has(fingerprint)) {
      reasons.push(record.sampleId ? `重复样本ID ${record.sampleId}，已去重` : '疑似重复的无ID记录，需人工确认是否重复导入')
      skipElapsed = true
    }
    seen.add(fingerprint)
    if (reasons.length) excluded.push({ ...record, reason: reasons.join('；'), skipElapsed })
    else records.push(record)
  }
  return { records, excluded }
}

function estimate(values) {
  if (!values.length) return { value: null, method: '无实测，保留现值' }
  const sorted = [...values].sort((a, b) => a - b)
  if (sorted.length >= 5) {
    const trimmed = sorted.slice(1, -1)
    return {
      value: Math.round(trimmed.reduce((sum, value) => sum + value, 0) / trimmed.length),
      method: `N=${sorted.length}，去 ${sorted[0]}s/${sorted[sorted.length - 1]}s 后取均值`,
    }
  }
  return {
    value: Math.round(sorted.reduce((sum, value) => sum + value, 0) / sorted.length),
    method: `N=${sorted.length}，直接取均值`,
  }
}

function observeTimeBands(defaultSeconds, bandValues) {
  return Object.entries(bandValues).map(([band, values]) => {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    const range = Math.max(...values) - Math.min(...values)
    const difference = Math.abs(mean - defaultSeconds)
    const relativeDifference = defaultSeconds > 0 ? difference / defaultSeconds : null
    const enabled = shouldEnableTimeBand(defaultSeconds, values)
    const reasons = []
    if (values.length < 2) reasons.push('样本不足 2 条')
    if (values.some((value) => !Number.isFinite(value) || value <= 0)) reasons.push('样本秒数无效')
    if (!(defaultSeconds > 0)) reasons.push('路线默认秒数无效')
    if (range > 15) reasons.push('极差超过 15 秒')
    if (difference < 5) reasons.push('与默认值差值不足 5 秒')
    if (relativeDifference === null || relativeDifference < 0.1) reasons.push('与默认值差值不足 10%')
    return {
      band, values: [...values], sampleCount: values.length, seconds: Math.round(mean), range,
      difference, relativeDifference, enabled, reasons,
      confidence: 'medium', source: 'current_direct_measured',
    }
  })
}

function analyze(options = {}) {
  const patterns = JSON.parse(fs.readFileSync(BEFORE_FILE, 'utf8'))
  const history = options.history ?? JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'))
  const currentSegments = new Map()
  for (const pattern of patterns) {
    for (const stop of pattern.stops.slice(1)) {
      currentSegments.set(segmentKey(pattern.routeKey, stop.prevStop, stop.currentStop), { pattern, stop })
    }
  }
  const rawText = options.rawText ?? fs.readFileSync(RAW_FILE, 'utf8')
  const parsed = parseRecords(rawText, currentSegments, {
    patterns, dataVersion: options.dataVersion ?? DATA_VERSION,
  })
  const stats = new Map()
  function add(key, kind, value) {
    const item = stats.get(key) || { old: [], new: [], bandValues: {}, bandTripKeys: {} }
    item[kind].push(value)
    stats.set(key, item)
    return item
  }
  const historyExcluded = []
  for (const [recordIndex, record] of history.entries()) {
    const routeKey = ROUTE_BY_NAME[record.route]
    for (const [segmentIndex, segment] of record.segments.entries()) {
      const key = segmentKey(routeKey, segment.from, segment.to)
      if (!currentSegments.has(key)) continue
      const quality = segmentDurationStatus(segment.seconds)
      if (quality !== 'valid') {
        historyExcluded.push({
          line: `H${recordIndex + 1}.${segmentIndex + 1}`,
          date: record.date || '历史记录', routeKey, from: segment.from, to: segment.to, seconds: segment.seconds,
          reason: quality === 'invalid' ? '历史样本计时必须是有限正整数' : '历史样本超过1800秒，需人工复核',
        })
        continue
      }
      add(key, 'old', segment.seconds)
    }
  }

  function recordGroupKey(record) {
    if (record.sampleId) return `sample|${record.sampleId.replace(/:\d+$/, '')}`
    return record.time
      ? `${record.date}|${record.time}|${record.routeKey}`
      : `unknown|${record.line}|${record.routeKey}`
  }
  const trips = new Map()
  const fullRecords = [...parsed.records, ...parsed.excluded].sort((a, b) => a.line - b.line)
  for (const record of fullRecords) {
    const key = recordGroupKey(record)
    const list = trips.get(key) || []
    list.push(record)
    trips.set(key, list)
  }
  for (const trip of trips.values()) {
    let elapsed = 0
    for (const record of trip) {
      const key = segmentKey(record.routeKey, record.from, record.to)
      if (currentSegments.has(key) && !record.reason) {
        const item = add(key, 'new', record.seconds)
        if (record.time) {
          const [hours, minutes, seconds = 0] = record.time.split(':').map(Number)
          const band = timeBandAt(hours * 60 + minutes + seconds / 60 + elapsed / 60)
          if (band) {
            const sampleKey = `${recordGroupKey(record)}|${record.fromSeq ?? record.from}|${record.toSeq ?? record.to}`
            const values = (item.bandValues[band.key] ||= [])
            const seenTrips = (item.bandTripKeys[band.key] ||= new Set())
            if (!seenTrips.has(sampleKey)) {
              seenTrips.add(sampleKey)
              values.push(record.seconds)
            }
          }
        }
      }
      if (!record.skipElapsed) elapsed += record.seconds
    }
  }

  const segments = []
  for (const [key, current] of currentSegments) {
    const item = stats.get(key) || { old: [], new: [], bandValues: {} }
    const combined = [...item.old, ...item.new]
    const result = estimate(combined)
    const adopted = result.value === null ? current.stop.finalSegmentSeconds : result.value
    const timeBandObservations = observeTimeBands(adopted, item.bandValues)
    const timeBandSuggestions = timeBandObservations.filter((observation) => observation.enabled)
    segments.push({
      key,
      routeKey: current.pattern.routeKey,
      from: current.stop.prevStop,
      to: current.stop.currentStop,
      current: current.stop.finalSegmentSeconds,
      historicalValues: item.old,
      newValues: item.new,
      historicalN: item.old.length,
      newN: item.new.length,
      combinedN: combined.length,
      adopted,
      method: result.method,
      timeBandObservations,
      timeBandSuggestions,
    })
  }
  const baselineTotals = Object.fromEntries(patterns.map((pattern) => [pattern.routeKey, pattern.totalSeconds]))
  const totals = Object.fromEntries(patterns.map((pattern) => [
    pattern.routeKey,
    segments.filter((item) => item.routeKey === pattern.routeKey)
      .reduce((sum, item) => sum + item.adopted, 0),
  ]))
  return {
    patterns,
    baselineTotals,
    segments,
    totals,
    inputCount: parsed.records.length + parsed.excluded.length,
    validNewCount: parsed.records.length,
    excluded: [...parsed.excluded, ...historyExcluded],
    historyExcludedCount: historyExcluded.length,
    historyRecordCount: history.length,
    historySegmentCount: history.reduce((sum, record) => sum + record.segments.length, 0),
    historyTimeEligible: false,
  }
}

function applyAnalysis(result) {
  const byKey = new Map(result.segments.map((segment) => [segment.key, segment]))
  for (const pattern of result.patterns) {
    let cumulative = 0
    for (const stop of pattern.stops) {
      if (stop.stopSeq === 1) {
        cumulative = 0
        stop.cumulativeSeconds = 0
        continue
      }
      const segment = byKey.get(segmentKey(pattern.routeKey, stop.prevStop, stop.currentStop))
      if (!segment) throw new Error(`找不到校准段: ${pattern.routeKey} ${stop.prevStop}→${stop.currentStop}`)
      stop.finalSegmentSeconds = segment.adopted
      cumulative += segment.adopted
      stop.cumulativeSeconds = cumulative
      for (const suggestion of segment.timeBandSuggestions) {
        stop.timeSegmentSeconds ||= {}
        stop.timeSegmentSeconds[suggestion.band] = {
          seconds: suggestion.seconds,
          sampleCount: suggestion.sampleCount,
          confidence: suggestion.confidence,
          source: suggestion.source,
        }
      }
    }
    pattern.totalSeconds = cumulative
  }
  fs.writeFileSync(PARAMS_FILE, JSON.stringify(result.patterns, null, 2) + '\n', 'utf8')
  return result.totals
}

function markdown(result) {
  const lines = [
    '# 路段校准分析报告',
    '',
    '日期：2026-12-19',
    '',
    '## 输入与筛选',
    '',
    `- 新增原始记录：${result.inputCount} 条；当前有效：${result.validNewCount} 条；旧路线排除：${result.excluded.length} 条。`,
    `- 历史记录：${result.historyRecordCount} 条、${result.historySegmentCount} 个原始路段。`,
    `- 历史异常样本排除：${result.historyExcludedCount} 条；原始输入和排除原因保留。`,
    '- 历史记录的上车时刻为空，只用于总体校准，不用于时段分类。',
    '- 统计键为当前 routeKey + 上车站 + 下车站；接驳双向不混合。',
    '- N≥5 去最小值和最大值后取均值；N=1–4 直接取均值；N=0 保留现值。',
    '',
    '## 路线全程',
    '',
    '| 路线 | 原全程秒数 | 重估全程秒数 |',
    '|---|---:|---:|',
  ]
  for (const pattern of result.patterns) {
    lines.push(`| ${pattern.routeKey} | ${result.baselineTotals[pattern.routeKey]} | ${result.totals[pattern.routeKey]} |`)
  }
  lines.push('', '## 逐路段对照', '',
    '| 路线 | 路段 | 原值 | 历史N | 新增N | 合并N | 采用值 | 方法 | 时段覆盖 |',
    '|---|---|---:|---:|---:|---:|---:|---|---|')
  for (const segment of result.segments) {
    const bands = segment.timeBandObservations.length
      ? segment.timeBandObservations.map((item) => `${item.band}=[${item.values.join(',')}]s；N=${item.sampleCount}；均值${item.seconds}s；极差${item.range}s；差值${item.difference}s/${item.relativeDifference === null ? '—' : `${(item.relativeDifference * 100).toFixed(1)}%`}；${item.enabled ? '启用' : `未启用：${item.reasons.join('；')}`}`).join('<br>')
      : '无直接时段样本'
    lines.push(`| ${segment.routeKey} | ${segment.from}→${segment.to} | ${segment.current} | ${segment.historicalN} | ${segment.newN} | ${segment.combinedN} | ${segment.adopted} | ${segment.method} | ${bands} |`)
  }
  lines.push('', '## 排除项', '', '以下记录只保留在原始输入中，不参与当前路线参数：', '',
    '| 行号 | 日期 | 路线 | 路段 | 秒数 | 原因 |', '|---:|---|---|---|---:|---|')
  for (const item of result.excluded) {
    lines.push(`| ${item.line} | ${item.date} | ${item.routeKey || '未知'} | ${item.from}→${item.to} | ${item.seconds} | ${item.reason} |`)
  }
  lines.push('', '## 时段口径', '',
    '时段覆盖需要至少 2 条可靠当前直接样本、段内极差不超过 15 秒，并且与重估默认值的差值同时达到 5 秒和 10%。未达标时仅保留观察记录，不修改运行参数。',
    '仅具有实际依据的上车时刻进入时段模型；未知上车时刻的旧记录只进入总体样本。被排除段的耗时仍计入后续段开始时刻，但不作为参数样本。所有时段观察均列出样本、N、均值、极差、差值和未启用原因。',
    '')
  return lines.join('\n')
}

function main() {
  const result = analyze()
  if (process.argv.includes('--apply')) applyAnalysis(result)
  fs.writeFileSync(REPORT_FILE, markdown(result), 'utf8')
  new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(REPORT_FILE))
  console.log(JSON.stringify({
    inputCount: result.inputCount,
    validNewCount: result.validNewCount,
    excluded: result.excluded.length,
    historyRecords: result.historyRecordCount,
    historySegments: result.historySegmentCount,
    totals: result.totals,
    timeBandOverrides: result.segments.reduce((sum, item) => sum + item.timeBandSuggestions.length, 0),
    applied: process.argv.includes('--apply'),
    report: path.relative(ROOT, REPORT_FILE),
  }, null, 2))
}

if (require.main === module) main()

module.exports = { analyze, applyAnalysis, markdown, parseRecords }
