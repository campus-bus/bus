# 微信小程序独立化与仓库整理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 `apps/miniprogram/` 整理为可独立维护、构建、调试和发布的微信小程序工程，冻结旧 H5 与历史资料，并生成完整源码 ZIP 和外部分析 Markdown。

**Architecture:** 保持小程序开发者工具导入路径不变；在工程内建立 `data/source`（WGS-84 权威源）→ `src/data`（GCJ-02 运行数据）的数据链。根目录仅保留项目导航、设计记录和 `reference/` 冻结资源库，活跃工具脚本全部收进小程序。

**Tech Stack:** uni-app Vue 3、TypeScript、Vite、Pinia、微信开发者工具、Node.js 24、Python、miniprogram-automator、现有自定义 ZIP 写入器。

---

## 文件结构

- `apps/miniprogram/data/source/`：当前 WGS-84 JSON 数据源。
- `apps/miniprogram/data/geo/`：当前活跃坐标文本。
- `apps/miniprogram/scripts/`：数据生成、同步、测试、探针、打包和发布工具。
- `apps/miniprogram/scripts/test_standalone.cjs`：独立目录与外部依赖守卫。
- `apps/miniprogram/docs/`：当前维护文档、变更记录和历史审查记录。
- `apps/miniprogram/release/history/`：已上传版本归档。
- `reference/h5-pwa/`：冻结的旧 H5 工程及最后部署快照。
- `reference/historical-data/`：冻结的 Excel、照片、历史坐标和测量资料。
- `review/`（小程序工程内，生成时不打入 ZIP）：最终外部分析交付物。

### Task 1: 保存基线并建立独立工程守卫

**Files:**
- Create: `apps/miniprogram/scripts/test_standalone.cjs`
- Read: `public/data/*.json`, `apps/miniprogram/src/data/*.json`

- [ ] **Step 1: 记录整理前的数据基线**

Run:

```bash
node -e "const fs=require('fs'),c=require('crypto');for(const base of ['public/data','apps/miniprogram/src/data']){for(const f of ['departures.json','route_params.json','route_stops.json','route_paths.json','stations.json','arrival_predictions.json']){const b=fs.readFileSync(base+'/'+f);console.log(base,f,b.length,c.createHash('sha256').update(b).digest('hex'))}}"
```

Expected: `public/data` 与 `apps/miniprogram/src/data` 分别为 169 趟发车、2607 条预测；四条路线为 14/9/17/17 站，全程为 827/1009/999/999 秒。记录每个文件的 SHA-256，供 Task 7 对比。

- [ ] **Step 2: 编写会失败的独立工程守卫**

Create `apps/miniprogram/scripts/test_standalone.cjs`：

```javascript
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
  'scripts/regenerate_from_txt.js',
  'scripts/regenerate_predictions.js',
  'scripts/sync_miniprogram_data.js',
  'scripts/check_coord.js',
  'scripts/test_scenarios.cjs',
  'scripts/test_core_logic.mjs',
  'scripts/test_geo_state.mjs',
  'scripts/mp_probe.cjs',
  'scripts/bundle_for_review.cjs',
  'scripts/pack_miniprogram.cjs',
]
for (const file of required) {
  if (!fs.existsSync(path.join(ROOT, file))) failures.push(`缺少独立工程文件: ${file}`)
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
const forbidden = /(?:\.\.\/\.\.|reference[\\/]|public[\\/]data|_upstream_data)/
for (const dir of scanDirs) {
  for (const full of walk(path.join(ROOT, dir))) {
    if (!textExt.has(path.extname(full))) continue
    const rel = path.relative(ROOT, full)
    const text = fs.readFileSync(full, 'utf8')
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (forbidden.test(line)) failures.push(`${rel}:${index + 1} 含外部依赖: ${line.trim()}`)
    }
  }
}
if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log(`独立工程守卫通过：${required.length} 个必要文件齐全，无上级目录或冻结区依赖`)
```

Run: `node apps/miniprogram/scripts/test_standalone.cjs`

Expected: FAIL，首先报告缺少 `data/source/departures.json` 等工程内文件。

### Task 2: 建立当前数据源并收编维护脚本

