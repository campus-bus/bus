# 环线坐车微信小程序

校园环线班车的发车时刻查询、到站预测、行程规划和线路可视化应用。当前版本 **v1.0.4**，技术栈为 **uni-app + Vue 3 + TypeScript + Vite + Pinia**。

本目录是完整、独立的小程序工程。安装依赖、数据维护、测试、微信开发者工具调试、正式构建、上传和审查打包均可在本目录完成，不依赖上级目录的源码、数据或脚本。

## 当前功能

- 首页：定位门禁、200 米内最多三个附近站、目的地搜索、多起点乘车推荐、即将发车、秒级倒计时和车次时间线。
- 行程：按日期、出发站、目的站和到达期限规划；总时刻表支持按时间或班次查看。
- 地图：腾讯 `<map>`、路线与站点开关、车辆位置推算、站点到站面板、用户定位、全图回中、卫星/标准图层。
- 关于：数据与隐私说明、反馈入口、维护者入口。
- 维护者记录：秒级上车时间、按路线与站序推断班次、原生选择器人工更正、显式未匹配、本机计时、撤销、历史和校准文本复制；当天无排班时明确提示而非弹出空列表。每段导出唯一样本ID，导入去重并校验当前版本站序；旧记录无实际上车时刻时明确标为未知，不使用提交时刻冒充；普通用户无记录入口。

当前数据为 169 趟发车、2607 条到站预测、18 个物理站点。HX1_NORMAL、HX1_DINING、JB1_NORMAL、JB2_NORMAL 的全程参数分别为 854、1009、981、978 秒。所有车辆位置与到站时间均为时刻表推算，不是车载 GPS 实时上报。

## 工程结构

```text
apps/miniprogram/
├── src/
│   ├── pages/            # index / schedule / map / about / record
│   ├── components/       # 车次卡片与站点时间线
│   ├── stores/           # 数据、定位、偏好、地图焦点、维护者记录
│   ├── utils/            # 权威业务纯函数
│   ├── composables/      # 定位状态机、定位与天气
│   ├── data/             # 同步生成的 GCJ-02 运行数据，勿手改
│   └── static/           # 公交、站点、tabBar 和 UI 图标
├── data/
│   ├── source/           # 当前权威 WGS-84 JSON、默认参数与班次覆盖
│   ├── calibration/      # 原始实测、历史输入、实施前快照与可复现报告
│   └── geo/              # 当前活跃 WGS-84 坐标文本
├── scripts/              # 数据、测试、探针、图标、审查和上传工具
├── docs/                 # 当前文档、变更记录和历史审查记录
├── release/history/      # 已上传版本的实际产物归档
├── project.config.json   # 开发者工具开发产物配置
└── package.json          # 独立依赖与全部命令
```

## 安装

在本目录执行：

```bash
npm ci --registry=https://registry.npmmirror.com --legacy-peer-deps
```

Node.js 使用 24，以支持核心测试直接导入 TypeScript 纯模块。不要升级 uni-app 或 Pinia 主线版本来消除旧依赖警告；当前 Pinia 为 2.1.7。

## 微信开发者工具

1. 用微信开发者工具导入 `apps/miniprogram/`，保留工程内 AppID。
2. 在本目录运行：

   ```bash
   npm run dev:mp-weixin
   ```

3. 开发产物位于 `dist/dev/mp-weixin/`，`project.config.json` 的 `miniprogramRoot` 已指向该目录。
4. 只运行一个 dev watcher。启动时开发者工具可能短暂提示缺少 `app.json`；等待 `DONE Build complete` 后重新编译。
5. 页面源码变更后确认开发产物时间戳已更新，避免复测旧包。

三个 tab 为首页、行程、地图；关于与维护者记录是非 tab 页面。

## 数据维护

- `data/source/` 与 `data/geo/` 使用 WGS-84。
- `src/data/` 使用 GCJ-02，转换只发生在同步阶段。
- 路线或坐标变化：`npm run data:geo`。
- 发车或站间秒数变化：`npm run data:predictions`。
- 源数据变化后：`npm run data:sync && npm test`。

详见 `docs/DATA_MAINTENANCE.md`。实测输入、实施前快照和逐段报告位于 `data/calibration/`；分析器支持新版秒级导出回读，`--apply` 后才应用参数。具体班次覆盖 > 达标时段覆盖 > 路线默认值；当前有时段覆盖 0 项、具体班次经验覆盖 1 项（S0128）。历史 Excel 和 H5 数据位于冻结资源库，不是当前数据源。

