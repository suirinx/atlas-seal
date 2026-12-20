#!/usr/bin/env node
/**
 * Config-driven Clean-Room & Secret Hygiene Scanner.
 * Contains zero product-specific brand literals; reads optional `clean-room.config.json`
 * in repo root for per-product forbidden patterns and allowlists.
 *
 * Usage:
 *   node scripts/check-clean-room.mjs [--root <dir>] [--config <path>]
 *   node scripts/check-clean-room.mjs --self-test
 */
import fs from 'node:fs'
import path from 'node:path'

const DEFAULT_SKIP_DIRS = new Set([
  '.git', 'node_modules', 'out', 'release', 'dist', 'coverage', '__pycache__',
  '.gradle', '.kotlin', 'build', '.cxx', 'test-results', 'playwright-report'
])

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.ico', '.gif', '.bmp',
  '.jar', '.zip', '.tar', '.gz', '.apk', '.aab', '.pyc',
  '.woff', '.woff2', '.ttf', '.otf', '.exe', '.dll', '.so', '.pdf'
])

const tok = (...parts) => parts.join('')

const BASE_FORBIDDEN_FILES = [
  { name: 'database-file', re: /\.(db|db-wal|db-shm|db-journal|sqlite|sqlite-wal|sqlite-shm|sqlite-journal|sqlite3|sqlite3-wal|sqlite3-shm|sqlite3-journal)$/i },
  { name: 'keystore-or-private-key', re: /\.(keystore|jks|p12|pfx|p8|pem|key|mobileprovision)$/i },
  { name: 'runtime-secret-file', re: /(^|\/)(credentials|secrets|keystore|signing)\.(json|properties)$/i },
  { name: 'dotenv-file', re: /(^|\/)\.env($|\.(?!example$|sample$|template$))/i }
]

const BASE_CONTENT_RULES = [
  { name: 'github-token', re: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/ },
  { name: 'google-api-or-oauth-secret', re: /\b(?:AIza[0-9A-Za-z_-]{35}|GOCSPX-[A-Za-z0-9_-]{20,})\b/ },
  { name: 'openai-or-slack-secret', re: /\b(?:sk-[A-Za-z0-9]{24,}|xox[baprs]-[0-9A-Za-z-]{10,})\b/ },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  {
    name: 'local-machine-path',
    re: /(?:[A-Za-z]:\\Users\\(?!<|user\b|username\b|example\b|alice\b|bob\b|test\b)[^\\\s"'`<>]+\\|\/Users\/(?!<|user\b|username\b|example\b|alice\b|bob\b|test\b)[^/\s"'`<>]+\/)/i
  },
  {
    name: 'local-workspace-drive-path',
    re: new RegExp(`[A-Za-z]:[/\\\\]${tok('anti', 'gravity')}\\b`, 'i')
  },
  {
    name: 'local-file-uri-path',
    re: /file:\/\/\/[A-Za-z]:\//i
  }
]

function loadOptionalConfig(rootDir, explicitPath) {
  const cfgPath = explicitPath ? path.resolve(explicitPath) : path.join(rootDir, 'clean-room.config.json')
  if (!fs.existsSync(cfgPath)) {
    return { extraFileRules: [], extraContentRules: [], allowlistPaths: [], skipDirs: new Set(DEFAULT_SKIP_DIRS) }
  }
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  const extraFileRules = (raw.forbiddenFilePatterns || []).map((r) => ({
    name: r.name,
    re: new RegExp(r.pattern, r.flags || 'i')
  }))
  const extraContentRules = (raw.forbiddenContentRules || []).map((r) => ({
    name: r.name,
    re: new RegExp(r.pattern, r.flags || 'i')
  }))
  const allowlistPaths = (raw.allowlistPaths || []).map((p) => new RegExp(p))
  const skipDirs = new Set(DEFAULT_SKIP_DIRS)
  if (Array.isArray(raw.skipDirs)) {
    for (const d of raw.skipDirs) skipDirs.add(d)
  }
  if (raw.scanAppsDir === true) skipDirs.delete('apps')
  return { extraFileRules, extraContentRules, allowlistPaths, skipDirs }
}

function walkFiles(dir, skipDirs, relBase = '', acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name
    if (rel === '.git' && entry.isFile()) continue
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue
      walkFiles(path.join(dir, entry.name), skipDirs, rel, acc)
    } else if (entry.isFile()) {
      acc.push({ rel, full: path.join(dir, entry.name) })
    }
  }
  return acc
}