**Files:**
- Create: `apps/miniprogram/data/source/*.json`
- Create: `apps/miniprogram/data/geo/站点经纬度信息路径细化.txt`
- Create: `apps/miniprogram/scripts/lib/coord.js`
- Create: `apps/miniprogram/scripts/lib/zip_writer.cjs`
- Move/adapt: 根目录现有数据、测试、探针与打包脚本

- [ ] **Step 1: 复制当前权威数据与活跃脚本**

Run from repository root:

```bash
mkdir -p apps/miniprogram/data/source apps/miniprogram/data/geo apps/miniprogram/scripts/lib
cp public/data/{departures,route_params,route_stops,route_paths,stations,arrival_predictions}.json apps/miniprogram/data/source/
cp 'data/geo/站点经纬度信息路径细化.txt' apps/miniprogram/data/geo/
cp scripts/{regenerate_from_txt.js,regenerate_predictions.js,sync_miniprogram_data.js,check_coord.js,test_scenarios.cjs,test_core_logic.mjs,test_geo_state.mjs,mp_probe.cjs,bundle_for_review.cjs,pack_miniprogram.cjs} apps/miniprogram/scripts/
cp scripts/lib/{coord.js,zip_writer.cjs} apps/miniprogram/scripts/lib/
```

Expected: 所有目标文件存在；此时只复制当前 JSON，不复制 H5 卫星图或 `satellite-bounds.json`。

- [ ] **Step 2: 将数据根路径改为工程内路径**

Apply these exact roots:

```javascript
// regenerate_from_txt.js / regenerate_predictions.js / sync_miniprogram_data.js
const ROOT = path.join(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'data', 'source') // 两个 regenerate 脚本使用
const TXT_FILE = path.join(ROOT, 'data', 'geo', '站点经纬度信息路径细化.txt')
const SRC = path.join(ROOT, 'data', 'source')      // sync 脚本使用
const DEST = path.join(ROOT, 'src', 'data')        // sync 脚本使用
```

`check_coord.js` 使用：

```javascript
const ROOT = path.join(__dirname, '..')
const SRC = path.join(ROOT, 'data', 'source')
const DEST = path.join(ROOT, 'src', 'data')
```

`test_core_logic.mjs` 和 `test_geo_state.mjs` 使用：

```javascript
const ROOT = path.join(__dirname, '..')
```

`test_core_logic.mjs` 的 `readData` 改为：

```javascript
const readData = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'source', f), 'utf8'))
```

`test_scenarios.cjs` 在文件头建立：

```javascript
const path = require('path')
const ROOT = path.join(__dirname, '..')
const readData = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'source', file), 'utf8'))
const deps = readData('departures.json')
const pred = readData('arrival_predictions.json')
const rp = readData('route_params.json')
const stations = readData('stations.json')
const geoSrc = fs.readFileSync(path.join(ROOT, 'src', 'utils', 'geo.ts'), 'utf8')
const holSrc = fs.readFileSync(path.join(ROOT, 'src', 'utils', 'holidays.ts'), 'utf8')
```

- [ ] **Step 3: 将探针依赖固定到小程序工程**

`mp_probe.cjs` 的 `resolveAutomator()` 只使用：

```javascript
function resolveAutomator() {
  try {
    return require('miniprogram-automator')
  } catch {
    console.error('[错误] 请在小程序工程执行: npm install')
    process.exit(3)
  }
}
```

删除临时目录 fallback，避免本机临时依赖掩盖独立工程缺依赖的问题。

- [ ] **Step 4: 验证源数据同步的幂等性**

Run:

```bash
node apps/miniprogram/scripts/sync_miniprogram_data.js
node apps/miniprogram/scripts/check_coord.js
```

Expected: 六个运行 JSON 的字节内容与基线一致；坐标全部通过，双重转换反例可被识别。若不同，停止后续删除并先定位路径或坐标差异。

### Task 3: 补齐独立依赖、命令和当前文档

