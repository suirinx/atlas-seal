#!/usr/bin/env node
/**
 * Release Identity & Receipt Integrity Verifier.
 * Machine-checks `receipt.json`, `SHA256SUMS.txt`, and all listed release artifacts.
 *
 * Usage:
 *   node scripts/verify-release-identity.mjs --dir <releaseDir> \
 *     [--expected-version <semver>] [--expected-channel development|lab|production] \
 *     [--expected-commit <sha>] [--expected-cert-sha256 <hex>]
 *   node scripts/verify-release-identity.mjs --self-test
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const VALID_CHANNELS = new Set(['development', 'lab', 'production'])
const SHA256_HEX_RE = /^[a-f0-9]{64}$/

function sha256File(filePath) {
  const hash = crypto.createHash('sha256')
  hash.update(fs.readFileSync(filePath))
  return hash.digest('hex')
}

export function verifyReleaseDirectory(dirPath, opts = {}) {
  const errors = []
  const receiptPath = path.join(dirPath, 'receipt.json')
  const sumsPath = path.join(dirPath, 'SHA256SUMS.txt')

  if (!fs.existsSync(receiptPath)) {
    return { ok: false, errors: [`Missing receipt.json in ${dirPath}`] }
  }
  if (!fs.existsSync(sumsPath)) {
    return { ok: false, errors: [`Missing SHA256SUMS.txt in ${dirPath}`] }
  }

  let receipt
  try {
    receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  } catch (err) {
    return { ok: false, errors: [`Invalid receipt.json: ${err.message}`] }
  }

  const productId = receipt.productId || receipt.appId || receipt.applicationId
  if (!productId || typeof productId !== 'string') {
    errors.push('receipt.json missing productId / appId / applicationId')
  }
  if (!receipt.version || typeof receipt.version !== 'string') {
    errors.push('receipt.json missing version')
  }
  if (!receipt.commit || typeof receipt.commit !== 'string' || !/^[a-f0-9]{7,40}$/i.test(receipt.commit)) {
    errors.push(`receipt.json invalid or missing commit SHA: ${String(receipt.commit)}`)
  }
  const channel = receipt.channel || 'production'
  if (!VALID_CHANNELS.has(channel)) {
    errors.push(`receipt.json invalid channel '${String(channel)}' (expected development|lab|production)`)
  }
  if (opts.expectedVersion && receipt.version !== opts.expectedVersion) {
    errors.push(`Version mismatch: expected ${opts.expectedVersion}, got ${receipt.version}`)
  }
  if (opts.expectedChannel && channel !== opts.expectedChannel) {
    errors.push(`Channel mismatch: expected ${opts.expectedChannel}, got ${channel}`)
  }
  if (opts.expectedCommit && !receipt.commit.toLowerCase().startsWith(opts.expectedCommit.toLowerCase())) {
    errors.push(`Commit mismatch: expected ${opts.expectedCommit}, got ${receipt.commit}`)
  }

  // Android-specific identity checks
  if (receipt.platform === 'android' || receipt.applicationId) {
    if (!receipt.applicationId || typeof receipt.applicationId !== 'string') {
      errors.push('Android receipt missing applicationId')
    }
    if (!Number.isInteger(receipt.versionCode) || receipt.versionCode < 1) {
      errors.push(`Android receipt invalid versionCode: ${String(receipt.versionCode)}`)
    }
    if (channel === 'production' && receipt.applicationId && /\.(debug|lab)$/i.test(receipt.applicationId)) {
      errors.push(`Production channel cannot use non-production applicationId: ${receipt.applicationId}`)
    }
    if (channel === 'production' && receipt.signingKeyType === 'debug') {
      errors.push('Production channel cannot be signed with a debug keystore')
    }
    if (opts.expectedCertSha256) {
      const actualCert = String(receipt.certSha256 || '').replace(/:/g, '').toLowerCase()
      const expectedCert = opts.expectedCertSha256.replace(/:/g, '').toLowerCase()
      if (actualCert !== expectedCert) {
        errors.push(`Android certSha256 mismatch: expected ${expectedCert}, got ${actualCert || '(missing)'}`)
      }
    }
  }

  // Artifact integrity checks
  if (!Array.isArray(receipt.artifacts) || receipt.artifacts.length === 0) {
    errors.push('receipt.json must declare a non-empty artifacts array')
    return { ok: false, errors }
  }

  const expectedSumLines = []
  const resolvedDir = path.resolve(dirPath)
  for (const art of receipt.artifacts) {
    if (!art || typeof art.name !== 'string' || !art.name) {
      errors.push('Artifact entry missing name')
      continue
    }
    if (
      art.name.includes('/') ||
      art.name.includes('\\') ||
      art.name.includes('..') ||
      art.name.includes('\0') ||
      art.name.startsWith('.')
    ) {
      errors.push(`Artifact entry contains unsafe path characters: ${art.name}`)
      continue
    }
    const artPath = path.resolve(resolvedDir, art.name)
    const relArt = path.relative(resolvedDir, artPath)
    if (!relArt || relArt.startsWith('..') || path.isAbsolute(relArt) || relArt !== art.name) {
      errors.push(`Artifact path escapes release directory: ${art.name}`)
      continue
    }
    if (!fs.existsSync(artPath)) {
      errors.push(`Artifact listed in receipt.json is missing on disk: ${art.name}`)
      continue
    }
    const stat = fs.statSync(artPath)
    if (typeof art.bytes !== 'number' || art.bytes !== stat.size) {
      errors.push(`Byte size mismatch for ${art.name}: receipt=${art.bytes}, disk=${stat.size}`)
    }
    const actualHash = sha256File(artPath)
    const declaredHash = String(art.sha256 || '').toLowerCase()
    if (!SHA256_HEX_RE.test(declaredHash) || declaredHash !== actualHash) {
      errors.push(`SHA-256 mismatch for ${art.name}: receipt=${declaredHash}, disk=${actualHash}`)
    }
    expectedSumLines.push(`${actualHash}  ${art.name}`)
  }

  const actualSumLines = fs
    .readFileSync(sumsPath, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  if (JSON.stringify([...actualSumLines].sort()) !== JSON.stringify([...expectedSumLines].sort())) {
    errors.push('SHA256SUMS.txt does not match the exact verified artifact set in receipt.json')
  }

  return { ok: errors.length === 0, errors, receipt }
}

function runSelfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-release-id-'))
  try {
    const binPath = path.join(tmp, 'sample-1.0.0.apk')
    const payload = Buffer.from('synthetic-apk-payload-v1')
    fs.writeFileSync(binPath, payload)
    const hash = crypto.createHash('sha256').update(payload).digest('hex')
    const cert = 'a'.repeat(64)

    fs.writeFileSync(path.join(tmp, 'SHA256SUMS.txt'), `${hash}  sample-1.0.0.apk\n`, 'utf8')
    fs.writeFileSync(
      path.join(tmp, 'receipt.json'),
      JSON.stringify(
        {
          schemaVersion: 2,
          productId: 'com.appstudio.sample',
          applicationId: 'com.appstudio.sample',
          channel: 'production',
          platform: 'android',
          version: '1.0.0',
          versionCode: 10000,
          commit: '1234567890abcdef1234567890abcdef12345678',
          signingKeyType: 'release',
          certSha256: cert,
          artifacts: [{ name: 'sample-1.0.0.apk', bytes: payload.length, sha256: hash }]
        },
        null,
        2
      ),
      'utf8'
    )

    const passRes = verifyReleaseDirectory(tmp, {
      expectedVersion: '1.0.0',
      expectedChannel: 'production',
      expectedCertSha256: cert
    })
    if (!passRes.ok) {
      throw new Error(`Expected pass, got: ${passRes.errors.join('; ')}`)
    }

    const wrongCertRes = verifyReleaseDirectory(tmp, { expectedCertSha256: 'b'.repeat(64) })
    if (wrongCertRes.ok) {
      throw new Error('Expected cert mismatch to fail')
    }

    // Path traversal / unsafe artifact names -> must fail
    for (const unsafeName of ['../escape.apk', 'nested/sample.apk', 'bad\\sample.apk', '.hidden.apk', 'bad\0.apk']) {
      fs.writeFileSync(
        path.join(tmp, 'receipt.json'),
        JSON.stringify(
          {
            schemaVersion: 2,
            productId: 'com.appstudio.sample',
            applicationId: 'com.appstudio.sample',
            channel: 'production',
            platform: 'android',
            version: '1.0.0',
            versionCode: 10000,
            commit: '1234567890abcdef1234567890abcdef12345678',
            signingKeyType: 'release',
            certSha256: cert,
            artifacts: [{ name: unsafeName, bytes: payload.length, sha256: hash }]
          },
          null,
          2
        ),
        'utf8'
      )
      const traversalRes = verifyReleaseDirectory(tmp)
      if (traversalRes.ok) {
        throw new Error(`Expected unsafe artifact name '${unsafeName}' to fail`)
      }
    }

    // Tamper artifact -> must fail
    fs.writeFileSync(
      path.join(tmp, 'receipt.json'),
      JSON.stringify(
        {
          schemaVersion: 2,
          productId: 'com.appstudio.sample',
          applicationId: 'com.appstudio.sample',
          channel: 'production',
          platform: 'android',
          version: '1.0.0',
          versionCode: 10000,
          commit: '1234567890abcdef1234567890abcdef12345678',
          signingKeyType: 'release',
          certSha256: cert,
          artifacts: [{ name: 'sample-1.0.0.apk', bytes: payload.length, sha256: hash }]
        },
        null,
        2
      ),
      'utf8'
    )
    fs.writeFileSync(binPath, Buffer.from('tampered'))
    const tamperRes = verifyReleaseDirectory(tmp)
    if (tamperRes.ok) {
      throw new Error('Expected tampered artifact to fail')
    }

    console.log('[verify-release-identity] SELF-TEST PASS (valid release accepted; cert mismatch, path traversal & artifact tamper rejected).')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--self-test')) {
    runSelfTest()
    return
  }

  let dirPath = null
  const opts = {}
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dir' && argv[i + 1]) dirPath = path.resolve(argv[++i])
    else if (argv[i] === '--expected-version' && argv[i + 1]) opts.expectedVersion = argv[++i]
    else if (argv[i] === '--expected-channel' && argv[i + 1]) opts.expectedChannel = argv[++i]
    else if (argv[i] === '--expected-commit' && argv[i + 1]) opts.expectedCommit = argv[++i]
    else if (argv[i] === '--expected-cert-sha256' && argv[i + 1]) opts.expectedCertSha256 = argv[++i]
  }
  if (!dirPath) {
    console.error('Usage: node scripts/verify-release-identity.mjs --dir <releaseDir> [--expected-version ...] | --self-test')
    process.exit(2)
  }

  const res = verifyReleaseDirectory(dirPath, opts)
  if (!res.ok) {
    console.error(`[verify-release-identity] FAILED (${res.errors.length} error(s)):`)
    for (const e of res.errors) console.error(`  - ${e}`)
    process.exit(1)
  }
  console.log(`[verify-release-identity] PASS (${res.receipt.artifacts.length} artifact(s) verified for v${res.receipt.version} [${res.receipt.channel || 'production'}]).`)
}

main()
