import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
async function load(file) {
  try { return await import(pathToFileURL(path.join(ROOT, file)).href) } catch { return {} }
}
const measurement = await load('src/utils/measurement.ts')
const inference = await load('src/utils/trip_inference.ts')
const bands = await load('src/utils/time_bands.ts')
const quality = await load('src/utils/measurement_quality.ts')
let pass = 0
const failures = []
function assert(name, condition, detail = '') {
  if (condition) pass++
  else failures.push(`${name}${detail !== '' ? `：${JSON.stringify(detail)}` : ''}`)
}
function has(module, name) {
  const ok = typeof module[name] === 'function'
  assert(`存在 ${name}()`, ok)
  return ok
}

if (has(measurement, 'localDateTimeOf')) {
  const ts = new Date(2026, 11, 31, 23, 59, 58).getTime()
  assert('本地日期时间精确到秒', measurement.localDateTimeOf(ts) === '2026-12-31 23:59:58')
  assert('记录日期使用上车日', measurement.measurementDate(ts) === '2026-12-31')
}

const departures = [
  { recordId: 'S1', routeKey: 'JB1_NORMAL', dateType: 'weekday', departureTime: '07:35', departureMinutes: 455 },
  { recordId: 'S2', routeKey: 'JB1_NORMAL', dateType: 'weekday', departureTime: '07:40', departureMinutes: 460 },
  { recordId: 'S3', routeKey: 'JB2_NORMAL', dateType: 'weekday', departureTime: '07:45', departureMinutes: 465 },
]
const predictions = [
  { departureId: 'S1', routeKey: 'JB1_NORMAL', dateType: 'weekday', stopSeq: 1, arrivalMinutes: 455, arrivalTime: '07:35:00' },
  { departureId: 'S1', routeKey: 'JB1_NORMAL', dateType: 'weekday', stopSeq: 10, arrivalMinutes: 480, arrivalTime: '08:00:00' },
  { departureId: 'S2', routeKey: 'JB1_NORMAL', dateType: 'weekday', stopSeq: 10, arrivalMinutes: 480.5, arrivalTime: '08:00:30' },
  { departureId: 'S3', routeKey: 'JB2_NORMAL', dateType: 'weekday', stopSeq: 10, arrivalMinutes: 490, arrivalTime: '08:10:00' },
]
function inferAt(clock, stopSeq = 10, routeKey = 'JB1_NORMAL', list = predictions) {
  const [h, m, s = 0] = clock.split(':').map(Number)
  return inference.inferTrip({
    routeKey, stopSeq, boardingAt: new Date(2026, 11, 19, h, m, s).getTime(),
    dateType: 'weekday', departures, predictions: list,
  })
}
if (has(inference, 'inferTrip')) {
  const first = inferAt('07:35:20', 1)
  assert('首站可匹配当前班次', first?.departureId === 'S1' && first.confidence === 'high', first)
  const middle = inferAt('08:00:30', 10, 'JB1_NORMAL', predictions.filter((p) => p.departureId === 'S1'))
  assert('中途站按当前站预测匹配', middle?.departureId === 'S1' && middle.predictedBoardTime === '08:00:00', middle)
  assert('提前120秒仍在可接受窗口', inferAt('07:58:00', 10, 'JB1_NORMAL', predictions.filter((p) => p.departureId === 'S1'))?.confidence === 'high')
  assert('晚到900秒为低置信度', inferAt('08:15:00', 10, 'JB1_NORMAL', predictions.filter((p) => p.departureId === 'S1'))?.confidence === 'low')
  assert('超过晚到窗口不匹配', inferAt('08:15:01', 10, 'JB1_NORMAL', predictions.filter((p) => p.departureId === 'S1')) === null)
  const ambiguous = inferAt('08:00:15')
  assert('候选接近时标出歧义并降为 low', ambiguous?.ambiguous === true && ambiguous.confidence === 'low', ambiguous)
  assert('路线不符时不匹配', inferAt('08:00:00', 10, 'JB1_NORMAL', predictions.filter((p) => p.departureId === 'S3')) === null)
}