**Files:**
- Modify: `apps/miniprogram/package.json`
- Modify: `apps/miniprogram/package-lock.json`
- Modify: `apps/miniprogram/README.md`
- Modify: `apps/miniprogram/src/data/README.md`
- Modify: `apps/miniprogram/src/pages/about/about.vue:47`
- Modify: `.claude/launch.json`
- Create: `apps/miniprogram/docs/DATA_MAINTENANCE.md`
- Move: `apps/miniprogram/REVIEW_NOTES.md` → `apps/miniprogram/docs/history/review-v1.0.1.md`
- Move: `CHANGELOG.md` → `apps/miniprogram/docs/CHANGELOG.md`

- [ ] **Step 1: 添加已有自动化依赖**

Run:

```bash
cd apps/miniprogram
npm install --save-dev miniprogram-automator@^0.13.0 --registry=https://registry.npmmirror.com --legacy-peer-deps
```

Expected: `package.json` 与锁文件均记录 `miniprogram-automator`，不升级 uni-app、Vue、Pinia 或 TypeScript 主线版本。

- [ ] **Step 2: 增加统一命令**

`apps/miniprogram/package.json` 的 `scripts` 调整为：

```json
{
  "dev:mp-weixin": "uni -p mp-weixin",
  "build:mp-weixin": "uni build -p mp-weixin",
  "release:upload": "powershell -ExecutionPolicy Bypass -File scripts/upload_release.ps1",
  "type-check": "vue-tsc --noEmit",
  "data:geo": "node scripts/regenerate_from_txt.js",
  "data:predictions": "node scripts/regenerate_predictions.js",
  "data:sync": "node scripts/sync_miniprogram_data.js",
  "test": "npm run test:standalone && npm run test:scenarios && npm run test:core && npm run test:geo-state && npm run test:coord",
  "test:standalone": "node scripts/test_standalone.cjs",
  "test:scenarios": "node scripts/test_scenarios.cjs",
  "test:core": "node scripts/test_core_logic.mjs",
  "test:geo-state": "node scripts/test_geo_state.mjs",
  "test:coord": "node scripts/check_coord.js",
  "probe": "node scripts/mp_probe.cjs",
  "review:pack": "node scripts/pack_miniprogram.cjs",
  "review:markdown": "node scripts/bundle_for_review.cjs"
}
```

- [ ] **Step 3: 写当前维护文档**

`README.md` 必须给出以下可在工程目录直接运行的命令：

```bash
npm ci
npm run dev:mp-weixin
npm run type-check
npm test
npm run build:mp-weixin
npm run probe -- location
npm run release:upload -- -DryRun
npm run review:pack
npm run review:markdown
```

`DATA_MAINTENANCE.md` 明确：

```text
路线/坐标变更：改 data/geo → npm run data:geo
发车或站间秒数变更：改 data/source → npm run data:predictions
任何源数据变更：npm run data:sync → npm test
src/data 是生成产物，不手改；小程序运行期不做坐标转换。
```

关于页仅将显示文案改为：

```vue
<view class="version">小程序版 v1.0.3</view>
```

`.claude/launch.json` 的开发入口改为当前小程序，保留 `.claude/settings.local.json` 不变：

```json
{
  "version": "0.0.1",
  "configurations": [
    {
      "name": "dev:mp-weixin",
      "runtimeExecutable": "npm",
      "runtimeArgs": ["--prefix", "apps/miniprogram", "run", "dev:mp-weixin"]
    }
  ]
}
```

- [ ] **Step 4: 检查当前工程类型与文档命令**

Run:

```bash
npm run type-check
```

Expected: 0 错误。README 和当前维护文档不再要求从主仓根目录调用 `../../scripts` 或 `public/data`；完整独立守卫在 Task 5 完成审查打包工具改造后运行。

### Task 4: 冻结旧 H5 与历史资料，删除已确认冗余

**Files:**
- Create: `reference/README.md`
- Move: H5 与历史资料到 `reference/`
- Delete: 仅设计文档明确列出的重复、可重建或已停用内容

- [ ] **Step 1: 建立冻结区并移动 H5**

Run from repository root:

