# 环线坐车

校园环线班车时刻查询、到站预测、行程规划与线路可视化项目。当前唯一活跃产品是已经投入使用的**微信小程序**。

## 当前工程

小程序位于 [`apps/miniprogram/`](apps/miniprogram/)，可独立安装、构建、调试、维护数据和发布。

```bash
cd apps/miniprogram
npm ci --registry=https://registry.npmmirror.com --legacy-peer-deps
npm run dev:mp-weixin
```

用微信开发者工具直接导入 `apps/miniprogram/`。完整说明见 [`apps/miniprogram/README.md`](apps/miniprogram/README.md)，数据维护见 [`apps/miniprogram/docs/DATA_MAINTENANCE.md`](apps/miniprogram/docs/DATA_MAINTENANCE.md)。

当前版本为 v1.0.4，包含 169 趟发车、2607 条到站预测和 18 个物理站点。

## 冻结资源库

[`reference/`](reference/) 只供历史查阅与恢复参考：

- `reference/h5-pwa/`：已下线的旧 H5 源码、配置、最后部署快照和迁移页。
- `reference/historical-data/`：Excel、原始照片、旧坐标、历史测量备份和制作资料。

冻结区不参与小程序构建、测试、上传或数据同步。当前与历史数据的边界以各目录 README 为准。

## 审查与交付

在小程序工程内执行：

```bash
npm run review:pack
npm run review:markdown
```

输出位于 `apps/miniprogram/review/`：完整脱敏源码 ZIP 与供外部模型分析的单文件 Markdown。

## 设计与实施记录

- `apps/miniprogram/docs/superpowers/specs/2026-12-19-miniprogram-standalone-cleanup-design.md`
- `apps/miniprogram/docs/superpowers/plans/2026-12-19-miniprogram-standalone-cleanup.md`
- `apps/miniprogram/docs/superpowers/specs/2026-12-19-calibration-time-and-trip-design.md`
- `apps/miniprogram/docs/superpowers/plans/2026-12-19-calibration-time-and-trip.md`
- `apps/miniprogram/docs/superpowers/specs/2026-12-19-calibration-integrity-fixes-design.md`
- `apps/miniprogram/docs/superpowers/plans/2026-12-19-calibration-integrity-fixes.md`