## 类型、测试与构建

```bash
npm run type-check
npm test
npm run build:mp-weixin
```

`npm test` 依次运行：

1. 独立工程依赖与原生验收防误判守卫；
2. 真实数据场景回归；
3. 直接导入当前源码的核心逻辑回归；
4. 持续定位异步状态机回归；
5. 坐标锚点、374 个坐标和双重转换校验；
6. 运行数据一致性与覆盖优先级；
7. 外部建议修复回归；
8. 校准模型、班次推断、样本统计与报告基线。

生产包输出到 `dist/build/mp-weixin/`。发布前还应检查定位权限声明、分享钩子、主包体积和关键页面流程。

## 调试探针

先开启微信开发者工具自动化端口，再执行：

```bash
npm run probe -- page
npm run probe -- setting
npm run probe -- location
npm run probe -- weather
npm run probe -- storage
npm run probe -- privacy
npm run probe -- text --selector '.stop-chip,.top-tab,.route-tab'
npm run test:native
```

`test:native` 需要先登录开发者工具并建立 9420 自动化端口，覆盖首页、行程、地图控件和关于页，结束时恢复验收前的本地存储。自定义组件内部按钮和原生地图点站可结合真实窗口点击验收，不依赖 SDK 合成原生事件。

记录页的原生班次选择器与确认弹窗需要单独验收：正常解锁维护者入口，选择接驳2路并上车，通过真实 picker 更正班次，计时、返回重进后在确认弹窗中提交。随后执行 `EXPECTED_DEPARTURE_ID=S0158 npm run test:native:record`（Git Bash；其他有效人工班次可省略环境变量）。该脚本只读核验实际落盘字段、样本ID、分析器回读和历史卡片，不合成 picker 事件、不模拟 `showModal`，也不自动删除记录；检查后通过页面“撤销”删除测试数据并恢复维护者状态。无排班记录可使用 `EXPECTED_ROUTE_KEY=HX1_NORMAL EXPECTED_TRIP_SOURCE=unmatched EXPECTED_TO=东门 npm run test:native:record`；存在其他历史时用 `EXPECTED_RECORD_ID` 精确指定本次记录。

探针通过同步启动、storage 写回、Node 轮询和硬超时工作。不要在 `evaluate` 中直接返回 Promise 或 Pinia 响应式对象。持续定位页面测试使用真实 tab 往返，避免同页 `reLaunch` 制造所有权竞态。

## 天气与定位

- 天气是可选功能，使用腾讯位置服务和固定校园坐标，不发送用户位置。
- 未配置 Key、请求失败或域名未配置时，不展示天气，其余功能继续工作。
- `manifest.json` 声明 `getLocation`、`startLocationUpdate`、`onLocationChange`，实际可用性还受微信后台权限与真机环境影响。
- 位置仅在本机使用；离开首页/地图或切后台时停止持续监听。

## 发布

```bash
npm run release:check
npm run release:upload -- -DryRun
```

`release:check` 统一执行类型检查、全部回归、运行数据一致性校验、正式构建、版本/AppID/定位声明/分享钩子/包体积检查。上传脚本也会强制执行这道检查。

DryRun 只构建并验证正式包，不上传。正式发布时去掉 `-DryRun`，脚本会构建 `dist/build`、检查定位声明，并且只有看到 CLI 的 `√ upload` 才认定成功。

每次实际上传后：

1. 同时更新 `package.json`、`src/manifest.json` 的版本号与 `versionCode`。
2. 创建并推送 annotated tag。
3. 将实际上传产物归档到 `release/history/`。
4. 在 `docs/CHANGELOG.md` 记录数据或行为变化。

v1.0.4 已于 2026-12-22 通过 `release:upload` 上传为微信开发版；提交审核与公开发布由维护者在微信后台操作。

## 外部分析交付物

```bash
npm run review:pack
npm run review:markdown
```

输出到 `review/`：

- `miniprogram-source.zip`：当前源码、数据、脚本、文档和版本记录的脱敏副本；历史二进制上传归档留在 `release/history/`，不嵌套进外发包。
- `miniprogram-analysis.md`：项目、业务、数据、源码、历史、验证结果和外部分析任务说明。

输出目录不会打入自身；本机私有配置、依赖、构建产物、口令和密钥会排除或脱敏。

## 版本回溯

当前保留 `v1.0.1`、`v1.0.2`、`v1.0.3`、`v1.0.4` 的实际上传归档。当前 Git 分支、标签和冻结区分别承担源码回溯、版本定位与历史资料查询职责。