```bash
mkdir -p reference/h5-pwa reference/historical-data
mv src public package.json package-lock.json vite.config.ts tsconfig.json index.html auto-imports.d.ts components.d.ts reference/h5-pwa/
mv docs reference/h5-pwa/deployed
mkdir -p docs
mv reference/h5-pwa/deployed/superpowers docs/superpowers
mv migration reference/h5-pwa/migration
mv scripts/download_satellite.mjs scripts/recalc_segments.py reference/h5-pwa/
```

Expected: 旧 H5 的源码和最后部署快照均可只读查阅；根目录不再有活跃 H5 入口。

- [ ] **Step 2: 移动历史资料**

Run:

```bash
mv data/excel data/images data/screenshots data/backups reference/historical-data/
mv documentation reference/historical-data/documentation
mkdir -p reference/historical-data/geo
mv 'data/geo/站点经纬度信息.txt' 'data/geo/站点经纬度信息路径细化原版.txt' reference/historical-data/geo/
```

保留当前历史测量数据作为参考资料，不在小程序运行时读取。

- [ ] **Step 3: 保存小程序版本归档和历史审查记录**

Run:

```bash
mkdir -p apps/miniprogram/release/history apps/miniprogram/docs/history
mv review/release-v1.0.1-uploaded.zip review/release-v1.0.2-uploaded.zip review/release-v1.0.3-uploaded.zip apps/miniprogram/release/history/
mv apps/miniprogram/REVIEW_NOTES.md apps/miniprogram/docs/history/review-v1.0.1.md
```

Expected: 三个实际上传 ZIP 保留，旧审查说明带版本名保存。

- [ ] **Step 4: 删除已确认不再使用的内容**

仅在 Task 2 的坐标与幂等校验通过后执行：

```bash
rm -f 'data/geo/站点经纬度信息路径细化调整.txt'
rm -rf dist node_modules scripts data review apps/miniprogram/docs/archive
```

Expected: 删除的是根目录重复产物、可重建依赖、已复制的一次性脚本、旧审查包、已停用云函数和逐字节相同的重复坐标文件。保留 `docs/superpowers/` 中的已审批设计。

- [ ] **Step 5: 写冻结说明与根目录导航**

`reference/README.md` 明确：

```markdown
# 冻结资源库

本目录仅供历史查阅和恢复参考，不参与小程序安装、构建、测试、上传或外部分析。
当前唯一活跃工程位于 apps/miniprogram/。
旧 H5 已停止部署；reference/h5-pwa/deployed/ 是最后部署快照。
历史 Excel 和照片含已下线路线与旧站名，不代表当前运营数据。
```

根目录 `README.md` 只保留当前小程序入口、冻结区说明和常用命令链接。同步重写 `CLAUDE.md`，删除旧 PWA 冻结规则，改为“小程序为唯一活跃工程；reference 为只读冻结区”。

### Task 5: 修正打包工具并生成外部分析交付物

**Files:**
- Modify: `apps/miniprogram/scripts/pack_miniprogram.cjs`
- Modify: `apps/miniprogram/scripts/bundle_for_review.cjs`
- Modify: `apps/miniprogram/scripts/lib/zip_writer.cjs` only if verification exposes a defect
- Create: `apps/miniprogram/review/miniprogram-source.zip`
- Create: `apps/miniprogram/review/miniprogram-analysis.md`

- [ ] **Step 1: 将打包输入输出收进小程序**

两个脚本均以以下目录为根：

```javascript
const ROOT = path.resolve(__dirname, '..')
const SRC_DIR = ROOT
const OUT_DIR = path.join(ROOT, 'review')
```

收集源码时排除：

```javascript
const SKIP_DIRS = new Set([
  'node_modules', 'dist', '.git', 'unpackage', '.probe',
  'review', '.standalone-check',
])
const SKIP_FILES = new Set([
  'dev-build.log', 'project.private.config.json',
  '.env', '.env.local', '.env.production',
])
```

包含 `src/`、`data/`、`scripts/`、`docs/`、工程配置和锁文件；不再生成 `_upstream_data/`。`release/history/` 只留在独立工程，不嵌套进外发 ZIP；Markdown 记录版本归档的位置和用途。

- [ ] **Step 2: 对外发文本统一脱敏**

两个工具在写入外发内容前执行：

