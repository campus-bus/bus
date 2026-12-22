#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { writeZip } = require('./lib/zip_writer.cjs')
const { collectFiles, sanitize } = require('./lib/review_utils.cjs')

const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'review')
const ZIP = path.join(OUT_DIR, 'miniprogram-source.zip')

const files = collectFiles(ROOT)
const entries = files.map((file) => {
  const data = file.text
    ? Buffer.from(sanitize(fs.readFileSync(file.full, 'utf8')), 'utf8')
    : fs.readFileSync(file.full)
  if (file.text) new TextDecoder('utf-8', { fatal: true }).decode(data)
  return { name: file.rel, data, mtime: file.mtime }
})

fs.mkdirSync(OUT_DIR, { recursive: true })
if (fs.existsSync(ZIP)) fs.rmSync(ZIP)
writeZip(ZIP, entries)

for (const entry of entries) {
  if (!entry.name.includes('\\')) continue
  throw new Error(`ZIP 条目含反斜杠: ${entry.name}`)
}
const rawBytes = entries.reduce((sum, entry) => sum + entry.data.length, 0)
console.log('完整脱敏源码包已生成')
console.log('路径:', path.relative(ROOT, ZIP))
console.log('文件:', entries.length)
console.log('ZIP 体积:', `${(fs.statSync(ZIP).size / 1024).toFixed(0)} KB`)
console.log('原始体积:', `${(rawBytes / 1024 / 1024).toFixed(2)} MB`)
console.log('已排除依赖、构建产物、本机私有配置、历史二进制上传归档和输出目录自身')
