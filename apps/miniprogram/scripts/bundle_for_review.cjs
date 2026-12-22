#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { collectFiles, sanitize, readSource, readRuntime, countBy, md } = require('./lib/review_utils.cjs')

const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'review')
const OUT = path.join(OUT_DIR, 'miniprogram-analysis.md')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const project = JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'))
const manifestText = fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8')
const manifestVersion = /"versionName"\s*:\s*"([^"]+)"/.exec(manifestText)?.[1] || pkg.version

const departures = readSource(ROOT, 'departures.json')
const routeParams = readSource(ROOT, 'route_params.json')
const routeStops = readSource(ROOT, 'route_stops.json')
const routePaths = readSource(ROOT, 'route_paths.json')
const stations = readSource(ROOT, 'stations.json')
const predictions = readSource(ROOT, 'arrival_predictions.json')
const tripOverrides = readSource(ROOT, 'trip_overrides.json')
const timeBandOverrideCount = routeParams.reduce((sum, route) => sum + route.stops.reduce((count, stop) => count + Object.keys(stop.timeSegmentSeconds || {}).length, 0), 0)
const runtimeStations = readRuntime(ROOT, 'stations.json')
const runtimeByName = new Map(runtimeStations.map((station) => [station.name, station]))
const departureById = new Map(departures.map((departure) => [departure.recordId, departure]))
const predictionsByDeparture = new Map()
for (const prediction of predictions) {
  const list = predictionsByDeparture.get(prediction.departureId) || []
  list.push(prediction)
  predictionsByDeparture.set(prediction.departureId, list)
}
for (const list of predictionsByDeparture.values()) list.sort((a, b) => a.stopSeq - b.stopSeq)

const files = collectFiles(ROOT)
const parts = []
function add(...lines) { parts.push(...lines, '') }
function heading(title, level = 2) { add(`${'#'.repeat(level)} ${title}`) }
function table(headers, rows) {
  add(`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`)
  for (const row of rows) add(`| ${row.map(md).join(' | ')} |`)
}
function codeBlock(file, text) {
  const ext = path.extname(file).replace('.', '')
  const language = ext === 'vue' ? 'vue' : ext === 'ts' || ext === 'd.ts' ? 'ts' : ext === 'json' ? 'json' : ext === 'py' ? 'python' : ext === 'ps1' ? 'powershell' : ext === 'cjs' || ext === 'js' || ext === 'mjs' ? 'javascript' : ext === 'html' ? 'html' : ext === 'scss' ? 'scss' : 'text'
  add(`### \`${file}\``, '', '```' + language, sanitize(text).replace(/\s+$/, ''), '```')
}
function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}
function objectFields(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).join(', ') : ''
}
function readDoc(file) {
  return sanitize(fs.readFileSync(path.join(ROOT, file), 'utf8')).trim()
}

add(
  '# 环线坐车微信小程序 · 外部分析资料',
  '',
  `> 生成时间：${new Date().toISOString()}。当前源码版本：v${pkg.version}。`,
  '> 本文件供外部分析模型阅读。当前源码与维护脚本全文见第 9 章；完整数据与文件结构同时提供在配套脱敏源码 ZIP 中。',
  '> 历史文档按当时状态保留，分析当前产品时应以当前源码、当前数据表和第 12 章的实际验证记录为准。',
)

heading('1. 项目与当前版本')
add(
  '环线坐车是校园班车的时刻查询、到站预测、行程规划和线路可视化微信小程序。当前版本已经发布并投入使用。',
  '本工程可独立安装、维护数据、测试、构建、调试和生成发布包。整理后的活跃工具和数据均在本工程内，冻结的旧 H5 与历史资料不参与构建。',
)
table(['项目', '当前值'], [
  ['版本', `package=${pkg.version}；manifest=${manifestVersion}`],
  ['技术栈', 'uni-app + Vue 3 + TypeScript + Vite + Pinia 2.1.7'],
  ['AppID', project.appid],
  ['发车记录', `${departures.length} 趟`],
  ['预测记录', `${predictions.length} 条`],
  ['物理站点', `${stations.length} 个`],
  ['路线模式', routeParams.map((route) => route.routeKey).join(', ')],
  ['维护者记录', '仅本机 storage，最多 200 条；秒级 boarding_at、trip 匹配来源/置信度与 data_version'],
  ['车辆位置', '发车时刻、站间秒数和路径插值推算，不是车载 GPS'],
])
add('### 当前发布回溯')
const releaseDir = path.join(ROOT, 'release', 'history')
const releases = fs.existsSync(releaseDir) ? fs.readdirSync(releaseDir).filter((file) => file.endsWith('.zip')).sort() : []
table(['归档', '字节数', '用途'], releases.map((file) => [file, fs.statSync(path.join(releaseDir, file)).size, '历史上传产物，保存在原工程；不嵌套进外发 ZIP']))
add('v1.0.1 修复分享钩子，v1.0.2 加入周末接驳与 2027 年节假日，v1.0.3 接驳线改经高培楼并修正同名站标点和倒计时消失边界。')

