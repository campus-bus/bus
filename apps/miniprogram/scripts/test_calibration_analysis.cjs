const { analyze, markdown, parseRecords } = require('./analyze_calibration.cjs')
const { calibrationRows } = require('../src/utils/measurement.ts')
const { DATA_VERSION } = require('../src/config.ts')

let pass = 0
const failures = []
function assert(name, condition, detail) {
  if (condition) pass++
  else failures.push(`${name}${detail === undefined ? '' : `：${JSON.stringify(detail)}`}`)
}
const result = analyze()
assert('新增原始记录为 42 条', result.inputCount === 42, result.inputCount)
assert('当前有效新增路段为 32 条', result.validNewCount === 32, result.validNewCount)
assert('旧路线排除 10 条', result.excluded.length === 10, result.excluded.length)
assert('历史记录为 61 条、232 段', result.historyRecordCount === 61 && result.historySegmentCount === 232)
assert('历史记录不进入时段模型', result.historyTimeEligible === false)
const high = result.segments.find((item) => item.routeKey === 'JB1_NORMAL' && item.from === '高超楼' && item.to === '空天楼')
assert('高超楼→空天楼新样本完整', JSON.stringify(high?.newValues) === '[41,40,39,19]', high?.newValues)
assert('高超楼→空天楼采用 35 秒', high?.adopted === 35, high?.adopted)
const laser = result.segments.find((item) => item.routeKey === 'JB1_NORMAL' && item.from === '激光所' && item.to === '网球场')
assert('激光所→网球场新样本完整', JSON.stringify(laser?.newValues) === '[59,62,52,48]', laser?.newValues)
assert('激光所→网球场采用 55 秒', laser?.adopted === 55, laser?.adopted)
assert('路线全程目标一致', JSON.stringify(result.totals) === JSON.stringify({ HX1_NORMAL: 854, HX1_DINING: 1009, JB1_NORMAL: 981, JB2_NORMAL: 978 }), result.totals)
assert('分析保留实施前路线基线', JSON.stringify(result.patterns.map((pattern) => pattern.totalSeconds)) === JSON.stringify([827, 1009, 999, 999]), result.patterns.map((pattern) => pattern.totalSeconds))
const report = typeof markdown === 'function' ? markdown(result) : ''
assert('报告原值来自实施前快照', report.includes('| HX1_NORMAL | 827 | 854 |'), report.split('\n').filter((line) => line.includes('HX1_NORMAL |')).slice(0, 1))
assert('所有当前有效路段均为有限正数', result.segments.every((item) => Number.isFinite(item.adopted) && item.adopted > 0))
const currentSegmentKeys = new Set(['JB2_NORMAL|研究生宿舍楼|一食堂'])
const reimported = typeof parseRecords === 'function' ? parseRecords(`2026-12-19 18:42:52 班次S0158/8:10/manual/manual 数据${DATA_VERSION} 接驳2路(JB2_NORMAL) 研究生宿舍楼#1→一食堂#2 58s`, currentSegmentKeys).records : []
assert('新版导出可直接回读到分析器', reimported[0]?.time === '18:42:52' && reimported[0]?.trip?.departureId === 'S0158' && reimported[0]?.trip?.source === 'manual', reimported[0])
const unmatched = typeof parseRecords === 'function' ? parseRecords(`2026-12-19 18:42:52 班次未匹配 数据${DATA_VERSION} 接驳2路(JB2_NORMAL) 研究生宿舍楼#1→一食堂#2 58s`, currentSegmentKeys).records : []
assert('未匹配记录回读时不编造班次', unmatched[0]?.trip?.source === 'unmatched' && !unmatched[0]?.trip?.departureId, unmatched[0])
let unknownTime
try {
  unknownTime = parseRecords('2026-10-22 上车时刻未知 接驳2路(JB2_NORMAL) 研究生宿舍楼#1→一食堂#2 95s', currentSegmentKeys).records[0]
} catch {}
assert('无实际上车时刻的旧记录可回读但不能进入时段', unknownTime?.time === null && unknownTime?.seconds === 95, unknownTime)
const unknownAnalysis = analyze({ history: [], rawText: '2026-10-22 上车时刻未知 接驳2路(JB2_NORMAL) 研究生宿舍楼#1→一食堂#2 95s' })
const unknownSegment = unknownAnalysis.segments.find((item) => item.routeKey === 'JB2_NORMAL' && item.from === '研究生宿舍楼' && item.to === '一食堂')
assert('未知时刻只进入总体样本，不产生时段观察', unknownSegment?.newN === 1 && unknownSegment?.timeBandObservations?.length === 0, unknownSegment)
const water = result.segments.find((item) => item.routeKey === 'JB2_NORMAL' && item.from === '水上训练中心' && item.to === '二食堂')
const afternoon = water?.timeBandObservations?.find((item) => item.band === 'afternoon')
assert('报告保留未达标时段样本与原因', afternoon?.sampleCount === 2 && afternoon?.range === 2 && afternoon?.enabled === false && afternoon?.reasons.includes('与默认值差值不足 5 秒') && report.includes('43,45'), afternoon)
const boundary = analyze({
  history: [],
  rawText: '2026-12-19 16:59 接驳2路 军体活动中心南→水上训练中心 120s\n2026-12-19 16:59 接驳2路 水上训练中心→二食堂 45s',
})
const boundarySegment = boundary.segments.find((item) => item.routeKey === 'JB2_NORMAL' && item.from === '水上训练中心' && item.to === '二食堂')
assert('被排除段耗时仍计入后续段开始时刻', boundarySegment?.newValues?.length === 1 && boundarySegment?.timeBandObservations?.[0]?.band === 'evening', boundarySegment?.timeBandObservations)
const sampleLine = `2026-12-19 18:42:52 样本ride-1:1 班次S0158/8:10/manual/manual 数据${DATA_VERSION} 接驳2路(JB2_NORMAL) 研究生宿舍楼#1→一食堂#2 58s`
const sampleRecord = {
  id: 'ride-1', date: '2026-12-19', route: '接驳2路', routeKey: 'JB2_NORMAL',
  boarding_at: '2026-12-19 18:42:52', data_version: DATA_VERSION, created_at: 0,
  trip: { departureId: 'S0158', departureTime: '8:10', routeKey: 'JB2_NORMAL', source: 'manual', confidence: 'manual' },
  segments: [{ from: '研究生宿舍楼', to: '一食堂', seconds: 58, fromSeq: 1, toSeq: 2 }],
}
assert('每段导出稳定记录ID与段序号', calibrationRows([sampleRecord])[0] === sampleLine, calibrationRows([sampleRecord]))
const parseOptions = { patterns: result.patterns, dataVersion: DATA_VERSION }
function safeParse(text) {
  try { return parseRecords(text, currentSegmentKeys, parseOptions) } catch { return null }
}
function safeAnalyze(rawText) {
  try { return analyze({ rawText, history: [] }) } catch { return null }
}
const validParsed = safeParse(sampleLine)
assert('带当前版本的有效样本通过严格站序校验', validParsed?.records[0]?.sampleId === 'ride-1:1' && validParsed.records[0]?.dataVersion === DATA_VERSION, validParsed)
const wrongSeq = safeParse(sampleLine.replace('研究生宿舍楼#1→一食堂#2', '研究生宿舍楼#99→一食堂#100'))
assert('当前版本错误站序被排除', wrongSeq?.records.length === 0 && wrongSeq.excluded[0]?.reason.includes('站序'), wrongSeq)
const missingSeq = safeParse(sampleLine.replace('研究生宿舍楼#1→一食堂#2', '研究生宿舍楼→一食堂'))
assert('当前版本缺失站序被排除', missingSeq?.records.length === 0 && missingSeq.excluded[0]?.reason.includes('站序'), missingSeq)
const wrongVersion = safeParse(sampleLine.replace(`数据${DATA_VERSION}`, '数据2026-12-18'))
assert('其他数据版本进入人工核对', wrongVersion?.records.length === 0 && wrongVersion.excluded[0]?.reason.includes('版本'), wrongVersion)
const idempotence = [1, 2, 3].map((count) => {
  const analysis = safeAnalyze(Array(count).fill(sampleLine).join('\n'))
  const segment = analysis?.segments.find((item) => item.routeKey === 'JB2_NORMAL' && item.from === '研究生宿舍楼' && item.to === '一食堂')
  return { valid: analysis?.validNewCount, adopted: segment?.adopted, bandN: segment?.timeBandObservations?.[0]?.sampleCount }
})
assert('相同导出重复导入1/2/3次结果一致', JSON.stringify(idempotence) === JSON.stringify([
  { valid: 1, adopted: 58, bandN: 1 }, { valid: 1, adopted: 58, bandN: 1 }, { valid: 1, adopted: 58, bandN: 1 },
]), idempotence)
const legacyLine = sampleLine.replace('样本ride-1:1 ', '').replace(`数据${DATA_VERSION} `, '')
const legacyDuplicate = safeAnalyze(`${legacyLine}\n${legacyLine}`)
assert('无ID完全重复行标记疑似重复且只计一次', legacyDuplicate?.validNewCount === 1 && legacyDuplicate.excluded.some((item) => item.reason.includes('疑似重复')), legacyDuplicate?.excluded)
const anomalies = safeAnalyze([
  '2026-12-19 08:00 接驳1路(JB1_NORMAL) 高超楼→空天楼 0s',
  '2026-12-19 08:00 接驳1路(JB1_NORMAL) 高超楼→空天楼 -1s',
  '2026-12-19 08:00 接驳1路(JB1_NORMAL) 高超楼→空天楼 1801s',
].join('\n'))
const anomalySegment = anomalies?.segments.find((item) => item.routeKey === 'JB1_NORMAL' && item.from === '高超楼' && item.to === '空天楼')
assert('零秒、负数与超长样本全部隔离且不进入统计', anomalies?.validNewCount === 0 && anomalies.excluded.length === 3 && anomalySegment?.newN === 0, anomalies?.excluded)
const invalidHistory = analyze({
  rawText: '',
  history: [{ route: '接驳2路', segments: [{ from: '研究生宿舍楼', to: '一食堂', seconds: 0 }] }],
})
const invalidHistorySegment = invalidHistory?.segments.find((item) => item.routeKey === 'JB2_NORMAL' && item.from === '研究生宿舍楼' && item.to === '一食堂')
assert('历史异常样本隔离且不得污染默认参数', invalidHistorySegment?.historicalN === 0 && invalidHistorySegment?.adopted === 76 && invalidHistory.excluded.some((item) => item.reason.includes('历史')), invalidHistory?.excluded)
const nonIntegerInputs = safeAnalyze([
  '2026-12-19 08:00 接驳1路(JB1_NORMAL) 高超楼→空天楼 1.5s',
  '2026-12-19 08:00 接驳1路(JB1_NORMAL) 高超楼→空天楼 NaNs',
  '2026-12-19 08:00 接驳1路(JB1_NORMAL) 高超楼→空天楼 Infinitys',
].join('\n'))
assert('非整数和非有限数逐条隔离而不中止分析', nonIntegerInputs?.validNewCount === 0 && nonIntegerInputs.excluded.length === 3 && nonIntegerInputs.excluded.every((item) => item.reason.includes('正整数')), nonIntegerInputs?.excluded)
console.log(`校准分析测试：${pass} 通过，${failures.length} 失败`)
for (const failure of failures) console.log(`FAIL ${failure}`)
process.exit(failures.length ? 1 : 0)
