#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.bmp',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pdf', '.zip', '.tar', '.gz', '.jar', '.apk', '.aab',
  '.exe', '.dll', '.so', '.pak', '.node'
])

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'out', 'release', 'build', '.gradle'])

export const FORBIDDEN_PATH_PATTERNS = [
  { name: 'dotenv-secret', re: /(^|\/)\.env($|\.(?!example$|sample$|template$))/i },
  { name: 'envrc', re: /(^|\/)\.envrc$/i },
  {
    name: 'sqlite-or-db-file',
    re: /\.(db|db-wal|db-shm|db-journal|sqlite|sqlite-wal|sqlite-shm|sqlite-journal|sqlite3|sqlite3-wal|sqlite3-shm|sqlite3-journal)$/i
  },
  { name: 'sqlite-sidecar', re: /\.(db|sqlite|sqlite3)[.-]/i },
  {
    name: 'encrypted-backup-or-op',
    re: /\.(fvbackup|fvdelta|hfbackup|hfdraft|hfproj|hfdelta|gsbackup|gsop|gsdelta|gsproj|gsdraft)$/i
  },
  { name: 'private-key-or-cert', re: /\.(pem|key|p8|p12|pfx|keystore|jks|mobileprovision)$/i },
  {
    name: 'secret-config-file',
    re: /(^|\/)(credentials|key|keystore|signing|secrets)\.(json|properties)$/i
  },
  { name: 'sync-secret-blob', re: /(^|\/)(sync-secrets\.enc\.json|ocr-byok\.bin)$/i }
]

const tok = (...parts) => parts.join('')

