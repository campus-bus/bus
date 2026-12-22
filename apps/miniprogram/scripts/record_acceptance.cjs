#!/usr/bin/env node
const automator = require('miniprogram-automator')

const results = []
let mp

function pass(name, detail) {
  results.push(name)
  console.log(`PASS ${name}${detail === undefined ? '' : `：${JSON.stringify(detail)}`}`)
}
function assert(name, condition, detail) {
  if (!condition) throw new Error(`${name}${detail === undefined ? '' : `：${JSON.stringify(detail)}`}`)
  pass(name, detail)
}
async function deadline(ms, operation) {
  let timer
  return Promise.race([
    Promise.resolve().then(operation),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('记录验收整体超时')), ms) }),
  ]).finally(() => clearTimeout(timer))
}
async function waitFor(label, predicate, timeout = 10000) {
  const end = Date.now() + timeout
  let lastError = ''
  while (Date.now() < end) {
    try {
      const value = await predicate()
      if (value) return value
    } catch (error) {
      lastError = error.message
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`等待超时：${label}${lastError ? `；${lastError}` : ''}`)
}
async function pageAt(pathname) {
  await waitFor(pathname, async () => (await mp.currentPage()).path === pathname)
  return mp.currentPage()
}
async function texts(page, selector) {
  const nodes = await page.$$(selector)
  const values = []
  for (const node of nodes) values.push(String(await node.text()).trim())
  return values
}
async function tapText(page, selector, text) {
  const target = await waitFor(`${selector}:${text}`, async () => {
    for (const node of await page.$$(selector)) {
      if (String(await node.text()).trim() === text) return node
    }
    return null
  })
  await target.tap()
}
async function readStorage(key) {
  return mp.callWxMethod('getStorageSync', key)
}

async function run() {
  mp = await deadline(15000, () => automator.connect({
    wsEndpoint: process.env.AUTO_WS || 'ws://127.0.0.1:9420',
  }))
  const expectedId = process.env.EXPECTED_DEPARTURE_ID || ''
  const expectedRecordId = process.env.EXPECTED_RECORD_ID || ''
  const expectedRouteKey = process.env.EXPECTED_ROUTE_KEY || 'JB2_NORMAL'
  const expectedSource = process.env.EXPECTED_TRIP_SOURCE || 'manual'
  const expectedFrom = process.env.EXPECTED_FROM || '研究生宿舍楼'
  const expectedTo = process.env.EXPECTED_TO || (expectedRouteKey === 'HX1_NORMAL' ? '东门' : '一食堂')
  if (!['manual', 'unmatched'].includes(expectedSource)) throw new Error('原生核验仅支持 manual 或 unmatched 班次来源')
  const raw = await readStorage('measurement_history_v1')
  const list = raw ? JSON.parse(raw) : []
  const saved = Array.isArray(list) ? list.find((record) =>
    record.routeKey === expectedRouteKey &&
    record.trip?.source === expectedSource &&
    (!expectedId || record.trip.departureId === expectedId) &&
    (!expectedRecordId || record.id === expectedRecordId)) : null
  if (!saved) {
    throw new Error('没有找到待验收的原生记录。请在微信开发者工具中真实选择班次、计时并在确认弹窗中提交，再运行此只读核验。')
  }
  assert('记录路线键正确', saved.routeKey === expectedRouteKey, saved.routeKey)
  assert('记录站序正确', saved.segments[0]?.fromSeq === 1 && saved.segments[0]?.toSeq === 2, saved.segments[0])
  assert('记录路段正确', saved.segments[0]?.from === expectedFrom && saved.segments[0]?.to === expectedTo, saved.segments[0])
  assert('秒级上车时间落盘', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(saved.boarding_at), saved.boarding_at)
  const { DATA_VERSION } = await import('../src/config.ts')
  assert('数据版本落盘', saved.data_version === DATA_VERSION, saved.data_version)
  assert('班次来源与置信度落盘', saved.trip?.source === expectedSource &&
    saved.trip?.confidence === expectedSource && saved.trip?.routeKey === expectedRouteKey &&
    (expectedSource === 'manual' ? !!saved.trip?.departureId : !saved.trip?.departureId), saved.trip)
  assert('指定班次落盘', !expectedId || saved.trip.departureId === expectedId, saved.trip.departureId)
  assert('指定记录 ID 一致', !expectedRecordId || saved.id === expectedRecordId, saved.id)

  const { calibrationRows } = await import('../src/utils/measurement.ts')
  const exported = calibrationRows([saved])
  const tripText = expectedSource === 'manual'
    ? `班次${saved.trip.departureId}/${saved.trip.departureTime}/manual/manual`
    : '班次未匹配'
  assert('真实记录导出包含秒级时间、班次和版本', exported.length === saved.segments.length && exported.every((line) =>
    line.includes(saved.boarding_at) && line.includes(tripText) && line.includes(`数据${saved.data_version}`)), exported)
  assert('真实记录导出包含唯一样本身份', exported.every((line, index) => line.includes(`样本${saved.id}:${index + 1}`)), exported)
  const { parseRecords } = require('./analyze_calibration.cjs')
  const patterns = require('../data/source/route_params.json')
  const currentSegments = new Map()
  for (const pattern of patterns) {
    for (const stop of pattern.stops.slice(1)) {
      currentSegments.set(`${pattern.routeKey}|${stop.prevStop}|${stop.currentStop}`, { pattern, stop })
    }
  }
  const reimported = parseRecords(exported.join('\n'), currentSegments, { patterns, dataVersion: saved.data_version })
  assert('真实导出可由当前分析器完整回读', reimported.records.length === saved.segments.length && reimported.excluded.length === 0, reimported.excluded)

  assert('维护者状态允许读取历史页', await readStorage('dev_unlocked') === '1')
  let page = await mp.currentPage()
  if (page.path !== 'pages/record/record') await mp.navigateTo('/pages/record/record')
  page = await pageAt('pages/record/record')
  await tapText(page, '.top-tab', '我的记录')
  await waitFor('历史记录渲染', async () => (await texts(page, '.history-card')).some((text) => text.includes(saved.boarding_at)))
  const historyTrips = await texts(page, '.history-trip')
  const expectedHistory = expectedSource === 'manual'
    ? `班次 ${saved.trip.departureId} · ${saved.trip.departureTime} 发车 · 人工选择`
    : '班次未匹配'
  assert('历史卡片显示相同班次状态', historyTrips.includes(expectedHistory), historyTrips)
  assert('历史与复制入口渲染', (await texts(page, '.copy-btn')).some((text) => text.includes('复制全部记录')))
  console.log('原生记录只读核验完成；未修改历史、权限状态或系统剪贴板。')
}

async function main() {
  try {
    await deadline(60000, run)
    console.log(JSON.stringify({ status: 'ok', scope: 'native-real-action-readback', checks: results.length, results }, null, 2))
  } catch (error) {
    console.error(error && error.stack ? error.stack : error)
    console.error(JSON.stringify({ status: 'fail', completed: results }, null, 2))
    process.exitCode = 1
  } finally {
    if (mp) await Promise.race([mp.disconnect(), new Promise((resolve) => setTimeout(resolve, 5000))])
  }
}
main()
