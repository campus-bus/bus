import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const load = async (file) => {
  try { return await import(pathToFileURL(path.join(ROOT, file)).href) } catch { return {} }
}
const station = await load('src/utils/station_group.ts')
const ride = await load('src/utils/ride_rank.ts')
const stopSeq = await load('src/utils/stop_seq.ts')
const plan = await load('src/utils/plan_window.ts')
const countdown = await load('src/utils/countdown.ts')
const weather = await load('src/utils/weather_policy.ts')
const measurement = await load('src/utils/measurement.ts')
const locationModule = await load('src/stores/location.ts')
const pinia = await import('pinia')

let pass = 0
const failures = []
function assert(name, condition, detail = '') {
  if (condition) { pass++; return }
  failures.push(`${name}${detail ? `：${detail}` : ''}`)
}
function has(module, name) {
  const ok = typeof module[name] === 'function'
  assert(`存在 ${name}()`, ok)
  return ok
}

if (has(ride, 'selectBoardOption')) {
  const options = [{ boardMinutes: (7 * 3600 + 45) / 60, walkSeconds: 40, boardTier: 0 }]
  const early = ride.selectBoardOption(options, 7 * 3600)
  const late = ride.selectBoardOption(options, 7 * 3600 + 30)
  assert('07:40:00 剩余45秒/步行40秒为可上车', early.boardTier === ride.BOARD_TIER.REACHABLE, early.boardTier)
  assert('07:40:30 剩余15秒/步行40秒为来不及', late.boardTier === ride.BOARD_TIER.TOO_LATE, late.boardTier)
  assert('来不及状态同步到警示', late.walkWarning === true)
  const alternatives = [
    { id: 'near-passed', boardMinutes: (7 * 3600) / 60, walkSeconds: 10 },
    { id: 'far-reachable', boardMinutes: (7 * 3600 + 300) / 60, walkSeconds: 200 },
  ]
  assert('同一班次改选仍可上车的候选站', ride.selectBoardOption(alternatives, 7 * 3600 + 1).id === 'far-reachable')
  assert('空候选不猜测', ride.selectBoardOption([], 0) === null)
}

if (has(stopSeq, 'stopEventKey')) {
  const a = stopSeq.stopEventKey('S0073', 0, 6)
  const b = stopSeq.stopEventKey('S0073', 0, 14)
  assert('同名站两次停靠生成不同卡片 key', a !== b, `${a} / ${b}`)
  assert('相同停靠事件 key 稳定', a === stopSeq.stopEventKey('S0073', 0, 6))
}

if (has(plan, 'filterCatchableResults')) {
  const items = [{ id: 'expired', boardMinutes: 7 * 60 + 50 }, { id: 'valid', boardMinutes: 8 * 60 + 10 }]
  const later = plan.filterCatchableResults(items, true, 8 * 3600)
  assert('今天的行程随时间排除已错过班次', later.length === 1 && later[0].id === 'valid')
  assert('未来日期不按当前时刻删除', plan.filterCatchableResults(items, false, 8 * 3600).length === 2)
}

if (has(countdown, 'visibleArrivals')) {
  const now = 7 * 3600 + 45 * 60 + 46
  const list = [
    { id: 'expired', arrivalMinutes: (7 * 3600 + 40 * 60 + 45) / 60 },
    ...Array.from({ length: 7 }, (_, i) => ({ id: `future-${i}`, arrivalMinutes: (now + 600 + i) / 60 })),
  ]
  const visible = countdown.visibleArrivals(list, now, 6)
  assert('过站301秒条目被移除', visible.every((item) => item.id !== 'expired'))
  assert('过滤后再截取且后续班次补位', visible.length === 6 && visible[0].id === 'future-0')
}

const predictions = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'source', 'arrival_predictions.json'), 'utf8'))
const research = predictions.filter((item) => item.stopName === '研究生宿舍楼')
if (has(station, 'shouldIncludeStopEvent')) {
  const nearby = research.filter((item) => station.shouldIncludeStopEvent(item, 'nearby'))
  const selected = research.filter((item) => station.shouldIncludeStopEvent(item, 'selected'))
  const map = research.filter((item) => station.shouldIncludeStopEvent(item, 'map'))
  assert('默认附近视图仍过滤首发与回程', nearby.length === 0, nearby.length)
  assert('手动选择发车站可看到首发且不含回程终点', selected.length === 159 && selected.every((item) => item.isDepartureStop), selected.length)
  assert('地图保留完整首发与回程事件', map.length === research.length, map.length)
}

if (has(weather, 'weatherFreshnessAt')) {
  const now = Date.UTC(2026, 11, 19, 12)
  assert('一小时内天气为 fresh', weather.weatherFreshnessAt(now - 1000, now) === 'fresh')
  assert('超过一小时但六小时内为 stale', weather.weatherFreshnessAt(now - 3600001, now) === 'stale')
  assert('超过六小时为 expired', weather.weatherFreshnessAt(now - 21600001, now) === 'expired')
  assert('未来时间戳和无效时间戳不使用', weather.weatherFreshnessAt(now + 1, now) === 'expired' && weather.weatherFreshnessAt(0, now) === 'expired')
}

if (has(measurement, 'measurementDate')) {
  const boarding = new Date(2026, 11, 31, 23, 50).getTime()
  assert('记录日期来自上车日而非次日提交', measurement.measurementDate(boarding) === '2026-12-31')
}

if (has(locationModule, 'useLocationStore')) {
  pinia.setActivePinia(pinia.createPinia())
  const store = locationModule.useLocationStore()
  store.setUserLocation(28.25, 113.05)
  store.setPermissionDenied(true)
  assert('明确撤销定位权限时清除旧坐标', store.userLat === null && store.userLng === null)
  assert('权限拒绝标记保留', store.permissionDenied === true)
}

assert('临近到站明确标注预计', countdown.arrivalCountdown(10).label === '预计即将到站', countdown.arrivalCountdown(10).label)
assert('过站明确标注预计', countdown.arrivalCountdown(-100).label === '预计已过站', countdown.arrivalCountdown(-100).label)
assert('临近发车明确标注预计', countdown.departureCountdown(10).label === '预计即将发车', countdown.departureCountdown(10).label)
assert('已过发车明确标注预计', countdown.departureCountdown(-100).label === '预计已发车', countdown.departureCountdown(-100).label)

const geoSource = fs.readFileSync(path.join(ROOT, 'src', 'composables', 'useGeolocation.ts'), 'utf8')
const appShowBody = geoSource.slice(geoSource.indexOf('wx.onAppShow?.('))
const pauseIndex = appShowBody.indexOf('watchMachine.setWant(false)')
const foregroundIndex = appShowBody.indexOf('watchMachine.setForeground(true)')
const initIndex = appShowBody.indexOf('init(false)')
assert('回前台先暂停自动恢复并复核真实授权', pauseIndex >= 0 && pauseIndex < foregroundIndex && foregroundIndex < initIndex)
assert('授权成功与失败回调均只接受最新请求', /const requestId = \+\+authRequestId/.test(geoSource) && (geoSource.match(/if \(requestId !== authRequestId\) return/g) || []).length === 2)
const recordSource = fs.readFileSync(path.join(ROOT, 'src', 'pages', 'record', 'record.vue'), 'utf8')
assert('未上车时使用当前日期而非上次上车日', recordSource.includes('timingActive.value ? new Date(uploadStore.boardingTime) : getNow()'))

console.log(`报告修复回归：${pass} 通过，${failures.length} 失败`)
for (const failure of failures) console.log(`FAIL ${failure}`)
process.exit(failures.length ? 1 : 0)