heading('2. 页面和完整用户流程')
table(['页面', '页面类型', '主要职责'], [
  ['pages/index/index', 'tab：首页', '定位、附近站、站点搜索、目的地推荐、即将发车、时间线、天气、关于入口'],
  ['pages/schedule/schedule', 'tab：行程', '行程规划、日期类型、总时刻表、按时间/班次排序'],
  ['pages/map/map', 'tab：地图', '路线、站点、车辆推算、定位、回中、图层切换、点站面板'],
  ['pages/about/about', '非 tab', '数据说明、位置隐私、反馈、维护者入口、版本展示'],
  ['pages/record/record', '非 tab、维护者专用', '本机计时、回退、历史、删除、复制校准文本'],
])
add(
  '### 关键用户流程',
  '- 首页：主动授权定位 → 200 米内最多三个附近站 → 查看到站车次；也可手动搜索/选择目的地。',
  '- 多起点推荐：枚举附近上车站与目的站组员的全部合法组合 → 按能否上车、步行距离、目的地到达时间排序。',
  '- 行程规划：选择日期、出发、到达和期限 → 排除同站行程与今天已错过的班次 → 按到达时间从晚到早展示。',
  '- 地图：首页时间线写入一次性 map focus → switchTab → 只显示目标路线并聚焦车辆；未发车或已结束时明确提示显示的是路线端点。',
  '- 维护者记录：解锁 → 选路线 → 按站序上车 → 秒级上车时刻与班次推断 → 原生选择器人工更正 → 到站计时 → 可回退 → 返回重进恢复 → 原生确认提交 → 复制含站序、班次和版本的校准文本。',
)

heading('3. 技术架构、外部服务与隐私边界')
table(['层', '当前实现'], [
  ['入口', 'main.ts 创建 SSRApp 并注册 Pinia；App.vue 提供全局设计令牌与共享样式'],
  ['数据', 'schedule store 直接 import src/data；建立日期、班次、站点和路线索引'],
  ['业务规则', 'utils 中的零依赖纯函数；核心回归直接导入真实模块'],
  ['定位', 'watch_machine 纯状态机 + useGeolocation 微信副作用封装'],
  ['地图', '腾讯 map、GCJ-02、markers/polyline、原生 show-location'],
  ['天气', '可选腾讯位置服务；固定校园坐标；本地缓存 60 分钟，过期数据最多保留 6 小时'],
  ['记录', '维护者本机 storage，不上传服务器'],
  ['访客统计', '微信官方 We 分析，无自建埋点'],
  ['旧后端', '当前小程序无 Supabase、无云开发、无自建管理后台'],
])
add(
  '### 隐私与降级',
  '- 首次定位由用户主动触发；已授权用户在首页或地图页停留期间持续更新。',
  '- 仅前台、仅位置页使用；离页或切后台停止，回前台按状态机恢复。',
  '- 位置只在本机计算和显示，不上传、不保存、不生成轨迹、不共享给第三方。',
  '- 天气使用固定校园坐标，避免把用户位置发送给外部服务；失败时保留可用旧数据或不展示。',
  '- 拒绝定位仍可搜索站点、查时刻和使用行程规划。',
)