if (has(bands, 'timeBandAt')) {
  const expected = [[8 * 60, 'early'], [9 * 60 + 30, 'morning'], [12 * 60, 'midday'], [15 * 60, 'afternoon'], [18 * 60, 'evening'], [23 * 60, 'night'], [6 * 60, 'night']]
  for (const [minutes, key] of expected) assert(`时段 ${minutes}→${key}`, bands.timeBandAt(minutes)?.key === key, bands.timeBandAt(minutes))
}
if (has(bands, 'shouldEnableTimeBand')) {
  assert('时段只有一样本不启用', !bands.shouldEnableTimeBand(50, [30]))
  assert('稳定但差异不足不启用', !bands.shouldEnableTimeBand(50, [48, 49]))
  assert('波动过大不启用', !bands.shouldEnableTimeBand(30, [40, 60]))
  assert('样本数稳定且差异达标才启用', bands.shouldEnableTimeBand(50, [40, 41]))
}
if (has(bands, 'resolveSegmentSeconds')) {
  const stop = {
    stopSeq: 5,
    finalSegmentSeconds: 50,
    timeSegmentSeconds: { afternoon: { seconds: 40, sampleCount: 2, confidence: 'medium' } },
  }
  const tripOverrides = [{ departureId: 'S1', routeKey: 'JB1_NORMAL', segments: [{ stopSeq: 5, seconds: 33 }], confidence: 'manual', source: 'manual' }]
  const base = bands.resolveSegmentSeconds({ departureId: 'S1', stop, departureMinutes: 8 * 60, cumulativeSeconds: 0, tripOverrides: [] })
  assert('无覆盖使用路线默认值', base.seconds === 50 && base.source === 'route', base)
  const byBand = bands.resolveSegmentSeconds({ departureId: 'S2', stop, departureMinutes: 14 * 60, cumulativeSeconds: 0, tripOverrides: [] })
  assert('时段覆盖生效', byBand.seconds === 40 && byBand.timeBand === 'afternoon' && byBand.source === 'time_band', byBand)
  const byTrip = bands.resolveSegmentSeconds({ departureId: 'S1', stop, departureMinutes: 14 * 60, cumulativeSeconds: 0, tripOverrides })
  assert('具体班次覆盖优先于时段和默认值', byTrip.seconds === 33 && byTrip.source === 'trip' && byTrip.confidence === 'manual', byTrip)
}

if (has(quality, 'segmentDurationStatus')) {
  assert('零秒计时无效', quality.segmentDurationStatus(0) === 'invalid')
  assert('负数计时无效', quality.segmentDurationStatus(-1) === 'invalid')
  assert('一秒为有效最小计时', quality.segmentDurationStatus(1) === 'valid')
  assert('1800秒仍属于有效范围', quality.segmentDurationStatus(1800) === 'valid')
  assert('超过1800秒需要人工复核', quality.segmentDurationStatus(1801) === 'review')
  assert('非有限数计时无效', quality.segmentDurationStatus(NaN) === 'invalid')
  assert('非整数计时无效', quality.segmentDurationStatus(1.5) === 'invalid')
}

if (has(inference, 'tripStatusTextOf')) {
  const unmatched = { departureId: '', departureTime: '', routeKey: 'HX1_NORMAL', source: 'unmatched', confidence: 'unmatched' }
  assert('无排班时明确说明原因且允许未匹配记录', inference.tripStatusTextOf(unmatched, 0).includes('当天该线路未安排班次') && inference.tripStatusTextOf(unmatched, 0).includes('未匹配'))
  assert('有排班但未匹配时保留人工选择提示', inference.tripStatusTextOf(unmatched, 3) === '未匹配班次，请人工选择')
  assert('已有班次人工选择文案保持', inference.tripStatusTextOf({ departureId: 'S1', departureTime: '7:30', routeKey: 'HX1_NORMAL', source: 'manual', confidence: 'manual' }, 3).includes('人工选择'))
}

if (has(measurement, 'calibrationRows')) {
  const oldRows = measurement.calibrationRows([{ date: '2026-10-22', route: '环线1路', depart_time: '7:30', created_at: 0, segments: [{ from: '研究生宿舍楼', to: '东门', seconds: 67 }] }])
  assert('旧记录保持分钟回退且不伪造班次', oldRows[0].startsWith('2026-10-22 07:30') && !oldRows[0].includes('班次'), oldRows)
  const newRows = measurement.calibrationRows([{
    date: '2026-12-18', route: '接驳1路', routeKey: 'JB1_NORMAL', boarding_at: '2026-12-18 16:25:30', data_version: '2026-12-19',
    trip: { departureId: 'S0073', departureTime: '07:35', routeKey: 'JB1_NORMAL', source: 'auto', confidence: 'high' },
    created_at: 0, segments: [{ from: '高超楼', to: '空天楼', seconds: 41, fromSeq: 10, toSeq: 11 }],
  }])
  assert('新记录导出秒级上车时间、班次和数据版本', newRows[0].includes('2026-12-18 16:25:30') && newRows[0].includes('S0073') && newRows[0].includes('2026-12-19'), newRows)
}

console.log(`校准模型测试：${pass} 通过，${failures.length} 失败`)
for (const failure of failures) console.log(`FAIL ${failure}`)
process.exit(failures.length ? 1 : 0)
