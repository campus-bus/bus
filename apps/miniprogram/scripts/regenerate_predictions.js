// 根据更新后的 route_params.json 重新生成 arrival_predictions.json

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveSegmentSeconds } from '../src/utils/time_bands.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data', 'source');

const routeParams = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'route_params.json'), 'utf-8'));
const departures = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'departures.json'), 'utf-8'));
const tripOverrides = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'trip_overrides.json'), 'utf-8'));

// 按 routeKey 索引 routeParams
const patternMap = new Map();
for (const rp of routeParams) {
  patternMap.set(rp.routeKey, rp);
}

// 按 departureId 索引 departures
const departureMap = new Map();
for (const d of departures) {
  departureMap.set(d.recordId, d);
}

console.log('📊 路线模式:');
for (const [key, rp] of patternMap) {
  console.log('  ' + key + ': ' + rp.stops.map(s => s.currentStop).join(' → '));
}

// 重新生成预测
const predictions = [];

for (const dep of departures) {
  const pattern = patternMap.get(dep.routeKey);
  if (!pattern) {
    console.log('⚠️ 未找到路线模式: ' + dep.routeKey + ' (departureId: ' + dep.recordId + ')');
    continue;
  }

  let cumulativeSeconds = 0;
  for (const stop of pattern.stops) {
    const resolution = stop.stopSeq === 1
      ? { seconds: 0, source: 'route', confidence: 'default', timeBand: undefined }
      : resolveSegmentSeconds({
          departureId: dep.recordId,
          stop,
          departureMinutes: dep.departureMinutes,
          cumulativeSeconds,
          tripOverrides,
        });
    cumulativeSeconds += resolution.seconds;
    const arrivalMinutes = dep.departureMinutes + cumulativeSeconds / 60;

    // 计算 arrivalTime (hh:mm:ss)
    const totalSec = Math.round(dep.departureMinutes * 60 + cumulativeSeconds);
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    const arrivalTime = [
      String(hours).padStart(2, '0'),
      String(minutes).padStart(2, '0'),
      String(seconds).padStart(2, '0'),
    ].join(':');

    predictions.push({
      departureId: dep.recordId,
      dateType: dep.dateType,
      route: dep.route,
      shiftName: dep.shiftName,
      tripSeq: dep.tripSeq,
      departureTime: dep.departureTime,
      departureMinutes: dep.departureMinutes,
      departureStation: dep.departureStation,
      routeKey: dep.routeKey,
      stopSeq: stop.stopSeq,
      stopName: stop.currentStop,
      cumulativeSeconds,
      arrivalMinutes,
      arrivalTime,
      isDepartureStop: stop.isDepartureStop,
      isReturnStop: stop.isReturnStop,
      ...(resolution.source !== 'route' || resolution.timeBand ? {
        segmentSeconds: resolution.seconds,
        estimateSource: resolution.source,
        estimateConfidence: resolution.confidence,
        ...(resolution.timeBand ? { timeBand: resolution.timeBand } : {}),
      } : {}),
      driver: dep.driver || '',
      vehicleNo: dep.vehicleNo || '',
      confidence: dep.confidence || 'confirmed',
      remark: dep.remark || '',
    });
  }
}

console.log('\n📊 生成预测记录数: ' + predictions.length);

// 抽样打印：自动取数据里实际存在的路线，避免写死已下线路线后输出空样本
// （2026-10-18 原环2/环3 已下线，写死 routeKey 会一直打印「样本班次:」后面空空如也）
const routeKeys = [...new Set(departures.map((d) => d.routeKey))]
for (const key of routeKeys) {
  const first = departures.find((d) => d.routeKey === key)
  if (!first) continue
  const sample = predictions
    .filter((p) => p.departureId === first.recordId)
    .sort((a, b) => a.stopSeq - b.stopSeq)
  console.log(`\n${key} 样本班次（${first.departureTime} 发车，${sample.length} 站）:`)
  sample.forEach((p) => console.log('  seq=' + p.stopSeq + ' ' + p.stopName + ' at ' + p.arrivalTime))
}

// 保存
fs.writeFileSync(
  path.join(DATA_DIR, 'arrival_predictions.json'),
  JSON.stringify(predictions, null, 2),
  'utf-8'
);

console.log('\n✅ 已保存 arrival_predictions.json（共 ' + predictions.length + ' 条预测）');
