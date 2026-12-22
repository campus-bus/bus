# 数据维护指南

## 权威来源

小程序独立维护两类输入：

- `data/geo/站点经纬度信息路径细化.txt`：当前站点顺序、站点坐标和路径中间点，WGS-84。
- `data/source/*.json`：当前发车记录、路线站间秒数、站点、路线站点、路径和到站预测，WGS-84。

`src/data/*.json` 是同步生成的 GCJ-02 运行数据，不是手工维护入口。历史 Excel、照片、旧坐标和测量备份位于仓库的冻结资源库，不参与当前构建。

## 当前数据文件

| 文件 | 职责 | 维护方式 |
|---|---|---|
| `departures.json` | 每趟发车的日期类型、线路、班次、发车时刻和可信度 | 根据新的确认资料编辑 |
| `route_params.json` | 每条路线的站序、默认站间秒数、达标的时段覆盖、累计秒数和全程秒数 | 根据确认路线或可复现的实测校准更新 |
| `trip_overrides.json` | 具体班次、具体站序的人工确认覆盖 | 确认 `departureId` 与站序后编辑；初始为空 |
| `route_stops.json` | 每条路线每次经过站点的名称与坐标 | 通常由坐标脚本生成 |
| `route_paths.json` | 地图折线和车辆位置插值路径 | 通常由坐标脚本生成 |
| `stations.json` | 物理站点字典与人工选定坐标 | 坐标脚本保留已有人工校准值 |
| `arrival_predictions.json` | 每趟车每站预计到达时间 | 只由预测脚本生成 |

当前有 169 趟发车、2607 条预测和 18 个物理站点。接驳线的高培楼、网球场、激光所在一圈中出现两次，必须按 `stopSeq` 区分。

## 标准操作

在 `apps/miniprogram/` 目录执行。

### 修改路线、站点顺序或路径坐标

```bash
# 编辑 data/geo/站点经纬度信息路径细化.txt
npm run data:geo
npm run data:sync
npm test
```

`data:geo` 更新 `route_stops.json`、`route_paths.json` 和 `stations.json`。接驳1路仍由接驳2路反转派生。若站序或站间距离变化影响预测，还要维护 `route_params.json` 并运行 `data:predictions`。

### 修改发车时刻或站间秒数

```bash
# 编辑 data/source/departures.json 或 route_params.json
npm run data:predictions
npm run data:sync
npm test
```

修改站间秒数时，同步更新对应 `finalSegmentSeconds`、后续 `cumulativeSeconds` 和路线 `totalSeconds`。原始发车时刻只能根据新的确认资料修改，并在 `docs/CHANGELOG.md` 记录来源与影响。运营数据变化时同步更新 `src/config.ts` 的 `DATA_VERSION`，供之后的新记录标识数据口径；旧记录保持原值。

### 新增含坐标的数据文件

1. 将文件加入 `scripts/sync_miniprogram_data.js` 的 `FILES`。
2. 若含经纬度，同时加入 `COORD_FILES`。
3. 将同样的文件加入 `scripts/check_coord.js` 的校验清单。
4. 将文件加入 `scripts/test_standalone.cjs` 的必要文件清单。
5. 执行同步与全部测试。

## 坐标纪律

- `data/source/` 和 `data/geo/`：WGS-84。
- `src/data/`：GCJ-02。
- 转换只发生在 `data:sync`，实现为 `scripts/lib/coord.js`。
- 微信 `onLocationChange`、腾讯地图和腾讯位置服务直接使用 GCJ-02。
- `selfCheck()` 的 550–800 米偏移检查不能识别重复转换；`npm run test:coord` 的绝对锚点与全量坐标比对才可以。
- 任何坐标相关变更都必须运行 `npm run test:coord`，不能只看地图上的大致位置。

## 实测校准