export function scanContent(rel, raw, extraContentRules = []) {
  const found = []
  const pemRe = new RegExp(
    `${tok('-----BEGIN ', '(?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----')}\\r?\\n[A-Za-z0-9+/=\\r\\n]{24,}`
  )
  if (pemRe.test(raw)) {
    found.push({ rel, line: 1, rule: 'private-key-block', snippet: 'PEM private key material detected' })
  }
  const rules = [...BASE_CONTENT_RULES, ...extraContentRules]
  const lines = raw.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    for (const rule of rules) {
      if (rule.re.test(line)) {
        found.push({ rel, line: i + 1, rule: rule.name, snippet: line.trim().slice(0, 120) })
      }
    }
  }
  return found
}

function runSelfTest() {
  const extra = [{ name: 'custom-legacy', re: /legacy_codename_x/i }]
  const mustReject = [
    ['docs/a.md', `const k = "${tok('ghp_', '1234567890abcdef1234567890abcdef1234')}";`],
    ['docs/b.md', 'Path: C:\\Users\\realperson\\secret\\file.txt'],
    ['docs/c.md', `${tok('-----BEGIN ENCRYPTED ', 'PRIVATE KEY-----')}\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8w`],
    ['docs/d.md', 'Contains legacy_codename_x reference'],
    ['docs/e.md', `Workspace: ${tok('D:\\anti', 'gravity\\workspace')}`],
    ['docs/f.md', 'Link: file:///C:/work/secret.txt']
  ]
  const mustAccept = [
    ['docs/ok.md', 'Path placeholder: C:\\Users\\username\\project'],
    ['src/main.ts', 'export const status = "clean-room-verified";']
  ]
  let failed = false
  for (const [rel, sample] of mustReject) {
    if (scanContent(rel, sample, extra).length === 0) {
      console.error(`[check-clean-room] SELF-TEST FAIL: expected rejection for ${rel}`)
      failed = true
    }
  }
  for (const [rel, sample] of mustAccept) {
    const hits = scanContent(rel, sample, extra)
    if (hits.length > 0) {
      console.error(`[check-clean-room] SELF-TEST FAIL: unexpected hit in ${rel}: ${hits.map((h) => h.rule).join(', ')}`)
      failed = true
    }
  }
  if (failed) process.exit(1)
  console.log(`[check-clean-room] SELF-TEST PASS (${mustReject.length} blocked, ${mustAccept.length} accepted).`)
}

function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--self-test')) {
    runSelfTest()
    return
  }

  let rootDir = process.cwd()
  let explicitConfig = null
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1])
      i += 1
    } else if (argv[i] === '--config' && argv[i + 1]) {
      explicitConfig = argv[i + 1]
      i += 1
    }
  }

  const cfg = loadOptionalConfig(rootDir, explicitConfig)
  const fileRules = [...BASE_FORBIDDEN_FILES, ...cfg.extraFileRules]
  const files = walkFiles(rootDir, cfg.skipDirs)
  const violations = []

  for (const { rel, full } of files) {
    if (cfg.allowlistPaths.some((re) => re.test(rel))) continue
    for (const rule of fileRules) {
      if (rule.re.test(rel)) {
        violations.push({ rel, line: 0, rule: `file:${rule.name}`, snippet: rel })
      }
    }
    const ext = path.extname(rel).toLowerCase()
    if (BINARY_EXTS.has(ext)) continue
    if (rel.endsWith('scripts/check-clean-room.mjs') || rel.endsWith('scripts/guard-sensitive-files.mjs')) continue
    try {
      const raw = fs.readFileSync(full, 'utf8')
      violations.push(...scanContent(rel, raw, cfg.extraContentRules))
    } catch {
      // Skip unreadable files
    }
  }

  if (violations.length > 0) {
    console.error(`[check-clean-room] FAILED (${violations.length} violation(s)):`)
    for (const v of violations.slice(0, 50)) {
      console.error(`  - ${v.rel}:${v.line} [${v.rule}] ${v.snippet}`)
    }
    process.exit(1)
  }

  console.log(`[check-clean-room] PASS (${files.length} files scanned, 0 violations).`)
}

main()
