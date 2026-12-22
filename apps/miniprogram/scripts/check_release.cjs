const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const BUILD = path.join(ROOT, 'dist', 'build', 'mp-weixin')
const REQUIRED_LOCATION = ['getLocation', 'startLocationUpdate', 'onLocationChange']
const SHARE_PAGES = ['index/index', 'schedule/schedule', 'map/map', 'about/about']
const ALL_PAGES = [...SHARE_PAGES, 'record/record']

function validateApp(app) {
  const errors = []
  for (const api of REQUIRED_LOCATION) {
    if (!app.requiredPrivateInfos?.includes(api)) errors.push(`缺少定位接口声明: ${api}`)
  }
  if (app.lazyCodeLoading !== 'requiredComponents') errors.push('lazyCodeLoading 必须为 requiredComponents')
  if (!app.permission?.['scope.userLocation']?.desc) errors.push('缺少位置权限用途说明')
  const pages = app.pages || []
  for (const page of ALL_PAGES) if (!pages.includes(`pages/${page}`)) errors.push(`缺少页面: ${page}`)
  const tabs = app.tabBar?.list || []
  for (const page of ['index/index', 'schedule/schedule', 'map/map']) {
    if (!tabs.some((item) => item.pagePath === `pages/${page}`)) errors.push(`缺少 tab: ${page}`)
  }
  return errors
}

function validateVersions(packageVersion, manifestVersion, versionCode) {
  const errors = []
  if (packageVersion !== manifestVersion) errors.push(`版本不一致: package=${packageVersion}, manifest=${manifestVersion}`)
  if (!/^\d+$/.test(String(versionCode)) || Number(versionCode) <= 0) errors.push('versionCode 必须为正整数')
  return errors
}

function directorySize(dir) {
  let bytes = 0
  let files = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const result = directorySize(full)
      bytes += result.bytes
      files += result.files
    } else {
      bytes += fs.statSync(full).size
      files++
    }
  }
  return { bytes, files }
}

function main() {
  const app = JSON.parse(fs.readFileSync(path.join(BUILD, 'app.json'), 'utf8'))
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const manifest = fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8')
  const project = JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'))
  const manifestVersion = /"versionName"\s*:\s*"([^"]+)"/.exec(manifest)?.[1]
  const versionCode = /"versionCode"\s*:\s*"([^"]+)"/.exec(manifest)?.[1]
  const manifestAppId = /"appid"\s*:\s*"(wx[^"]+)"/.exec(manifest)?.[1]
  const errors = [
    ...validateApp(app),
    ...validateVersions(pkg.version, manifestVersion, versionCode),
  ]
  if (manifestAppId !== project.appid) errors.push('manifest 与 project.config 的 AppID 不一致')

  for (const page of SHARE_PAGES) {
    const source = fs.readFileSync(path.join(BUILD, 'pages', `${page}.js`), 'utf8')
    if (!/__runtimeHooks\s*=\s*6/.test(source)) errors.push(`分享钩子位掩码缺失: ${page}`)
  }
  const size = directorySize(BUILD)
  if (size.bytes > 2 * 1024 * 1024) errors.push(`主包超过 2 MiB: ${size.bytes}`)

  const broken = structuredClone(app)
  broken.requiredPrivateInfos = []
  if (!validateApp(broken).some((error) => error.includes('定位接口'))) errors.push('定位声明负向自检未生效')
  if (!validateVersions('1.0.0', '0.0.0', '100').length) errors.push('版本不一致负向自检未生效')

  if (errors.length) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
  console.log(`发布检查通过：${ALL_PAGES.length} 个页面，${SHARE_PAGES.length} 个分享钩子，${size.files} 个文件，${size.bytes} 字节`)
}

main()
