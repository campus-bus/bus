# 高优先级校准与原生边界修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 防止异常或重复样本污染预测，修复首发站高亮与定位旧启动接管，并消除记录页空班次滚轮。

**Architecture:** 计时质量使用零依赖纯函数；校准文本携带已有记录ID；分析器执行去重和版本化站序校验；发布守卫拒绝无效覆盖。页面只负责展示与原生交互，定位继续由纯状态机管理。

**Tech Stack:** uni-app Vue 3、TypeScript、Pinia、Node.js 24、微信开发者工具、miniprogram-automator。

## Global Constraints

- 保留当前169趟发车、2607条预测和854/1009/981/978秒路线全程。
- 保留“明确撤销权限清除、暂时异常保留上次有效位置”的既定设计。
- 不引入后端、账户或新定位权限，不伪造班次或历史时间。
- 不合成 picker change，不模拟 `showModal` 冒充原生确认。
- 按用户既有约束，不执行 Git commit、push 或微信上传。

---

### Task 1: 异常计时质量规则

**Files:**
- Create: `apps/miniprogram/src/utils/measurement_quality.ts`
- Modify: `apps/miniprogram/src/stores/upload.ts`
- Modify: `apps/miniprogram/src/pages/record/record.vue`
- Test: `apps/miniprogram/scripts/test_calibration_model.mjs`

**Interfaces:**
- Produces: `segmentDurationStatus(seconds): 'valid' | 'invalid' | 'review'` 和 `MAX_SEGMENT_SECONDS=1800`。
- `uploadStore.recordSegment()` 返回 `'valid' | 'invalid' | 'review' | null`；`null` 表示当前没有进行中的计时。

- [x] **Step 1: 写失败测试**

```js
assert(segmentDurationStatus(0) === 'invalid')
assert(segmentDurationStatus(-1) === 'invalid')
assert(segmentDurationStatus(1) === 'valid')
assert(segmentDurationStatus(1800) === 'valid')
assert(segmentDurationStatus(1801) === 'review')
assert(segmentDurationStatus(NaN) === 'invalid')
```

- [x] **Step 2: 确认 RED**

Run: `node scripts/test_calibration_model.mjs`
Expected: 新增质量测试因函数尚不存在而失败。

- [x] **Step 3: 实现并接线**

```ts
export function segmentDurationStatus(seconds: number): SegmentDurationStatus {
  if (!Number.isFinite(seconds) || !Number.isInteger(seconds) || seconds <= 0) return 'invalid'
  return seconds > MAX_SEGMENT_SECONDS ? 'review' : 'valid'
}
```

`recordSegment()` 对 `invalid` 不写段，对 `review` 保留原始段。页面分别提示“计时无效，请重新计时”和“该段超过30分钟，校准时需人工复核”。有效段维持原行为。

- [x] **Step 4: 确认 GREEN**

Run: `node scripts/test_calibration_model.mjs && npm run type-check`
Expected: 新规则通过，类型0错误。

### Task 2: 样本唯一ID、去重和站序校验

**Files:**
- Modify: `apps/miniprogram/src/utils/measurement.ts`
- Modify: `apps/miniprogram/scripts/analyze_calibration.cjs`
- Modify: `apps/miniprogram/scripts/record_acceptance.cjs`
- Test: `apps/miniprogram/scripts/test_calibration_analysis.cjs`

**Interfaces:**
- `MeasurementSlice` 增加可选 `id?: string`。
- 导出新增 `样本<记录ID>:<段序号>`；无ID旧记录保持兼容。
- 解析结果增加 `sampleId`、`dataVersion`；排除项说明重复、版本或站序原因。

- [x] **Step 1: 写失败测试**

构造 `id='ride-1'`、一段58秒的记录，断言导出包含 `样本ride-1:1`。将同一导出复制1、2、3次传给 `analyze({rawText, history:[]})`，断言有效样本数、时段样本数、默认参数和预测参数一致。补充无ID完全重复行的疑似重复报告、当前版本错误站序、缺失站序、版本不符和合法 `1→2` 反例。

- [x] **Step 2: 确认 RED**

Run: `node scripts/test_calibration_analysis.cjs`
Expected: 新ID、幂等和站序断言失败，原42/32/10及路线总秒数断言保持通过。

- [x] **Step 3: 实现最小规则**

导出段使用 `rec.segments.entries()` 生成稳定段序号；解析器在时间段之后接受可选 `样本<无空白ID>`。重复ID不进入统计，也不累计经过时间；无ID完全相同行进入人工确认。带当前版本的记录按 `patterns` 校验路线、相邻站序和站名，其他版本进入人工核对。时段集合以乘车记录身份去重。

- [x] **Step 4: 确认 GREEN 与原报告不变**

Run: `node scripts/test_calibration_analysis.cjs && node scripts/analyze_calibration.cjs`
Expected: 新增测试通过；原始42条、有效32条、旧路线排除10条；总秒数854/1009/981/978、覆盖0不变。

### Task 3: 发布端业务合理性与无效覆盖

**Files:**
- Modify: `apps/miniprogram/scripts/lib/data_consistency.cjs`
- Test: `apps/miniprogram/scripts/test_data_consistency.cjs`

**Interfaces:**
- 复用 `TIME_BANDS` 与 `resolveSegmentSeconds()`，不新增预测规则。

- [x] **Step 1: 写失败反例**

分别将非首发默认段改为0或负数；添加首站999秒覆盖、重复站序覆盖、非正数覆盖、未知时段键和样本数不足2的时段覆盖。源数据与运行数据同步修改，排除仅“漏同步”造成的报错，要求出现对应业务错误。

- [x] **Step 2: 确认 RED**

