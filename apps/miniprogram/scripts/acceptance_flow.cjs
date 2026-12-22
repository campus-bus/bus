#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')

const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, '.probe')
const WS = process.env.AUTO_WS || 'ws://127.0.0.1:9420'
const CURRENT_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
const DEPARTURES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/source/departures.json'), 'utf8'))
const results = []
let mp

function pass(name, detail) {
  results.push({ name, detail })
  console.log(`PASS ${name}${detail === undefined ? '' : `：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}
function assert(name, condition, detail) {
  if (!condition) throw new Error(`${name} 失败${detail ? `：${JSON.stringify(detail)}` : ''}`)
  pass(name, detail)
}
function deadline(ms, label) {
  let timer
  return Promise.race([
    Promise.resolve().then(() => label()),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('操作硬超时')), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}
async function waitFor(label, predicate, timeout = 12000) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    try {
      last = await predicate()
      if (last) return last
    } catch (error) {
      last = error.message
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`${label} 等待超时${last ? `：${typeof last === 'string' ? last : JSON.stringify(last)}` : ''}`)
}
async function pageAt(route) {
  await waitFor(`页面 ${route}`, async () => {
    const page = await mp.currentPage()
    return page.path === route ? page : null
  })
  return mp.currentPage()
}
async function elements(page, selector) {
  return page.$$(selector)
}
async function texts(page, selector) {
  const list = await elements(page, selector)
  const out = []
  for (const item of list) out.push(String(await item.text()).trim())
  return out
}
async function element(page, selector) {
  return waitFor(`${selector} 渲染`, async () => page.$(selector))
}
async function tapText(page, selector, text) {
  const target = await waitFor(`${selector} 文本 ${text}`, async () => {
    const list = await elements(page, selector)
    for (const item of list) {
      if (String(await item.text()).trim() === text) return item
    }
    return null
  })
  await target.tap()
}
async function readStorage(key) {
  return mp.callWxMethod('getStorageSync', key)
}
async function writeStorage(key, value) {
  await mp.callWxMethod('setStorageSync', key, value)
}
async function restoreStorage(key, value) {
  if (value === '' || value === undefined || value === null) {
    await mp.callWxMethod('removeStorageSync', key)
  } else {
    await writeStorage(key, value)
  }
}

async function run() {
  mp = await deadline(15000, () => automator.connect({ wsEndpoint: WS }))
  fs.mkdirSync(OUT_DIR, { recursive: true })

  const original = {
    history: await readStorage('measurement_history_v1'),
    dev: await readStorage('dev_unlocked'),
    stopFreq: await readStorage('stop_click_freq'),
  }

  try {
    await mp.switchTab('/pages/index/index')
    let page = await pageAt('pages/index/index')
    const initialInput = await element(page, '.search-input')
    if (await initialInput.value()) {
      await initialInput.input('')
      await waitFor('清空首页搜索', async () => (await texts(page, '.stop-chip')).includes('研究生宿舍楼'))
    }
    const selectedTitle = (await texts(page, '.section-title')).map((text) => /^「(.+)」$/.exec(text)).find(Boolean)
    if (selectedTitle) {
      await initialInput.input(selectedTitle[1])
      await tapText(page, '.stop-chip', selectedTitle[1])
      await waitFor('重置首页目的地', async () => (await texts(page, '.section-title')).every((text) => !/^「.+」$/.test(text)))
    }
    await initialInput.input('')
    await waitFor('恢复完整站点列表', async () => (await texts(page, '.stop-chip')).includes('研究生宿舍楼'))
    assert('首页站点控件渲染', (await texts(page, '.stop-chip')).includes('研究生宿舍楼'))
    await mp.screenshot({ path: path.join(OUT_DIR, '01-home.png') })

    const search = await element(page, '.search-input')
    await search.input('高')
    await waitFor('首页搜索结果', async () => {
      const list = await texts(page, '.stop-chip')
      return list.includes('高超楼') && list.includes('高培楼') ? list : null
    })
    await tapText(page, '.stop-chip', '高培楼')
    await waitFor('目的地选择', async () => (await texts(page, '.section-title')).some((text) => text.includes('高培楼')))
    pass('首页搜索与目的地选择', '高培楼')

    await mp.switchTab('/pages/schedule/schedule')
    page = await pageAt('pages/schedule/schedule')
    if (!(await page.$('.search-btn'))) await tapText(page, '.top-tab', '行程规划')
    await element(page, '.search-btn')
    await tapText(page, '.search-btn', '查询可乘线路')
    await waitFor('行程规划结果或合法空状态', async () =>
      (await elements(page, '.plan-card')).length > 0 ||
      (await texts(page, '.empty')).includes('该时段无可乘线路'))
    if ((await elements(page, '.plan-card')).length > 0) {
      assert('行程规划返回当前可乘车次', (await texts(page, '.result-title')).some((text) => /找到 \d+ 趟车次/.test(text)))
    } else {
      assert('当前无车时显示明确空状态', (await texts(page, '.empty')).includes('该时段无可乘线路'))
    }
    await tapText(page, '.top-tab', '总时刻表')
    const dateTab = (await texts(page, '.dt-btn.active')).join('')
    const isWeekend = dateTab.includes('周末')
    const dateType = isWeekend ? 'weekend_holiday' : 'weekday'
    await tapText(page, '.route-tab', '环线1路')
    if (isWeekend) {
      await waitFor('周末环线1路提示', async () => (await texts(page, '.notice')).some((text) => text.includes('只在工作日运行')))
      pass('周末环线1路提示正确')
    } else {
      await waitFor('工作日环线1路时刻表', async () => (await elements(page, '.dep-row')).length > 0)
      assert('工作日环线1路显示车次且无周末停运提示', !(await texts(page, '.notice')).some((text) => text.includes('只在工作日运行')))
    }
    await tapText(page, '.route-tab', '接驳1路')
    await waitFor('总时刻表接驳1路', async () => (await elements(page, '.dep-row')).length > 0)
    const expectedFirst = DEPARTURES
      .filter((item) => item.routeKey === 'JB1_NORMAL' && item.dateType === dateType)
      .sort((a, b) => a.departureMinutes - b.departureMinutes)[0].departureTime
    assert('总时刻表按当前日期类型显示', (await texts(page, '.dep-time')).includes(expectedFirst), expectedFirst)

    await mp.switchTab('/pages/map/map')
    page = await pageAt('pages/map/map')
    await element(page, '.campus-map')
    assert('地图推算说明渲染', (await texts(page, '.legend-note')).includes('车辆位置为时刻表推算'))
    const legend = await elements(page, '.legend-item')
    assert('地图路线与站名控件完整', legend.length === 5, legend.length)
    const initiallyOff = /off/.test(await legend[0].attribute('class'))
    await legend[0].tap()
    await waitFor('路线开关第一次切换', async () => /off/.test(await legend[0].attribute('class')) === !initiallyOff)
    await legend[0].tap()
    await waitFor('路线开关恢复', async () => /off/.test(await legend[0].attribute('class')) === initiallyOff)
    if ((await texts(page, '.legend-label')).includes('显示站名')) {
      await tapText(page, '.legend-label', '显示站名')
      await waitFor('站名开关初始状态恢复', async () => (await texts(page, '.legend-label')).includes('隐藏站名'))
    }
    await tapText(page, '.legend-label', '隐藏站名')
    await waitFor('站名开关切换', async () => (await texts(page, '.legend-label')).includes('显示站名'))
    pass('站名开关切换')
    await tapText(page, '.legend-label', '显示站名')
    await waitFor('站名开关最终恢复', async () => (await texts(page, '.legend-label')).includes('隐藏站名'))

    await mp.navigateTo('/pages/about/about')
    page = await pageAt('pages/about/about')
    assert('关于页当前版本', (await texts(page, '.version')).some((text) => text.includes(`v${CURRENT_VERSION}`)))
    assert('位置隐私说明完整', (await texts(page, '.text')).some((text) => text.includes('不上传服务器')))
    assert('维护者入口存在', (await texts(page, '.dev-btn')).length === 1)
    await mp.screenshot({ path: path.join(OUT_DIR, '02-about.png') })

    await restoreStorage('measurement_history_v1', original.history)
    await restoreStorage('dev_unlocked', original.dev)
    await restoreStorage('stop_click_freq', original.stopFreq)
    await mp.switchTab('/pages/index/index')
    await pageAt('pages/index/index')
    pass('本地存储与首页状态恢复')
  } finally {
    if (mp) {
      await Promise.allSettled([
        restoreStorage('measurement_history_v1', original.history),
        restoreStorage('dev_unlocked', original.dev),
        restoreStorage('stop_click_freq', original.stopFreq),
      ])
    }
  }
}

async function main() {
  try {
    await deadline(120000, run)
    console.log(JSON.stringify({ status: 'ok', checks: results.length, results }, null, 2))
  } catch (error) {
    console.error(error && error.stack ? error.stack : error)
    console.error(JSON.stringify({ status: 'fail', completed: results }, null, 2))
    process.exitCode = 1
  } finally {
    if (mp) await Promise.race([mp.disconnect(), new Promise((resolve) => setTimeout(resolve, 5000))])
  }
}

main()
