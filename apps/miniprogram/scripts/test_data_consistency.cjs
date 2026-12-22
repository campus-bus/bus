const fs = require('fs')
const path = require('path')
const { validateData } = require('./lib/data_consistency.cjs')

const ROOT = path.resolve(__dirname, '..')
const FILES = ['departures.json', 'route_params.json', 'route_stops.json', 'route_paths.json', 'stations.json', 'arrival_predictions.json']
function read(dir) {
  return Object.fromEntries(FILES.map((file) => [file, JSON.parse(fs.readFileSync(path.join(ROOT, dir, file), 'utf8'))]))
}
const source = read(path.join('data', 'source'))
source['trip_overrides.json'] = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'source', 'trip_overrides.json'), 'utf8'))
const runtime = read(path.join('src', 'data'))
let pass = 0
const failures = []
function check(name, condition, detail = '') {
  if (condition) pass++
  else failures.push(`${name}${detail ? `：${detail}` : ''}`)
}
function expectInvalid(name, sourceValue, runtimeValue, expected) {
  const errors = validateData(sourceValue, runtimeValue)
  check(name, errors.some((error) => error.includes(expected)), errors.slice(0, 3).join(' / '))
}

const currentErrors = validateData(source, runtime)
check('当前六份源数据与运行数据完整一致', currentErrors.length === 0, currentErrors.slice(0, 3).join(' / '))

{
  const changed = structuredClone(runtime)
  changed['arrival_predictions.json'][0].arrivalTime = '09:59:59'
  changed['arrival_predictions.json'][0].arrivalMinutes = 599.983
  expectInvalid('篡改到站时刻与分钟必须失败', source, changed, '到站')
}
{
  const changed = structuredClone(runtime)
  changed['arrival_predictions.json'].pop()
  expectInvalid('缺少预测必须失败', source, changed, '预测数')
}
{
  const changed = structuredClone(runtime)
  changed['departures.json'][1].recordId = changed['departures.json'][0].recordId
  expectInvalid('重复发车 ID 必须失败', source, changed, 'recordId')
}
{
  const changed = structuredClone(runtime)
  const key = changed['route_params.json'][0].routeKey
  changed['route_stops.json'][key][1].name = '错误站点'
  expectInvalid('路线坐标与路线站序不一致必须失败', source, changed, '路线停靠点')
}
{
  const changedSource = structuredClone(source)
  changedSource['departures.json'][0].departureTime = '09:59:59'
  expectInvalid('源数据变化但未同步必须失败', changedSource, runtime, 'departures.json')
}
{
  const changedSource = structuredClone(source)
  const changedRuntime = structuredClone(runtime)
  changedSource['arrival_predictions.json'][0].route = '错误路线'
  changedRuntime['arrival_predictions.json'][0].route = '错误路线'
  expectInvalid('同步一致但路线名错误必须失败', changedSource, changedRuntime, '路线名')
}
{
  const changedSource = structuredClone(source)
  const changedRuntime = structuredClone(runtime)
  changedSource['arrival_predictions.json'][0].departureMinutes += 1
  changedRuntime['arrival_predictions.json'][0].departureMinutes += 1
  expectInvalid('同步一致但发车分钟错误必须失败', changedSource, changedRuntime, '发车字段')
}
{
  const changedSource = structuredClone(source)
  const changedRuntime = structuredClone(runtime)
  changedSource['arrival_predictions.json'][0].tripSeq += 1
  changedRuntime['arrival_predictions.json'][0].tripSeq += 1
  expectInvalid('同步一致但班次序号错误必须失败', changedSource, changedRuntime, '发车字段')
}

for (const [label, seconds] of [['零秒', 0], ['负数', -1]]) {
  const changedSource = structuredClone(source)
  const changedRuntime = structuredClone(runtime)
  changedSource['route_params.json'][0].stops[1].finalSegmentSeconds = seconds
  changedRuntime['route_params.json'][0].stops[1].finalSegmentSeconds = seconds
  expectInvalid(`非首发段${label}必须失败`, changedSource, changedRuntime, '非首发段秒数')
}
{
  const changed = structuredClone(source)
  changed['trip_overrides.json'] = [{ departureId: 'S0001', routeKey: 'HX1_NORMAL', segments: [{ stopSeq: 1, seconds: 999 }] }]
  expectInvalid('首站无效覆盖必须失败', changed, runtime, '首站')
}
{
  const changed = structuredClone(source)
  const seconds = changed['route_params.json'][0].stops[1].finalSegmentSeconds
  changed['trip_overrides.json'] = [{ departureId: 'S0001', routeKey: 'HX1_NORMAL', segments: [{ stopSeq: 2, seconds }, { stopSeq: 2, seconds }] }]
  expectInvalid('重复班次覆盖必须失败', changed, runtime, '重复班次覆盖')
}
{
  const changed = structuredClone(source)
  changed['trip_overrides.json'] = [{ departureId: 'S0001', routeKey: 'HX1_NORMAL', segments: [{ stopSeq: 2, seconds: 0 }] }]
  expectInvalid('非正数班次覆盖必须失败', changed, runtime, '班次覆盖秒数')
}
{
  const changedSource = structuredClone(source)
  const changedRuntime = structuredClone(runtime)
  const seconds = changedSource['route_params.json'][0].stops[1].finalSegmentSeconds
  changedSource['route_params.json'][0].stops[1].timeSegmentSeconds = { lunch: { seconds, sampleCount: 2 } }
  changedRuntime['route_params.json'] = structuredClone(changedSource['route_params.json'])
  expectInvalid('未知时段键必须失败', changedSource, changedRuntime, '未知时段')
}
{
  const changedSource = structuredClone(source)
  const changedRuntime = structuredClone(runtime)
  const seconds = changedSource['route_params.json'][0].stops[1].finalSegmentSeconds
  changedSource['route_params.json'][0].stops[1].timeSegmentSeconds = { early: { seconds, sampleCount: 1 } }
  changedRuntime['route_params.json'] = structuredClone(changedSource['route_params.json'])
  expectInvalid('时段样本数不足必须失败', changedSource, changedRuntime, '时段样本数')
}

const manualTrip = source['trip_overrides.json'].find((item) => item.departureId === 'S0128')
check('16:45接驳2路有明确的经验校准来源', manualTrip?.routeKey === 'JB2_NORMAL' && manualTrip?.source === 'manual_observation' && manualTrip?.confidence === 'manual')
const calibratedReturn = runtime['arrival_predictions.json'].find((item) => item.departureId === 'S0128' && item.stopSeq === 12)
check('S0128返程高培楼按实际经验校准到16:58:30', calibratedReturn?.cumulativeSeconds === 810 && calibratedReturn?.arrivalTime === '16:58:30' && calibratedReturn?.estimateSource === 'trip' && calibratedReturn?.estimateConfidence === 'manual', calibratedReturn)
const otherDeparture = runtime['departures.json'].find((item) => item.routeKey === 'JB2_NORMAL' && item.recordId !== 'S0128')
const otherReturn = runtime['arrival_predictions.json'].find((item) => item.departureId === otherDeparture?.recordId && item.stopSeq === 12)
check('经验覆盖不影响同路线其他班次', otherReturn?.cumulativeSeconds === 648 && otherReturn?.estimateSource === undefined, otherReturn)

console.log(`数据一致性回归：${pass} 通过，${failures.length} 失败`)
for (const failure of failures) console.log(`FAIL ${failure}`)
process.exit(failures.length ? 1 : 0)
