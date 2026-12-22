# 乘车记录增强与分时段校准 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 为小程序加入秒级上车时间、班次推断与人工更正、数据版本、保守的时段/班次覆盖，并合并历史和新增实测重新生成预测。

**Architecture:** 纯函数负责时间、班次匹配和校准算法；Pinia upload store 保存当前记录及匹配结果；生成器按“具体班次 > 时段 > 路线默认”生成每趟预测，地图按 departureId 使用同一份累计秒数。校准原始输入和分析报告与运行数据分离。

**Tech Stack:** uni-app Vue 3、TypeScript、Pinia、Node.js 24、微信开发者工具、miniprogram-automator。

---

### Task 1: 为时间、班次匹配与覆盖优先级建立失败测试

**Files:**
- Create: `apps/miniprogram/scripts/test_calibration_model.mjs`
- Create: `apps/miniprogram/src/utils/trip_inference.ts`
- Create: `apps/miniprogram/src/utils/time_bands.ts`

- [x] **Step 1: 编写测试**

测试真实函数 API：

```ts
localDateTimeOf(ts): string // YYYY-MM-DD HH:mm:ss
inferTrip({ routeKey, stopSeq, boardingAt, dateType, departures, predictions }): TripAssignment | null
timeBandAt(minutes): { key, label, start, end } | null
shouldEnableTimeBand(defaultSeconds, values): boolean
resolveSegmentSeconds({ departureId, stop, departureMinutes, cumulativeSeconds, tripOverrides }): {
  seconds, source, confidence, timeBand?
}
```

测试至少覆盖：首站精确匹配、中途站、提前 120 秒、晚到 900 秒、超窗、候选歧义、旧记录分钟回退、跨零点日期、六个时段、N=1 不启用、N=2 且稳定但差异不足不启用、满足全部阈值才启用，以及具体班次 > 时段 > 默认值。

- [x] **Step 2: 运行并确认 RED**

Run: `node scripts/test_calibration_model.mjs`
Expected: FAIL，明确缺少上述函数或覆盖模块。

- [x] **Step 3: 实现纯函数**

`trip_inference.ts` 只使用传入数据；自动匹配包含 `departureId/departureTime/routeKey/source/confidence/predictedBoardTime/deltaSeconds/ambiguous`。`time_bands.ts` 是页面、生成器和 Node 校验共用的唯一直接导入时段定义，不复制时间段表。

- [x] **Step 4: 运行并确认 GREEN**

Run: `node scripts/test_calibration_model.mjs`
Expected: 全部测试通过，无未匹配结果被编造为班次。

### Task 2: 扩展本机记录、历史与导出

**Files:**
- Modify: `apps/miniprogram/src/utils/measurement.ts`
- Modify: `apps/miniprogram/src/stores/upload.ts`
- Modify: `apps/miniprogram/src/config.ts`
- Modify: `apps/miniprogram/src/pages/record/record.vue`
- Test: `apps/miniprogram/scripts/test_calibration_model.mjs`

- [x] **Step 1: 添加记录模型和 store 状态**

`TripAssignment` 类型由 `trip_inference.ts` 导出。store 增加：

```ts
const tripAssignment = ref<TripAssignment | null>(null)
function setTripAssignment(value: TripAssignment | null): void
```

开始新计时和 reset 时清空；submit 时写入 `boarding_at`、`data_version` 和 `trip`。`data_version` 从 `config.ts` 的 `DATA_VERSION='2026-12-19'` 获取。

- [x] **Step 2: 实现秒级导出且兼容旧记录**

`calibrationRows()` 优先使用 `boarding_at`；有真实 `depart_time` 时使用 `date + boardingClock()`，两者都没有时明确标记“上车时刻未知”，不能使用 `created_at`。有班次时添加 `班次ID/发车时间/来源/置信度`，有数据版本时添加版本。未知时刻记录可以导出和用于总体校准，但不得进入时段分类。

- [x] **Step 3: 接入记录页**

上车后按当前 routeKey、boardIdx+1、boardingTime 和当前日期类型推断；显示“自动匹配/需人工核对/未匹配”。提供当前路线与日期类型的班次 picker，人工选择后写入 `source='manual'`。onShow 时仅在已有计时且没有匹配结果时补推断。

- [x] **Step 4: 验证**

Run: `npm run type-check && node scripts/test_calibration_model.mjs`
Expected: 类型 0 错误，旧记录和人工更正测试通过。

### Task 3: 建立校准输入和可复现分析工具

**Files:**
- Create: `apps/miniprogram/data/calibration/manual_records_2026-12-19.txt`
- Create: `apps/miniprogram/data/calibration/README.md`
- Create: `apps/miniprogram/data/source/trip_overrides.json`
- Create: `apps/miniprogram/scripts/analyze_calibration.cjs`
- Create: `apps/miniprogram/data/calibration/analysis_2026-12-19.md`

- [x] **Step 1: 保存用户原始记录和空覆盖表**

逐字保存用户提供的 42 条记录。`trip_overrides.json` 初始为 `[]`，附 README 说明结构，不伪造班次绑定。

- [x] **Step 2: 实现分析器**