```javascript
function sanitize(text) {
  return text
    .replace(/(TENCENT_LBS_KEY\s*=\s*)'[^']*'/g, "$1''")
    .replace(/(DEV_PASSWORD\s*=\s*)'[^']*'/g, "$1'<redacted>'")
    .replace(/(const LBS_KEY\s*=\s*)'[^']*'/g, "$1''")
}
```

ZIP 内的脱敏副本仍保留完整文件结构；空天气 Key 对应项目既有的“未配置则不展示天气”降级路径。实际工程文件不被改写。

- [ ] **Step 3: 生成当前 Markdown，而不是沿用旧审查模板**

`bundle_for_review.cjs` 必须包含以下固定章节：

```text
1. 项目与当前版本
2. 页面和完整用户流程
3. 技术架构、外部服务与隐私边界
4. 数据模型、数据生成和坐标系
5. 当前路线与完整站间参数
6. 18 个站点及坐标
7. 全部 169 趟发车记录（紧凑表格）
8. 预测数据统计与代表性样本
9. 全部当前源码和维护脚本
10. 历史版本、数据变更和审查结论
11. 已修复踩坑与当前已知限制
12. 本次验证结果
13. 给外部分析模型的任务说明
```

数据从 `data/source/` 实时读取；代码从当前工程读取；历史说明从 `docs/` 读取。大 JSON 不重复展开 2607 条预测，改为完整字段说明、总量、每路线数量和有代表性的样本。

- [ ] **Step 4: 生成并检查交付物**

Run:

```bash
cd apps/miniprogram
npm run test:standalone
npm run review:pack
npm run review:markdown
node -e "const fs=require('fs');const p='review/miniprogram-analysis.md';new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(p));console.log('Markdown UTF-8 OK',fs.statSync(p).size)"
python -c "import zipfile; z=zipfile.ZipFile('review/miniprogram-source.zip'); assert z.testzip() is None; print('ZIP OK',len(z.namelist()))"
```

Expected: Markdown 包含上述 13 章、169 行发车表、全部源码；ZIP CRC 完整、路径统一为 `/`，不含 `.env`、私有配置、依赖目录、构建目录、明文口令或 Key。

### Task 6: 静态、数据和独立副本验收

**Files:**
- Verify: 整个 `apps/miniprogram/`
- Temporary: `apps/miniprogram/.standalone-check/`，验收后删除

- [ ] **Step 1: 执行全部静态与数据测试**

Run:

```bash
cd apps/miniprogram
npm run type-check
npm test
npm run build:mp-weixin
```

Expected: 类型检查 0 错误；独立守卫、场景、核心逻辑、定位状态机和坐标测试全部通过；生产构建 `DONE Build complete`。

- [ ] **Step 2: 验证正式包关键配置**

Run:

```bash
node -e "const fs=require('fs');const a=JSON.parse(fs.readFileSync('dist/build/mp-weixin/app.json','utf8'));console.log(a.requiredPrivateInfos,a['lazyCodeLoading']);for(const p of ['index/index','schedule/schedule','map/map','about/about']){const s=fs.readFileSync('dist/build/mp-weixin/pages/'+p+'.js','utf8');console.log(p,/__runtimeHooks\s*=\s*6|__runtimeHooks=6/.test(s))}"
```

Expected: 三个定位接口齐全，启用 `requiredComponents`，四个可分享页面的钩子位掩码均为 6。

- [ ] **Step 3: 在独立副本安装并构建**

Run from `apps/miniprogram/`：

```bash
mkdir -p ../.standalone-check
node -e "const fs=require('fs');fs.cpSync('.', '../.standalone-check/project',{recursive:true,filter:s=>!/(node_modules|dist|review|\.standalone-check)([\\/]|$)/.test(s)})"
cd ../.standalone-check/project
npm ci --registry=https://registry.npmmirror.com --legacy-peer-deps
npm run type-check
npm test
npm run build:mp-weixin
```

Expected: 独立副本不读取上级工程，所有检查通过并产生自己的 `dist/build/mp-weixin/app.json`。

- [ ] **Step 4: 删除临时副本**

Run from `apps/miniprogram/`：