heading('4. 数据模型、数据生成和坐标系')
add(
  '```text',
  'data/geo + data/source（WGS-84 权威输入）',
  '  → regenerate_from_txt.js（路线、站点、路径变化时）',
  '  → regenerate_predictions.js（发车或站间秒数变化时）',
  '  → sync_miniprogram_data.js（压缩并转 GCJ-02）',
  '  → src/data（小程序运行数据）',
  '```',
  '运行期不做坐标转换。新增含坐标的数据文件必须加入同步、坐标校验和独立工程守卫。转换函数的偏移自检无法识别重复转换，必须使用绝对锚点与全量坐标校验。',
)
const dataFiles = ['departures.json', 'route_params.json', 'route_stops.json', 'route_paths.json', 'stations.json', 'arrival_predictions.json']
table(['文件', '源数据字节', '运行数据字节', '源数据 SHA-256', '运行数据 SHA-256'], dataFiles.map((file) => [
  file,
  fs.statSync(path.join(ROOT, 'data', 'source', file)).size,
  fs.statSync(path.join(ROOT, 'src', 'data', file)).size,
  sha(path.join(ROOT, 'data', 'source', file)),
  sha(path.join(ROOT, 'src', 'data', file)),
]))
add('### 核心字段')
table(['模型', '字段'], [
  ['Departure', objectFields(departures[0])],
  ['RoutePattern', objectFields(routeParams[0])],
  ['RouteStop', objectFields(routeParams[0].stops[0])],
  ['Station', objectFields(stations[0])],
  ['ArrivalPrediction', objectFields(predictions[0])],
])
add('完整 TypeScript 类型见第 9 章 `src/types/index.ts`。')
add(`预测参数优先级为具体班次覆盖 > 达标时段覆盖 > 路线默认值。当前具体班次覆盖 ${tripOverrides.length} 项、时段覆盖 ${timeBandOverrideCount} 项。生成器逐站累计，地图按 departureId 使用同班次的累计秒数。原始输入、排除原因、样本数与实施前基线见第 10 章校准文档；完整校准数据在配套 ZIP 中。`)

heading('5. 当前路线与完整站间参数')
for (const route of routeParams) {
  heading(`${route.routeKey} · ${route.patternName}`, 3)
  add(`发车站：${route.departureStation}；站点数：${route.stopCount}；全程：${route.totalSeconds} 秒；路径点：${(routePaths[route.routeKey] || []).length} 个。`)
  table(['站序', '上一站', '当前站', '距离 km', '段秒数', '累计秒数', '首发', '回程终点'], route.stops.map((stop) => [
    stop.stopSeq, stop.prevStop, stop.currentStop, stop.distanceKm, stop.finalSegmentSeconds,
    stop.cumulativeSeconds, stop.isDepartureStop ? '是' : '', stop.isReturnStop ? '是' : '',
  ]))
}
add('接驳1路是接驳2路的反向派生。当前高培楼、网球场、激光所在接驳环线一圈中各出现两次；同名站必须用 stopSeq 区分。')

heading('6. 全部物理站点及坐标')
add('WGS-84 列来自权威源数据，GCJ-02 列来自小程序运行数据。两套坐标只用于对照，禁止跨列粘贴后混用。')
table(['站点', '服务路线', 'WGS 纬度', 'WGS 经度', 'GCJ 纬度', 'GCJ 经度'], stations.map((station) => {
  const runtime = runtimeByName.get(station.name)
  return [station.name, station.serviceRoutes, station.lat, station.lng, runtime?.lat ?? '', runtime?.lng ?? '']
}))
add(`路线站点序列包含 ${Object.values(routeStops).reduce((sum, list) => sum + list.length, 0)} 个停靠位置；路径折线共 ${Object.values(routePaths).reduce((sum, list) => sum + list.length, 0)} 个坐标点。`)

heading('7. 全部发车记录')
add('<!-- CURRENT_DEPARTURES_START -->')
table(['记录 ID', '日期类型', 'routeKey', '班次', '趟次', '发车', '发车站', '驾驶员', '车号', '可信度', '备注'], departures.map((departure) => [
  departure.recordId, departure.dateType, departure.routeKey, departure.shiftName || '—', departure.tripSeq,
  departure.departureTime, departure.departureStation, departure.driver || '—', departure.vehicleNo || '—',
  departure.confidence, departure.remark || '',
]))
add('<!-- CURRENT_DEPARTURES_END -->')
add('### 按日期与路线统计')
table(['日期类型', 'routeKey', '趟数'], Object.entries(countBy(departures, (departure) => `${departure.dateType}|${departure.routeKey}`)).map(([key, count]) => [...key.split('|'), count]))

