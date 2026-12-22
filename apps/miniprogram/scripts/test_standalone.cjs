const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const failures = []
const required = [
  'data/source/departures.json',
  'data/source/route_params.json',
  'data/source/route_stops.json',
  'data/source/route_paths.json',
  'data/source/stations.json',
  'data/source/arrival_predictions.json',
  'data/geo/站点经纬度信息路径细化.txt',
  'data/source/trip_overrides.json',
  'data/calibration/manual_records_2026-12-19.txt',
  'data/calibration/history_measurements_2026-10-18.json',
  'data/calibration/analysis_2026-12-19.md',
  'data/calibration/route_params_before_2026-12-19.json',
  'data/calibration/README.md',
  'src/utils/trip_inference.ts',
  'src/utils/time_bands.ts',
  'src/utils/measurement_quality.ts',
  'scripts/analyze_calibration.cjs',
  'scripts/test_calibration_model.mjs',
  'scripts/test_calibration_analysis.cjs',
  'scripts/regenerate_from_txt.js',
  'scripts/regenerate_predictions.js',
  'scripts/sync_miniprogram_data.js',
  'scripts/check_coord.js',
  'scripts/test_scenarios.cjs',
  'scripts/test_core_logic.mjs',
  'scripts/test_geo_state.mjs',
  'scripts/mp_probe.cjs',
  'scripts/acceptance_flow.cjs',
  'scripts/record_acceptance.cjs',
  'scripts/test_report_fixes.mjs',
  'scripts/test_data_consistency.cjs',
  'scripts/lib/data_consistency.cjs',
  'scripts/check_release.cjs',
  'scripts/bundle_for_review.cjs',
  'scripts/pack_miniprogram.cjs',
]
for (const file of required) {
  if (!fs.existsSync(path.join(ROOT, file))) failures.push(`缺少独立工程文件: ${file}`)
}

const stationsFile = path.join(ROOT, 'data', 'source', 'stations.json')
const stationAssetDir = path.join(ROOT, 'src', 'static', 'icons', 'stations')
if (fs.existsSync(stationsFile) && fs.existsSync(stationAssetDir)) {
  const current = JSON.parse(fs.readFileSync(stationsFile, 'utf8'))
  const expected = new Set([...current.map((station) => `${station.name}.png`), '_dot-only.png'])
  for (const file of fs.readdirSync(stationAssetDir)) {
    if (file.endsWith('.png') && !expected.has(file)) failures.push(`存在已下线的孤立站标: ${file}`)
  }
}
for (const file of ['capture_interface_screenshots.cjs', 'capture_location_permission_shots.cjs']) {
  if (fs.existsSync(path.join(ROOT, 'scripts', file))) failures.push(`旧截图脚本应归档到 docs/history/tools: ${file}`)
}

for (const file of ['acceptance_flow.cjs', 'record_acceptance.cjs']) {
  const source = fs.readFileSync(path.join(ROOT, 'scripts', file), 'utf8')
  if (/\bpicker\.trigger\(/.test(source)) failures.push(`${file} 不能用合成 change 事件冒充原生班次选择`)
  if (/\bmockWxMethod\(\s*['"]showModal['"]/.test(source)) failures.push(`${file} 不能模拟 showModal 冒充原生确认弹窗`)
}

const scanDirs = ['src', 'scripts']
const textExt = new Set(['.ts', '.vue', '.js', '.cjs', '.mjs', '.json', '.md', '.ps1', '.py'])
function walk(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : [full]
  })
}
const forbidden = /(?:reference[\\/]|public[\\/]data|_upstream_data)/
for (const dir of scanDirs) {
  for (const full of walk(path.join(ROOT, dir))) {
    if (full === __filename || !textExt.has(path.extname(full))) continue
    const rel = path.relative(ROOT, full)
    const text = fs.readFileSync(full, 'utf8')
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (forbidden.test(line)) failures.push(`${rel}:${index + 1} 含外部依赖: ${line.trim()}`)
      for (const match of line.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]|\bimport\(\s*['"](\.[^'"]+)['"]/g)) {
        const target = path.resolve(path.dirname(full), match[1] || match[2])
        if (target !== ROOT && !target.startsWith(ROOT + path.sep)) {
          failures.push(`${rel}:${index + 1} 引用越出工程: ${match[1] || match[2]}`)
        }
      }
    }
  }
}
if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log(`独立工程守卫通过：${required.length} 个必要文件齐全，无上级目录或冻结区依赖`)