```bash
rm -rf ../.standalone-check
```

Expected: 临时验收文件不进入最终工程和交付包。

### Task 7: 微信开发者工具端到端验收

**Files:**
- Verify: `apps/miniprogram/project.config.json`
- Verify: `apps/miniprogram/dist/dev/mp-weixin/`
- Use: `apps/miniprogram/scripts/mp_probe.cjs`
- Use: `apps/miniprogram/scripts/capture_interface_screenshots.cjs` only for textual locators, not repeated screenshots

- [ ] **Step 1: 启动单一开发构建与自动化端口**

Run:

```bash
cd apps/miniprogram
npm run dev:mp-weixin
```

Expected: `DONE Build complete`，`dist/dev/mp-weixin/app.json` 存在且时间戳新于源码修改。只保留一个 watcher。

启动本机 CLI：

```powershell
& 'D:\02_Softwares\Tencent\微信web开发者工具\cli.bat' auto --project '<当前工作区>\apps\miniprogram' --auto-port 9420
```

Expected: 自动化端口可连接，开发者工具导入路径仍为 `apps/miniprogram/`。

- [ ] **Step 2: 验证基础接口和页面**

Run:

```bash
npm run probe -- page
npm run probe -- setting
npm run probe -- location
npm run probe -- text --selector '.stop-chip,.top-tab,.route-tab'
```

Expected: 能读到当前页面、授权状态和真实定位结果或原始错误；三个 tab 和站点控件均渲染。定位失败时记录逐字错误，不修改业务逻辑掩盖环境问题。

- [ ] **Step 3: 自动化完整用户流程**

使用同一个 `mp_probe.cjs` 的 `--url`、`--tap`、`--tap-text`、`text` 参数和真实 tab 往返，覆盖：

```text
首页站点选择/取消与搜索
行程页同站拦截、正常方案、当天已过班次过滤、总时刻表
车次卡片展开、时间线、在地图上查看
地图路线开关、站名开关、点站面板、回中
关于页和维护者入口
记录页上车→计时→返回→重进→提交→本机历史→复制校准文本
```

Expected: 页面文本和存储记录证明流程成功；记录中的 `routeKey`、`fromSeq`、`toSeq`、`depart_time` 正确。定位测试用真实 tab 往返，不用同页 `reLaunch` 伪造 owner 竞态。

- [ ] **Step 4: DryRun 验证发布链**

Run:

```bash
npm run release:upload -- -DryRun
```

Expected: 脚本构建并找到 `dist/build/mp-weixin/app.json`，确认定位权限声明，打印上传命令，但不连接微信后台、不上传。

### Task 8: 最终差异审查与交付

**Files:**
- Verify: 根目录和 `apps/miniprogram/review/`
- Update: `apps/miniprogram/review/miniprogram-analysis.md` via generator after recording actual verification results

- [ ] **Step 1: 核对数据与版本回溯**

Run:

```bash
node -e "const fs=require('fs');const d=JSON.parse(fs.readFileSync('apps/miniprogram/src/data/departures.json','utf8'));const a=JSON.parse(fs.readFileSync('apps/miniprogram/src/data/arrival_predictions.json','utf8'));console.log({departures:d.length,predictions:a.length})"
git status --short
git diff --stat
```

Expected: 仍为 169/2607；三个上传归档均存在；所有删除与移动均属于已审批设计；没有临时测试产物或本机私有文件进入交付包。

- [ ] **Step 2: 重新生成包含实际验收结果的 Markdown**

Run:

```bash
cd apps/miniprogram
npm run review:markdown
npm run review:pack
```

Expected: 文档只记录实际执行并通过的项目；真机与后台未执行项单独列明，不以模拟器结果替代。

- [ ] **Step 3: 最终交付说明**

报告以下绝对或工作区相对路径：

```text
apps/miniprogram/
reference/
apps/miniprogram/review/miniprogram-source.zip
apps/miniprogram/review/miniprogram-analysis.md
```

同时给出实际测试数量、开发者工具覆盖流程、生产包结果、DryRun 结果和未执行的真机/后台项目。不进行 Git commit、push、微信上传或旧 H5 部署。
