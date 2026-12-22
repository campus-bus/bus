# CLAUDE.md

## 当前边界

本项目当前唯一活跃产品是 `apps/miniprogram/` 中的微信小程序，当前工程版本 v1.0.4，已于 2026-12-22 上传为微信开发版；已发布并投入使用的既有版本为 v1.0.3，实际上传和发布状态以验收记录为准。

- 活跃功能、修复和维护只进入 `apps/miniprogram/`。
- `reference/` 是冻结资源库，仅供阅读与恢复参考，不参与构建、测试、同步或上传。
- 旧 H5 已下线，其源码和最后部署快照在 `reference/h5-pwa/`。
- 历史 Excel、照片、旧坐标和测量备份在 `reference/historical-data/`。
- 不要把冻结区的旧线路、站名、坐标、后端或脚本直接复制回当前工程。

## 独立工程

在 `apps/miniprogram/` 执行全部命令：

```bash
npm ci --registry=https://registry.npmmirror.com --legacy-peer-deps
npm run dev:mp-weixin
npm run type-check
npm test
npm run build:mp-weixin
```

技术栈为 uni-app Vue 3、TypeScript、Vite、Pinia 2.1.7。Node.js 24 用于直接导入 TypeScript 纯模块的回归测试。不要为消除依赖警告而升级 uni-app 或 Pinia 主线版本。

微信开发者工具导入 `apps/miniprogram/`。开发产物是 `dist/dev/mp-weixin/`，生产产物是 `dist/build/mp-weixin/`；`project.config.json` 使用 `miniprogramRoot`，不是 `srcMiniprogramRoot`。

## 页面与状态

- 三个 tab：首页 `index`、行程 `schedule`、地图 `map`。
- 非 tab 页面：关于 `about`、维护者记录 `record`。
- `stores/schedule.ts` 直接 import 运行 JSON，并建立班次、站点、路线索引。
- `stores/upload.ts` 保存维护者本机记录与进行中的计时状态。
- `stores/preference.ts` 在启动时冻结站点频次排序，避免点击后按钮跳位。
- `stores/map_focus.ts` 在首页与地图 tab 之间传递一次性车辆聚焦目标。
- `composables/watch_machine.ts` 是持续定位的纯状态机，`useGeolocation.ts` 只负责微信副作用与响应式状态。

## 数据与坐标

当前数据：169 趟发车、2607 条预测、18 个站点。工作日 132 趟，周末/节假日 37 趟。

四种路线模式：

| routeKey | 含义 | 站数 | 全程秒数 |
|---|---|---:|---:|
| HX1_NORMAL | 环线1路普通 | 14 | 854 |
| HX1_DINING | 就餐专线，高超楼发车 | 9 | 1009 |
| JB1_NORMAL | 接驳1路，顺时针 | 17 | 981 |
| JB2_NORMAL | 接驳2路，逆时针 | 17 | 978 |

数据链：

```text
data/geo + data/source（WGS-84，权威输入）
  → scripts/regenerate_from_txt.js（路线/坐标变化时）
  → scripts/regenerate_predictions.js（发车/站间秒数变化时）
  → scripts/sync_miniprogram_data.js（压缩 + 转 GCJ-02）
  → src/data（运行数据，勿手改）
```

实测校准由 `scripts/analyze_calibration.cjs` 读取 `data/calibration/` 的原始输入与实施前快照；`--apply` 才会更新路线参数。新记录导出的秒级文本可直接回读。报告原值使用实施前快照，避免应用后再次分析时把新值误写成旧值。

坐标只由 `scripts/lib/coord.js` 在同步时转换。`selfCheck()` 不能识别双重转换，必须运行 `npm run test:coord`，其绝对锚点和全量坐标比对可以识别漏转与重复转换。新增含坐标的数据文件必须同时加入同步、坐标校验和独立守卫清单。

详细流程见 `apps/miniprogram/docs/DATA_MAINTENANCE.md`。

## 业务不变量

1. 接驳线的高培楼、网球场、激光所在一圈中出现两次，任何按站名定位的代码都必须考虑全部 `stopSeq`，禁止 `indexOf(站名)` 取第一次。
2. 行程规划与首页目的地推荐使用 `findBestRide()` 枚举上下车组合，取乘车时间最短的合法方案。
3. 首页默认附近视图过滤 `isDepartureStop` 和 `isReturnStop`；手动选站时保留首发但排除回程终点；地图完整展示首发与回程，分别标明可上车与不能上车。
4. 今天已错过上车时间的班次不推荐；正好到点算已过；未来日期不按当前时间过滤；总时刻表保持全量。
5. 多起点推荐先比较可上车、步行来不及、已过站三个档位，再比较距离与到达时间。
6. 已过站和已发车保留 5 分钟，卡片与状态文案一起消失。
7. 首页附近站为 200 米内最多三站，校园服务半径 3km，步行速度 1.3m/s。
8. 就餐专线仍属于数据里的“环线1路”，由 `HX1_DINING` 区分；环线1路与就餐专线仅工作日运行。
9. 周末和法定节假日共用 `weekend_holiday`；2026、2027 年节假日与调休内置，后续年份需继续维护。
10. 所有到站和车辆位置都是估算，地图必须保留“车辆位置为时刻表推算”的说明。

