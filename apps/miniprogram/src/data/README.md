# src/data — 小程序运行时数据（GCJ-02）

本目录由工程内 `scripts/sync_miniprogram_data.js` 生成，请勿手改。

| 项 | 说明 |
|---|---|
| 权威源数据 | `data/source/*.json`，WGS-84 |
| 本目录坐标 | GCJ-02，与微信定位、腾讯 `<map>`、腾讯位置服务一致 |
| 坐标转换 | 只在 `npm run data:sync` 时执行，运行期不转换 |
| 含坐标的文件 | `stations.json`、`route_stops.json`、`route_paths.json` |
| 其他文件 | `departures.json`、`route_params.json`、`arrival_predictions.json`，仅压缩不同步坐标 |

新增含坐标的数据文件时，必须同时加入同步脚本的 `COORD_FILES` 与坐标校验清单。直接把 WGS-84 坐标粘贴到本目录会造成约 670 米偏移；重复转换也无法靠转换函数的自检发现，必须运行完整坐标校验。

```bash
npm run data:sync
npm run test:coord
```

完整维护流程见 `docs/DATA_MAINTENANCE.md`。
