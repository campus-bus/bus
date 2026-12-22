const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const crypto = require('crypto')
const { sanitize } = require('./lib/review_utils.cjs')

const ROOT = path.resolve(__dirname, '..')
const CURRENT_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
const ZIP = path.join(ROOT, 'review', 'miniprogram-source.zip')
const MARKDOWN = path.join(ROOT, 'review', 'miniprogram-analysis.md')
const failures = []
function assert(name, condition) {
  if (!condition) failures.push(name)
}

assert('源码 ZIP 已生成', fs.existsSync(ZIP))
assert('外部分析 Markdown 已生成', fs.existsSync(MARKDOWN))
if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}

const config = fs.readFileSync(path.join(ROOT, 'src', 'config.ts'), 'utf8')
const dev = fs.readFileSync(path.join(ROOT, 'src', 'utils', 'dev.ts'), 'utf8')
const key = /TENCENT_LBS_KEY\s*=\s*'([^']+)'/.exec(config)?.[1] || ''
const password = /DEV_PASSWORD\s*=\s*'([^']+)'/.exec(dev)?.[1] || ''
const markdown = fs.readFileSync(MARKDOWN, 'utf8')
for (let i = 1; i <= 13; i++) {
  assert(`Markdown 包含第 ${i} 章`, new RegExp(`^## ${i}\\. `, 'm').test(markdown))
}
const departureBlock = markdown.split('<!-- CURRENT_DEPARTURES_START -->')[1]?.split('<!-- CURRENT_DEPARTURES_END -->')[0] || ''
assert('Markdown 含全部 169 趟发车表', (departureBlock.match(/^\| S\d{4} \|/gm) || []).length === 169)
assert('Markdown 含当前版本', markdown.includes(`v${CURRENT_VERSION}`))
assert('Markdown 含真实校准基线', markdown.includes('| HX1_NORMAL | 827 | 854 |'))
assert('Markdown 含最新原生验收记录', markdown.includes('### 真实原生记录流程') && markdown.includes('EXPECTED_DEPARTURE_ID=S0158'))
assert('Markdown 含首页完整源码', markdown.includes('### `src/pages/index/index.vue`'))
assert('Markdown 不含明文天气 Key', !key || !markdown.includes(key))
assert('Markdown 不含明文维护者口令', !password || !markdown.includes(password))

const python = `
import hashlib, json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
names = z.namelist()
secrets = [s.encode('utf-8') for s in sys.argv[2:] if s]
leaks = []
hashes = {}
for name in names:
    if not name.endswith('/'):
        data = z.read(name)
        hashes[name] = hashlib.sha256(data).hexdigest()
        if any(secret in data for secret in secrets):
            leaks.append(name)
print(json.dumps({
    'names': names,
    'bad': z.testzip(),
    'leaks': leaks,
    'hashes': hashes,
    'config': z.read('src/config.ts').decode('utf-8'),
    'dev': z.read('src/utils/dev.ts').decode('utf-8'),
}, ensure_ascii=False))
`
const result = spawnSync('python', ['-c', python, ZIP, key, password], {
  encoding: 'utf8',
  env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  maxBuffer: 4 * 1024 * 1024,
})
assert('ZIP 可由 Python 读取', result.status === 0)
if (result.status === 0) {
  const info = JSON.parse(result.stdout)
  const names = info.names
  const required = [
    'package.json',
    'project.config.json',
    'src/pages/index/index.vue',
    'src/pages/record/record.vue',
    'src/stores/upload.ts',
    'src/utils/measurement.ts',
    'src/utils/trip_inference.ts',
    'src/utils/time_bands.ts',
    'src/utils/measurement_quality.ts',
    'src/data/departures.json',
    'src/data/arrival_predictions.json',
    'data/source/departures.json',
    'data/source/route_params.json',
    'data/source/trip_overrides.json',
    'data/calibration/manual_records_2026-12-19.txt',
    'data/calibration/route_params_before_2026-12-19.json',
    'data/calibration/analysis_2026-12-19.md',
    'data/geo/站点经纬度信息路径细化.txt',
    'scripts/mp_probe.cjs',
    'scripts/record_acceptance.cjs',
    'scripts/analyze_calibration.cjs',
    'scripts/test_calibration_model.mjs',
    'scripts/test_calibration_analysis.cjs',
    'docs/DATA_MAINTENANCE.md',
    'docs/CHANGELOG.md',
    'docs/superpowers/specs/2026-12-19-miniprogram-standalone-cleanup-design.md',
    'docs/superpowers/plans/2026-12-19-miniprogram-standalone-cleanup.md',
    'docs/superpowers/specs/2026-12-19-calibration-time-and-trip-design.md',
    'docs/superpowers/plans/2026-12-19-calibration-time-and-trip.md',
    'docs/superpowers/specs/2026-12-19-calibration-integrity-fixes-design.md',
    'docs/superpowers/plans/2026-12-19-calibration-integrity-fixes.md',
    'docs/VERIFICATION.md',
  ]
  for (const name of required) {
    assert(`ZIP 包含 ${name}`, names.includes(name))
    if (names.includes(name)) {
      const expected = crypto.createHash('sha256').update(sanitize(fs.readFileSync(path.join(ROOT, name), 'utf8')), 'utf8').digest('hex')
      assert(`ZIP 与当前文件一致：${name}`, info.hashes[name] === expected)
    }
  }
  assert('ZIP CRC 全部正确', info.bad === null)
  assert('ZIP 使用正斜杠路径', names.every((name) => !name.includes('\\')))
  assert('ZIP 不含依赖、产物和输出目录', names.every((name) => !/^(?:node_modules|dist|review|release)\//.test(name)))
  assert('ZIP 不含本机私有配置', names.every((name) => !/(?:^|\/)(?:\.env(?:\..*)?|project\.private\.config\.json)$/.test(name)))
  assert('ZIP 不含明文口令或 Key', info.leaks.length === 0)
  assert('ZIP 天气 Key 已置空', /TENCENT_LBS_KEY\s*=\s*''/.test(info.config))
  assert('ZIP 维护者口令已脱敏', /DEV_PASSWORD\s*=\s*'<redacted>'/.test(info.dev))
}

if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log('外发交付物验收通过：Markdown 13 章、169 趟发车、完整源码；ZIP 完整且已脱敏')