分析器读取当前 route params、历史 remapped JSON 和新增文本，按当前 `routeKey + from + to` 分组。历史记录只进入总体样本；新记录使用日期时间推导段开始时段。输出每段原值、历史 N、新增 N、合并 N、去头尾规则、采用值、时段样本、排除原因和路线总秒数。

- [x] **Step 3: 验证已知样本**

断言：新增输入 42 条，当前有效 32 条，旧路线排除 10 条；历史记录 61 条、232 段且不能用于时段。校验高超楼→空天楼新样本为 `[41,40,39,19]`，当前全局采用值 35；激光所→网球场为 `[59,62,52,48]`，采用 55。

- [x] **Step 4: 生成审计报告**

Run: `node scripts/analyze_calibration.cjs`
Expected: 生成 Markdown 报告，无 NaN、空均值或未解释的排除项。

### Task 4: 重估路线参数并生成全部预测

**Files:**
- Modify: `apps/miniprogram/data/source/route_params.json`
- Modify: `apps/miniprogram/scripts/regenerate_predictions.js`
- Modify: `apps/miniprogram/scripts/lib/data_consistency.cjs`
- Modify: `apps/miniprogram/src/types/index.ts`
- Modify: `apps/miniprogram/src/utils/bus_position.ts`
- Modify: `apps/miniprogram/src/pages/map/map.vue`

- [x] **Step 1: 应用审计后的默认参数**

按分析器输出更新当前直接实测段，保留 N=0 段。目标全程：HX1_NORMAL=854、HX1_DINING=1009、JB1_NORMAL=981、JB2_NORMAL=978；如分析器与目标不同，先查明输入差异。

- [x] **Step 2: 生成器实现覆盖优先级**

逐站累计当前班次的实际段秒数，调用 `resolveSegmentSeconds()`；预测写入 `cumulativeSeconds/arrivalMinutes/arrivalTime`，并在有覆盖时记录 `segmentSeconds/timeBand/estimateSource/estimateConfidence`。具体班次覆盖优先于时段，时段优先于默认参数。

- [x] **Step 3: 地图按当前班次预测插值**

`computeActiveBusPositions()` 增加可选的 `getPredictions(departureId)` 参数；若该班次预测存在，使用其累计秒数和最后累计秒数，否则回退 route pattern。地图调用传入 `scheduleStore.getPredictions`。

- [x] **Step 4: 更新一致性校验并生成**

一致性校验按覆盖优先级计算每趟每站累计值，不再假设所有班次共用静态 cumulativeSeconds。运行：

```bash
npm run data:predictions
npm run data:sync
npm run test:data-consistency
```

Expected: 2607 条预测；ID/站序/引用/预测公式全部通过。

### Task 5: 完整回归、发布检查与原生验收

**Files:**
- Modify: `apps/miniprogram/package.json`
- Modify: `apps/miniprogram/scripts/test_standalone.cjs`
- Modify: `apps/miniprogram/scripts/acceptance_flow.cjs`
- Modify: `apps/miniprogram/docs/VERIFICATION.md`

- [x] **Step 1: 注册新测试和必要文件**

`npm test` 加入 `test:calibration`，独立守卫加入新纯函数、分析器、校准输入和覆盖表。发布检查继续强制执行全部测试。

- [x] **Step 2: 执行静态和发布验收**

Run:

```bash
npm run type-check
npm test
npm run release:check
```

Expected: 所有现有测试与新增测试通过；生产构建成功，定位声明、分享钩子、AppID、版本和包体积检查通过。

- [x] **Step 3: 原生验收**

先确认 dist/dev 时间戳新于源码，再执行 `npm run test:native`。记录页通过真实窗口操作原生 picker 和确认弹窗，检查匹配状态、人工班次选择、返回重进保持与提交；随后执行 `npm run test:native:record` 只读核验秒级 boarding_at、trip 和 data_version 落盘及历史显示。验收后删除本次测试记录并恢复原存储。

- [x] **Step 4: 记录实际结果**

只记录实际通过的检查。真机进程回收、系统时间调整、真实后台和原生分享菜单单独保留。

### Task 6: 文档与外部交付物

**Files:**
- Modify: `apps/miniprogram/docs/DATA_MAINTENANCE.md`
- Modify: `apps/miniprogram/docs/CHANGELOG.md`
- Modify: `apps/miniprogram/README.md`
- Modify: `CLAUDE.md`
- Regenerate: `apps/miniprogram/review/miniprogram-analysis.md`
- Regenerate: `apps/miniprogram/review/miniprogram-source.zip`

- [x] **Step 1: 更新维护说明**

明确默认参数、时段、具体班次的优先级，数据版本维护、样本筛选、报告位置和复现命令。

- [x] **Step 2: 更新变更记录**

记录路线全程变化、实际样本数、排除项、秒级记录与班次推断；不把自动匹配描述为真实调度数据。

- [x] **Step 3: 重新生成并验证交付物**

Run:

```bash
npm run review:markdown
npm run review:pack
npm run test:review
```

Expected: Markdown 和 ZIP 均包含最新代码、校准报告、验证记录和当前数据；ZIP CRC、UTF-8、必要文件和脱敏检查通过。

- [x] **Step 4: 最终工作区检查**

Run: `git diff --check` 和 `git status --short`。
Expected: 无临时副本、探针截图或意外文件；不执行 commit、push 或微信上传。