export const SECRET_CONTENT_PATTERNS = [
  {
    name: 'pem-private-key',
    re: new RegExp(
      `${tok('-----BEGIN ', '(?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----')}(?:\\r?\\n|\\\\n)(?:(?:[A-Za-z0-9-]+:[^\\r\\n]*(?:\\r?\\n|\\\\n)|[ \\t]*(?:\\r?\\n|\\\\n)))*[A-Za-z0-9+/=]{16,}`
    )
  },
  { name: 'github-classic-token', re: /\bghp_[A-Za-z0-9]{36}\b/ },
  { name: 'github-pat', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'google-api-key', re: /\bAIza[0-9A-Za-z\-_]{35}\b/ },
  { name: 'openai-secret', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  {
    name: 'supabase-service-role',
    re: /SUPABASE_SERVICE_ROLE_KEY\s*=\s*['"]?[A-Za-z0-9._-]{20,}/
  }
]

const LOCAL_RECEIPT_RE = /^docs\/(acceptance\.md|releases\/[^/]+\/acceptance\.md)$/i
const MACHINE_LOCAL_LINK_RE = /file:\/\/\/[a-zA-Z]:\//

export function checkFilePath(relPath) {
  const normalized = relPath.replace(/\\/g, '/')
  for (const rule of FORBIDDEN_PATH_PATTERNS) {
    if (rule.re.test(normalized)) {
      return `FORBIDDEN PATH [${rule.name}]: ${normalized}`
    }
  }
  return null
}

export function checkFileContent(relPath, content) {
  const normalized = relPath.replace(/\\/g, '/')
  const hits = []
  if (
    normalized === 'scripts/guard-sensitive-files.mjs' ||
    normalized === 'templates/common/scripts/guard-sensitive-files.mjs' ||
    normalized === '.github/workflows/verify.yml' ||
    normalized === 'templates/common/.github/workflows/verify.yml'
  ) {
    return hits
  }
  for (const rule of SECRET_CONTENT_PATTERNS) {
    if (rule.re.test(content)) {
      hits.push(`SECRET PATTERN [${rule.name}]: ${normalized}`)
    }
  }
  if (LOCAL_RECEIPT_RE.test(normalized) && MACHINE_LOCAL_LINK_RE.test(content)) {
    hits.push(`LOCAL LINK IN RECEIPT: ${normalized} contains machine-local file:/// link`)
  }
  return hits
}

function listFiles(rootDir, useGit) {
  if (useGit) {
    try {
      const buf = execFileSync('git', ['-C', rootDir, 'ls-files', '-z'], {
        encoding: 'buffer',
        stdio: ['ignore', 'pipe', 'pipe']
      })
      return buf
        .toString('utf8')
        .split('\0')
        .filter((s) => s.length > 0)
    } catch {
      // Fallback to directory walk when target is not a git repo
    }
  }
  const results = []
  const walk = (dir, base = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = base ? `${base}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        walk(path.join(dir, entry.name), rel)
      } else if (entry.isFile()) {
        results.push(rel)
      }
    }
  }
  walk(rootDir)
  return results
}

function runSelfTest() {
  const badPaths = [
    '.env',
    '.env.local',
    'desktop/.envrc',
    'data/app.db',
    'data/app.sqlite3-wal',
    'data/app.sqlite3-shm',
    'data/app.sqlite3-journal',
    'backup/latest.gsbackup',
    'backup/latest.hfbackup',
    'backup/op.gsop',
    'android/release.keystore',
    'config/secrets.json'
  ]
  const goodPaths = ['.env.example', '.env.sample', '.env.template', 'docs/architecture.md', 'src/index.ts']
  const badContents = [
    ['src/key.ts', `${tok('-----BEGIN ENCRYPTED ', 'PRIVATE KEY-----')}\nMIIEvQIBADANBgkqhkiG9w0BAQEF`],
    ['src/key2.ts', `${tok('-----BEGIN RSA ', 'PRIVATE KEY-----')}\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,0123456789ABCDEF\n\nMIIEpAIBAAKCAQEA0123456789`],
    ['src/key3.json', `{"pem":"${tok('-----BEGIN ', 'PRIVATE KEY-----')}\\nMIIEvQIBADANBgkqhkiG9w0BAQEF"}`],
    ['src/tok.ts', `const t = "${tok('ghp_', '1234567890abcdef1234567890abcdef1234')}";`],
    ['src/aws.ts', `const k = "${tok('AKIA', '1234567890ABCDEF')}";`],
    ['docs/acceptance.md', 'See [file](file:///D:/secret/local.txt)']
  ]
  const goodContents = [
    ['src/app.ts', 'export const APP = "clean";'],
    ['src/pemParser.kt', `.replace("${tok('-----BEGIN ', 'PRIVATE KEY-----')}", "")`],
    ['src/pemTest.ts', `expect(pem).toContain('${tok('-----BEGIN ', 'PRIVATE KEY-----')}')`],
    ['src/pemTpl.kt', `val pem = "${tok('-----BEGIN ', 'PRIVATE KEY-----')}\\n$pkcs8B64\\n-----END PRIVATE KEY-----"`],
    ['docs/acceptance.md', 'See [release](./releases/v1.0.0/receipt.json)']
  ]

  let failed = false
  for (const p of badPaths) {
    if (!checkFilePath(p)) {
      console.error(`[guard-sensitive-files] SELF-TEST FAIL: path not caught: ${p}`)
      failed = true
    }
  }
  for (const p of goodPaths) {
    const hit = checkFilePath(p)
    if (hit) {
      console.error(`[guard-sensitive-files] SELF-TEST FAIL: false positive path: ${hit}`)
      failed = true
    }
  }
  for (const [rel, txt] of badContents) {
    if (checkFileContent(rel, txt).length === 0) {
      console.error(`[guard-sensitive-files] SELF-TEST FAIL: content not caught in ${rel}`)
      failed = true
    }
  }
  for (const [rel, txt] of goodContents) {
    const hits = checkFileContent(rel, txt)
    if (hits.length > 0) {
      console.error(`[guard-sensitive-files] SELF-TEST FAIL: false positive content in ${rel}: ${hits.join(', ')}`)
      failed = true
    }
  }
  if (failed) process.exit(1)
  console.log(
    `[guard-sensitive-files] SELF-TEST PASS (${badPaths.length} paths + ${badContents.length} secret patterns verified).`
  )
}

function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--self-test')) {
    runSelfTest()
    return
  }

  let rootDir = process.cwd()
  let useGit = !argv.includes('--all-files')
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1])
      i += 1
    }
  }

  const files = listFiles(rootDir, useGit)
  const violations = []

  for (const rel of files) {
    const pathHit = checkFilePath(rel)
    if (pathHit) violations.push(pathHit)

    const ext = path.extname(rel).toLowerCase()
    if (BINARY_EXTS.has(ext)) continue
    const fullPath = path.join(rootDir, rel)
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) continue
    try {
      const content = fs.readFileSync(fullPath, 'utf8')
      violations.push(...checkFileContent(rel, content))
    } catch {
      // Skip unreadable files
    }
  }

  if (violations.length > 0) {
    console.error(`[guard-sensitive-files] FAILED (${violations.length} violation(s)):`)
    for (const v of violations) console.error(`  - ${v}`)
    process.exit(1)
  }

  console.log(`[guard-sensitive-files] PASS (${files.length} files scanned, 0 violations).`)
}

main()
