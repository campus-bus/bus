const fs = require('fs')
const path = require('path')

const SKIP_DIRS = new Set([
  'node_modules', 'dist', '.git', 'unpackage', '.probe',
  'review', '.standalone-check', 'release',
])
const SKIP_FILES = new Set(['dev-build.log', 'project.private.config.json'])
const TEXT_EXTENSIONS = new Set([
  '.ts', '.vue', '.js', '.cjs', '.mjs', '.json', '.md', '.html',
  '.scss', '.css', '.ps1', '.py', '.txt', '.gitignore', '.d.ts',
])

function isTextFile(file) {
  return TEXT_EXTENSIONS.has(path.extname(file)) || path.basename(file) === '.gitignore'
}

function collectFiles(root) {
  const files = []
  function walk(dir, prefix) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      const rel = prefix + entry.name
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name.includes('接口申请截图')) continue
        walk(full, rel + '/')
        continue
      }
      if (SKIP_FILES.has(entry.name) || /^\.env(?:\..*)?$/.test(entry.name)) continue
      const stat = fs.statSync(full)
      files.push({ full, rel, size: stat.size, mtime: stat.mtime, text: isTextFile(entry.name) })
    }
  }
  walk(root, '')
  return files.sort((a, b) => a.rel.localeCompare(b.rel))
}

function sanitize(text) {
  return text
    .replace(/(TENCENT_LBS_KEY\s*=\s*)'[^']*'/g, "$1''")
    .replace(/(DEV_PASSWORD\s*=\s*)'[^']*'/g, "$1'<redacted>'")
    .replace(/(const LBS_KEY\s*=\s*)'[^']*'/g, "$1''")
    .replace(/[A-Za-z]:\\[^\r\n`"']*?\\apps\\miniprogram(?=\s|$)/g, '<小程序项目目录>')
}

function readSource(root, file) {
  return JSON.parse(fs.readFileSync(path.join(root, 'data', 'source', file), 'utf8'))
}

function readRuntime(root, file) {
  return JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', file), 'utf8'))
}

function countBy(items, keyOf) {
  const result = {}
  for (const item of items) {
    const key = typeof keyOf === 'function' ? keyOf(item) : item[keyOf]
    result[key] = (result[key] || 0) + 1
  }
  return result
}

function md(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
}

module.exports = { collectFiles, sanitize, readSource, readRuntime, countBy, md }