Run: `node scripts/test_data_consistency.cjs`
Expected: 当前数据通过，新增反例失败。

- [x] **Step 3: 实现校验**

首站默认段必须为0；其余默认段必须大于0。覆盖键使用 `departureId + stopSeq` 去重，首站覆盖拒绝。时段键必须存在于 `TIME_BANDS`，秒数大于0且样本数为至少2的整数。不要修改预测生成公式。

- [x] **Step 4: 确认 GREEN**

Run: `node scripts/test_data_consistency.cjs`
Expected: 当前数据及全部反例通过。

### Task 4: 空班次状态与首发站高亮

**Files:**
- Modify: `apps/miniprogram/src/utils/trip_inference.ts`
- Modify: `apps/miniprogram/src/utils/stop_seq.ts`
- Modify: `apps/miniprogram/src/pages/record/record.vue`
- Modify: `apps/miniprogram/src/pages/index/index.vue`
- Test: `apps/miniprogram/scripts/test_calibration_model.mjs`
- Test: `apps/miniprogram/scripts/test_core_logic.mjs`

**Interfaces:**
- `tripStatusTextOf(trip, availableTripCount): string` 统一空排班文案。
- `destinationHighlightSeq({ candidateStop?, isOriginDeparture?, destSeq? }): number` 统一首发站高亮边界。

- [x] **Step 1: 写失败测试**

```js
assert(tripStatusTextOf(unmatchedTrip, 0).includes('当天该线路未安排班次'))
assert(destinationHighlightSeq({ isOriginDeparture: true, destSeq: 14 }) === 0)
assert(destinationHighlightSeq({ candidateStop: '研究生宿舍楼', isOriginDeparture: true, destSeq: 6 }) === 6)
```

- [x] **Step 2: 确认 RED**

Run: `node scripts/test_calibration_model.mjs && node scripts/test_core_logic.mjs`
Expected: 新函数缺失导致新增断言失败。

- [x] **Step 3: 实现页面行为**

候选为0时渲染说明而非 picker。有候选时增加“未匹配／不关联班次”选项，选择后将 `tripAssignment` 设为 unmatched。`dateType` 从 `boardingTime || getNow()` 对应的日期计算。首页在存在 `candidateStop` 时保留目的地站名与 `destSeq`，直接查询首发事件保持原展示。

- [x] **Step 4: 确认 GREEN**

Run: `node scripts/test_calibration_model.mjs && node scripts/test_core_logic.mjs && npm run type-check`
Expected: 新增测试与类型检查通过。

### Task 5: 定位旧启动接管与回前台复核

**Files:**
- Modify: `apps/miniprogram/src/composables/watch_machine.ts`
- Modify: `apps/miniprogram/src/composables/useGeolocation.ts`
- Test: `apps/miniprogram/scripts/test_geo_state.mjs`
- Test: `apps/miniprogram/scripts/test_report_fixes.mjs`

**Interfaces:**
- 保持 `WatchPort`、`WatchSnapshot` 和页面 API 不变。

- [x] **Step 1: 写失败状态序列**

重放“首页启动在途 → 离页 → 地图需要定位 → 旧启动成功”，断言只启动一次、接管成功、注册一次且 `watching=true`。再覆盖旧成功但已离页、旧失败后仍需定位、明确撤销权限三种边界。检查 `onAppShow` 在恢复前先暂停意愿并读取真实授权。

- [x] **Step 2: 确认 RED**

Run: `node scripts/test_geo_state.mjs && node scripts/test_report_fixes.mjs`
Expected: 旧代码出现第二次启动或未接管，新增断言失败。

- [x] **Step 3: 实现最小修复**

旧启动成功且 `shouldWatch()` 时直接设置 watching 并 attach；不需要时 stop；失败时按是否过期决定上报或收敛重试。`onAppShow` 先 `setWant(false)` 阻止旧授权自动恢复，再 `setForeground(true)` 并调用 `init(false)` 复核真实授权。不得修改位置坐标的保留策略。

- [x] **Step 4: 确认 GREEN**

Run: `node scripts/test_geo_state.mjs && node scripts/test_report_fixes.mjs`
Expected: 全部定位与报告回归通过。

### Task 6: 完整验收、文档和交付物

**Files:**
- Modify: `apps/miniprogram/docs/VERIFICATION.md`
- Modify: `apps/miniprogram/docs/CHANGELOG.md`
- Modify: `apps/miniprogram/docs/DATA_MAINTENANCE.md`
- Modify: `apps/miniprogram/README.md`
- Modify: `CLAUDE.md`
- Regenerate: `apps/miniprogram/review/miniprogram-analysis.md`
- Regenerate: `apps/miniprogram/review/miniprogram-source.zip`

- [x] **Step 1: 完整静态与发布验收**

Run: `npm test && npm run release:check`
Expected: 全部测试0失败，生产构建成功，发布守卫通过。

- [x] **Step 2: 原生记录验收**

确认开发产物新于源码，运行 `npm run test:native`。真实窗口选择环1，确认当天无排班说明且不会出现空滚轮；验证非法零秒、未匹配提交、样本ID、导出回读及历史卡片。只删除本次新建记录，恢复验收前历史与维护者状态，不覆盖用户已有计时。

- [x] **Step 3: 文档与外发物**

记录实际结果和仍未执行的真机项目。运行 `npm run review:markdown && npm run review:pack && npm run test:review`，确认最新源码、校准报告和验证记录进入交付物且脱敏。

- [x] **Step 4: 工作区检查**

Run: `git diff --check && git status --short`
Expected: 无临时截图、测试副本或意外文件；保留当前未提交变更，不执行上传。