## 定位与隐私

持续定位必须同时满足：前台、有页面持有、用户愿意、未拒绝。所有开关都通过状态机，不在其他位置直接调用开始或停止监听。

只有确实不该继续监听时才增加 epoch；正常重复同步不能作废旧回调。旧启动成功且仍需要定位时直接接管，不重复启动。回前台先暂停旧状态恢复，再读取真实授权；授权读取使用单调递增请求代号，旧成功/失败回调不得覆盖最新结果。隐私授权与设置页返回后都要复核页面归属和前后台状态。天气请求使用固定校园坐标，不发送用户位置。

地图顶部最近站距离提示是持续定位申请材料的界面证据，不要删除。位置接口申请材料和真机行为需要一致。

## 维护者记录

- 记录页返回即销毁，进行中的 `boardIdx`、线路和计时状态必须放 store。
- 每段保存 `routeKey`、`fromSeq`、`toSeq` 和实际上车时刻；新记录以 `boarding_at` 保存秒级上车时间，旧记录不补造秒数。
- `tripAssignment` 保存自动推断、人工选择或明确未匹配的结果；人工结果不被后续自动刷新覆盖。推断只代表时刻表匹配，不是真实调度证明。当天无排班时显示原因，不打开空 picker。
- 每段导出 `样本<Measurement.id>:<段序号>`，分析器按ID去重；无ID完全重复行进入疑似重复人工确认。当前 `DATA_VERSION` 新记录严格校验站序与站名，旧记录继续按物理路段兼容。
- 非正整数计时不写入；超过1800秒保留原始记录但提示人工复核，分析器隔离异常样本。发布校验拒绝非首发非正数、首站/重复覆盖和非法时段配置。
- 预测段秒数按具体班次覆盖、达标的时段覆盖、路线默认值的顺序解析；`trip_overrides.json` 当前仅包含 S0128 的实际经验校准，不能凭未确认推断批量写入；具体班次覆盖只影响对应 `departureId`。
- 回退要同时恢复站名与站序。
- 记录仅保存在本机，最多 200 条；复制文本使用有依据的上车时刻。缺少 `boarding_at` 和 `depart_time` 时明确标记“上车时刻未知”，禁止把 `created_at` 提交时刻当作上车时刻；未知时刻记录仍可导出和用于总体校准，但不能进入时段分类。
- 进行中计时尚未做跨进程持久化，小程序被系统杀掉后会丢失，不能把页面往返恢复等同于进程恢复。

## 验证纪律

相关修改批量完成后统一验证：

```bash
npm run type-check
npm test
npm run build:mp-weixin
npm run release:upload -- -DryRun
```

探针使用：

```bash
npm run probe -- location
npm run probe -- setting
npm run probe -- privacy
npm run probe -- page
```

同一时刻只运行一个 dev watcher。出现“改了没反应”先检查最新构建日志和 `dist/dev` 时间戳；`dev-build.log` 可能包含历史追加错误。探针不返回 Promise 或 Pinia 代理，持续定位测试走真实 tab 往返。

模拟器结果不能冒充真机结果。原生隐私弹窗、系统定位开关、真实前后台和原生分享菜单需要真机确认。

原生 picker 与 `showModal` 由真实窗口操作，不能用合成 change 或模拟弹窗冒充。`npm run test:native` 负责 SDK 主流程；实际选择班次并提交后，`npm run test:native:record` 只读核验落盘与历史显示，不自动删除真实记录。包含弹窗模拟的旧会话曾出现 `wx.showModal=undefined`，恢复调用未修复；关闭重开当前项目并重新绑定 9420 后恢复，不应修改业务代码掩盖宿主异常。

## 发布与回溯

- 正式发布上传 `dist/build`，不是 `dist/dev`。
- 微信 CLI 上传失败也可能返回退出码 0，必须看到 `√ upload`。
- 上传版本同时更新 package 版本、manifest `versionName` 和 `versionCode`。
- 已上传版本建立 annotated tag，实际产物归档到 `release/history/`。
- 数据与行为变更记录到 `docs/CHANGELOG.md`。

## 外部分析交付

```bash
npm run review:pack
npm run review:markdown
```

输出在 `review/`。外发内容不得包含本机私有配置、`.env`、明文口令或 Key；ZIP 使用 `scripts/lib/zip_writer.cjs` 保证中文文件名 UTF-8 和正斜杠路径。

中文文件使用显式 UTF-8 工具读写，不用 PowerShell `Set-Content` 改写。一次性历史脚本不重新运行；确需参考时先阅读冻结区说明和 Git 历史。