heading('8. 预测数据统计与代表性样例')
add('每条预测由发车分钟与当前班次按覆盖优先级计算的累计秒数生成。全部 2607 条记录在本章提供完整统计和四种路线的首班完整到站样例；配套 ZIP 含完整预测 JSON。有覆盖的预测附带段秒数、时段、来源和置信度元数据。')
table(['routeKey', '预测条数'], Object.entries(countBy(predictions, 'routeKey')).map(([key, count]) => [key, count]))
for (const route of routeParams) {
  const departure = departures.find((item) => item.routeKey === route.routeKey)
  if (!departure) continue
  heading(`${route.routeKey} · ${departure.recordId} · ${departure.departureTime} 发车`, 3)
  table(['站序', '站点', '累计秒数', '预计到达', '首发', '回程终点'], (predictionsByDeparture.get(departure.recordId) || []).map((prediction) => [
    prediction.stopSeq, prediction.stopName, prediction.cumulativeSeconds, prediction.arrivalTime,
    prediction.isDepartureStop ? '是' : '', prediction.isReturnStop ? '是' : '',
  ]))
}
add('### 预测记录完整 JSON 样例')
add('```json', JSON.stringify(predictions[0], null, 2), '```')

heading('9. 全部当前源码和维护脚本')
add('以下按文件列出当前文本源码。`data/source` 与 `src/data` 的大 JSON 已在第 4–8 章结构化呈现，完整文件在配套 ZIP 中；静态 PNG 在章末列出。')
const codeFiles = files.filter((file) => {
  if (!file.text) return false
  if (file.rel === 'package-lock.json') return false
  if (file.rel.startsWith('docs/')) return false
  if (file.rel.startsWith('src/data/') && file.rel.endsWith('.json')) return false
  if (file.rel.startsWith('data/source/') && file.rel.endsWith('.json')) return false
  return true
})
for (const file of codeFiles) codeBlock(file.rel, fs.readFileSync(file.full, 'utf8'))
heading('静态资源与锁文件', 3)
table(['文件', '字节数'], files.filter((file) => !file.text || file.rel === 'package-lock.json').map((file) => [file.rel, file.size]))
add('`package-lock.json` 的完整内容在配套 ZIP 中，用于独立副本按锁文件安装。')

heading('10. 历史版本、数据变更和审查结论')
add('本章保留工程内文档原文。文档中的旧路线、旧目录、旧数量和旧服务仅表示当时状态。')
const docFiles = files.filter((file) => file.rel.startsWith('docs/') && file.rel.endsWith('.md') && file.rel !== 'docs/VERIFICATION.md')
for (const file of docFiles) {
  heading(`文档：${file.rel}`, 3)
  add(readDoc(file.rel))
}