记录页为维护者工具，记录只存本机，最多 200 条。点击“上车”时保存秒级 `boarding_at`，记录日期也按该时刻生成；每段只保存路线、站序和段秒数，不重复保存每站时间戳。旧记录有真实 `depart_time` 时保留分钟回退；缺少实际上车时刻时明确显示“上车时刻未知”，不得使用 `created_at` 提交时刻补齐。秒数、班次和版本等缺失字段不补造。

### 班次匹配与更正

- 自动推断只使用相同路线、日期类型和上车站序的预测，接受提前不超过 120 秒、晚到不超过 900 秒的候选。
- 偏差不超过 120 秒为高置信度，不超过 300 秒为中置信度，其余为低置信度；候选接近时标记歧义并降为低置信度。
- 通过原生班次选择器人工更正后，保存 `source=manual`、`confidence=manual`，返回重进不覆盖该选择。
- 未匹配时仍可保存，并明确标记；自动推断只用于辅助校准，不是真实调度证明，不能据此批量生成具体班次覆盖。
- 新记录还包含 `trip` 和 `data_version`。每段导出 `样本<Measurement.id>:<段序号>`，重复导入同一ID只计一次；无ID完全重复行进入疑似重复人工核对。时段门槛按不同乘车记录计数，不按文本行数计数。
- 非正整数不写入新计时；超过1800秒的原始记录保留，但显示人工复核提示。分析器隔离非正整数、非有限数、超长、重复和版本/站序不符的样本，原始输入和排除原因均保留。历史输入也执行相同质量规则，异常历史段进入带记录/段序号的排除报告，不参与总体统计。
- 带当前 `dataVersion` 的记录严格校验路线、站序、站名和相邻关系；旧记录无版本时仍按当前物理路段兼容。导出的秒级文本可直接由当前分析器回读，包括未匹配记录。

### 分析、应用与生成

本批次的原始记录、历史输入、实施前参数快照和审计报告位于 `data/calibration/`，说明见该目录 `README.md`。在工程目录执行：

```bash
node scripts/analyze_calibration.cjs
node scripts/analyze_calibration.cjs --apply
npm run data:predictions
npm run data:sync
npm test
```

第一条只生成报告；`--apply` 才更新路线默认参数和达标的时段覆盖。报告原值来自 `route_params_before_2026-12-19.json`，不是应用后的参数。新批次应保留独立原始输入与实施前快照，不能用旧批次覆盖后续已确认的路线调整。

样本按当前 `routeKey + from + to` 统计，接驳双向不混合。N≥5 去最小值和最大值后取均值，N=1–4 直接取均值，N=0 保留现值。历史 61 条、232 段只用于总体校准；其提交时刻不能冒充上车时刻。旧军体活动中心路线不能套到当前高培楼路线，误触、异常停车和路线不符的样本必须排除并说明原因。

### 覆盖优先级

每个站间段依次采用：具体 `departureId + stopSeq` 的人工确认覆盖、达标的时段覆盖、路线默认 `finalSegmentSeconds`。时段覆盖须同时满足：

1. 至少 2 条有可靠上车时刻的当前直接样本；
2. 样本极差不超过 15 秒；
3. 与默认值的绝对差至少 5 秒且相对差至少 10%。

当前没有时段达到阈值。`trip_overrides.json` 包含 S0128（工作日16:45接驳2路）的单趟经验校准：返程高培楼由16:55:48调整为16:58:30，来源为 `manual_observation`，其他班次不受影响；这不是已证实的全天分时段规律，后续用分段实测替换。时段按预计的当前段开始时刻选择，逐站累计生成预测；地图按 `departureId` 使用同一班次的累计秒数。应用覆盖后必须重新生成预测并运行一致性测试。历史算法资料和旧 Supabase 脚本只供查阅，不属于当前运行链。

## 数据变更记录

每次变更发车、路线、站序、坐标或站间秒数，都在 `docs/CHANGELOG.md` 记录：

- 变更日期与确认来源；
- 修改的文件和业务口径；
- 发车数、预测数及站序变化；
- 实际运行的验证命令和结果。