heading('11. 已修复踩坑与当前已知限制')
add(
  '### 已修复并需要保持',
  '- 坐标混用曾造成约 670 米偏移；现在只在同步时转换，并用绝对锚点与全量校验防重复转换。',
  '- 同名站曾导致绕大圈、记录方向错误和下一班混用其他线路；现在使用 findBestRide、stopSeq 和 routeKey。',
  '- 记录页曾因非 tab 页销毁而丢失界面状态；现在计时索引与线路位于 store，回退同时恢复站序。',
  '- 行程规划曾推荐今天已经错过的班次；现在由 isCatchable 纯函数过滤。',
  '- 定位状态机曾错误增加 epoch 导致永久卡在启动中；现在只有确实停止时才作废旧回调。',
  '- 分享钩子曾被封装后不被 uni-app 编译器识别；现在各页面直接调用，产物应保留 __runtimeHooks=6。',
  '- 已过车次的卡片与状态曾分两步消失；现在两者由同一倒计时口径过滤。',
  '- 微信 CLI 上传失败也可能退出码为 0；发布脚本必须解析成功文本。',
  '- 原生地图 callout、label 和同坐标多 marker 曾漏绘；站名和圆点改为预合成 PNG，marker ID 稳定。',
  '- 原生 picker 不能用合成 change 事件冒充真实选择，确认弹窗也不能依赖不受宿主支持的模拟；当前主流程与真实操作后的只读核验分开执行。',
  '- 校准报告原值必须读取实施前快照；新版带秒、班次与版本的导出文本由分析器直接回读，自动推断班次不批量生成具体覆盖。',
  '- 缺少实际上车时刻的旧记录明确显示“上车时刻未知”，created_at 仅是提交时刻；未知时间记录可总体校准，但不能进入时段分类。',
)
add(
  '### 当前限制与待观察项',
  '- 到站和车辆位置都是时刻表推算，无法反映临时调度、拥堵或车辆实时 GPS；自动班次推断也不是真实调度证明。',
  '- 进行中的计时只存内存 store；小程序进程被杀后不能恢复，已提交历史仍在 storage。',
  '- 节假日当前覆盖 2026、2027 年；后续年份未录入时会退化为周末/工作日判断。',
  '- 天气依赖可选腾讯 Key、合法域名和网络；外发副本将 Key 置空，实际工程配置不变。',
  '- 维护者口令只用于减少误入，不是安全边界；外发副本已脱敏。',
  '- 原生隐私弹窗、系统定位开关、真实前后台切换和原生分享菜单不能用模拟器结果替代。',
  '- 位置接口权限、类目与微信后台状态需在后台确认，源码声明齐全不等于后台审批状态。',
  '- 站点分组配置仍保留历史军体活动中心南成员，但当前 18 个站点和接驳线路不包含该站；分析时不要据旧注释推断当前路线。',
)

heading('12. 本次验证结果')
const verificationPath = path.join(ROOT, 'docs', 'VERIFICATION.md')
add(fs.existsSync(verificationPath) ? readDoc('docs/VERIFICATION.md') : '尚未写入验证记录。')

heading('13. 给外部分析模型的任务说明')
add(
  '请基于当前源码和真实数据审查这个已发布的小程序，输出可执行、可验证的分析，而不是泛泛的 UI 或功能清单。',
  '',
  '建议按以下维度分析：',
  '1. 正确性：同名站、环线起终点、日期类型、跨零点、倒计时、行程期限、记录站序与上车时刻。',
  '2. 微信小程序适配：页面生命周期、tab 切换、隐私授权、持续定位竞态、地图原生组件、分享钩子、包体积。',
  '3. 性能：2607 条预测的索引与扫描、每秒计时器、地图 marker 更新、长列表与组件挂载。',
  '4. 可维护性：独立工程、数据生成、源数据与运行数据边界、文档时效、测试是否直接覆盖真实实现。',
  '5. 用户体验：无定位、定位失败、无车、校园外、已过站、未来日期、维护者误操作、空/加载/错误状态。',
  '6. 可访问性与视觉：字号、对比度、点击目标、长站名、安全区、不同屏幕尺寸。',
  '7. 可增加的实用功能：订阅提醒、收藏/常用行程、数据更新机制、异常提示、离线能力或其他有真实价值的方向。',
  '',
  '每个结论尽量给出：`问题或机会 → 文件与具体代码位置 → 用户影响 → 建议方案 → 验证方法 → 优先级`。',
  '明确区分当前缺陷、风险、可选优化和新功能；不要把历史文档中的旧架构当成当前实现，不要把刻意设计误判为缺陷。',
  '新功能需要说明离线/无后端约束、隐私成本、微信权限要求、数据来源和实际维护成本。若建议引入后端或实时车辆数据，必须先说明现实中数据从哪里来。',
)

const output = sanitize(parts.join('\n')).replace(/\n{4,}/g, '\n\n\n') + '\n'
fs.mkdirSync(OUT_DIR, { recursive: true })
fs.writeFileSync(OUT, output, 'utf8')
new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(OUT))

const bytes = fs.statSync(OUT).size
console.log('外部分析 Markdown 已生成')
console.log('路径:', path.relative(ROOT, OUT))
console.log('体积:', `${(bytes / 1024).toFixed(1)} KB`)
console.log('发车记录:', departures.length)
console.log('预测记录:', predictions.length)
console.log('源码文件:', codeFiles.length)
console.log('文档文件:', docFiles.length)
