import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http, { type ClientRequest, type IncomingMessage } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import * as nodeSqlite from 'node:sqlite'
import { expect, test } from '@playwright/test'
import { createDemoTravelerSnapshot, createEmptySnapshot } from '@atlas-seal/core'
import { LAN_SYNC_ENDPOINTS, LAN_SYNC_HEADER_TOKEN } from '@atlas-seal/sync'
import {
  LanSyncServer,
  pickLanIPv4,
  pullSealpackFromUri,
  pushSealpackToUri
} from '../src/main/lanSyncServer'
import {
  MAX_OCR_IMAGE_BYTES,
  clearCachedOcrAssets,
  recognizeMrzInWorker
} from '../src/main/offlineMrzOcr'
import {
  DB_FILE_NAME,
  MediaIdError,
  SqliteAtlasStore,
  assertSafeMediaId,
  classifyStorageError,
  runStep0DatabaseProbe
} from '../src/main/sqliteStore'
import {
  assertTrustedUpdateUrl,
  checkForDesktopUpdates,
  downloadAndVerifyFile,
  resolveTrustedRedirectUrl,
  verifySha256HexConstantTime,
  type HttpsRequestFn
} from '../src/main/updateChecker'

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function httpGetStatus(
  url: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString('utf8'),
          headers: res.headers
        })
      )
    })
    req.on('error', reject)
  })
}

test.describe('Desktop Main — SqliteAtlasStore', () => {
  test('persists snapshots across reopen, enforces revisions, media safety, and pre-import rollback', () => {
    const dir = makeTempDir('atlas-sqlite-ok-')
    try {
      const store = new SqliteAtlasStore(dir)
      const initial = store.load()
      expect(initial.health).toBe('not_found_clean')
      expect(initial.revision).toBe(0)

      const demo = createDemoTravelerSnapshot()
      const saved = store.save(demo, { expectedRevision: 0 })
      expect(saved.ok).toBe(true)
      expect(saved.revision).toBe(1)

      // Revision conflict check
      const stale = store.save(createEmptySnapshot(), { expectedRevision: 0 })
      expect(stale.ok).toBe(false)
      expect(stale.recoveredExternally).toBe(true)
      expect(stale.revision).toBe(1)

      // Media CRUD (image + Visa PDF + AES-256-GCM encrypted octet-stream) & path traversal rejection
      const img = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
      const visaPdf = new Uint8Array(Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'ascii'))
      const encryptedVisaDoc = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60, 0x70, 0x80])
      store.putMedia('photo_001', { mimeType: 'image/png', bytes: img })
      store.putMedia('visa_doc_pdf_01', { mimeType: 'application/pdf', bytes: visaPdf })
      store.putMedia('visa_doc_enc_02', { mimeType: 'application/octet-stream', bytes: encryptedVisaDoc })
      expect(store.listMediaIds().sort()).toEqual(['photo_001', 'visa_doc_enc_02', 'visa_doc_pdf_01'])
      const got = store.getMedia('photo_001')
      expect(got?.mimeType).toBe('image/png')
      expect(Array.from(got?.bytes ?? [])).toEqual(Array.from(img))
      const gotPdf = store.getMedia('visa_doc_pdf_01')
      expect(gotPdf?.mimeType).toBe('application/pdf')
      expect(Array.from(gotPdf?.bytes ?? [])).toEqual(Array.from(visaPdf))
      const gotEnc = store.getMedia('visa_doc_enc_02')
      expect(gotEnc?.mimeType).toBe('application/octet-stream')
      expect(Array.from(gotEnc?.bytes ?? [])).toEqual(Array.from(encryptedVisaDoc))

      for (const badId of ['../escape', '..\\escape', 'a/b', 'a\\b', '.dot', 'file.png', 'has space', '', 'bad\0id']) {
        expect(() => assertSafeMediaId(badId)).toThrow(MediaIdError)
        expect(() => store.putMedia(badId, { mimeType: 'image/png', bytes: img })).toThrow(MediaIdError)
      }

      // Pre-import rollback backup & restore (preserves images + PDF + encrypted Visa attachments)
      store.saveRollbackBackup({
        id: 'rb-1',
        createdAt: new Date().toISOString(),
        reason: 'pre-import',
        sourceLabel: 'import.sealpack',
        snapshot: demo,
        media: {
          photo_001: { mimeType: 'image/png', bytes: img },
          visa_doc_pdf_01: { mimeType: 'application/pdf', bytes: visaPdf },
          visa_doc_enc_02: { mimeType: 'application/octet-stream', bytes: encryptedVisaDoc }
        }
      })
      const empty = createEmptySnapshot()
      expect(store.save(empty, { expectedRevision: 1 }).ok).toBe(true)
      store.clearAllMedia()
      expect(store.listMediaIds()).toEqual([])

      const latest = store.getLatestRollbackBackup()
      expect(latest?.id).toBe('rb-1')
      expect(latest?.media?.photo_001?.bytes.byteLength).toBe(img.byteLength)
      expect(latest?.media?.visa_doc_pdf_01?.mimeType).toBe('application/pdf')
      expect(latest?.media?.visa_doc_enc_02?.mimeType).toBe('application/octet-stream')

      const restored = store.restoreRollbackBackup()
      expect(restored.ok).toBe(true)
      expect(store.load().snapshot.visits.length).toBe(demo.visits.length)
      expect(store.listMediaIds().sort()).toEqual(['photo_001', 'visa_doc_enc_02', 'visa_doc_pdf_01'])
      expect(store.getLatestRollbackBackup()).toBeNull()

      store.close()

      // Reopen persistence check (including Visa PDF + encrypted octet-stream attachments)
      const reopened = new SqliteAtlasStore(dir)
      const reloaded = reopened.load()
      expect(reloaded.health).toBe('healthy')
      expect(reloaded.snapshot.visits.length).toBe(demo.visits.length)
      expect(reopened.getMedia('photo_001')?.bytes.byteLength).toBe(img.byteLength)
      const reopenedPdf = reopened.getMedia('visa_doc_pdf_01')
      expect(reopenedPdf?.mimeType).toBe('application/pdf')
      expect(Array.from(reopenedPdf?.bytes ?? [])).toEqual(Array.from(visaPdf))
      const reopenedEnc = reopened.getMedia('visa_doc_enc_02')
      expect(reopenedEnc?.mimeType).toBe('application/octet-stream')
      expect(Array.from(reopenedEnc?.bytes ?? [])).toEqual(Array.from(encryptedVisaDoc))
      reopened.close()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('quarantines truncated, orphaned-WAL, bad-header, malformed-payload, and schema-too-new DBs read-only', () => {
    // 1. truncated_zero_bytes
    const d1 = makeTempDir('atlas-sqlite-0b-')
    try {
      const dbPath = path.join(d1, 'data', DB_FILE_NAME)
      fs.mkdirSync(path.dirname(dbPath), { recursive: true })
      fs.writeFileSync(dbPath, Buffer.alloc(0))
      const store = new SqliteAtlasStore(d1)
      const res = store.load()
      expect(res.health).toBe('truncated_zero_bytes')
      expect(res.quarantinePath).toBeTruthy()
      expect(store.save(createEmptySnapshot()).ok).toBe(false)
      expect(fs.statSync(dbPath).size).toBe(0)
      store.close()
    } finally {
      fs.rmSync(d1, { recursive: true, force: true })
    }

    // 2. orphaned_wal_shm
    const d2 = makeTempDir('atlas-sqlite-wal-')
    try {
      const dbPath = path.join(d2, 'data', DB_FILE_NAME)
      fs.mkdirSync(path.dirname(dbPath), { recursive: true })
      fs.writeFileSync(`${dbPath}-wal`, Buffer.from('orphan-wal'))
      const store = new SqliteAtlasStore(d2)
      const res = store.load()
      expect(res.health).toBe('orphaned_wal_shm')
      expect(res.quarantinePath).toBeTruthy()
      expect(store.save(createEmptySnapshot()).ok).toBe(false)
      expect(fs.existsSync(`${dbPath}-wal`)).toBe(true)
      store.close()
    } finally {
      fs.rmSync(d2, { recursive: true, force: true })
    }

    // 3. corrupted_readonly (invalid header) preserves original bytes verbatim
    const d3 = makeTempDir('atlas-sqlite-corrupt-')
    try {
      const dbPath = path.join(d3, 'data', DB_FILE_NAME)
      const original = Buffer.from('NOT-A-SQLITE-FILE-8362517-BYTES')
      fs.mkdirSync(path.dirname(dbPath), { recursive: true })
      fs.writeFileSync(dbPath, original)
      const store = new SqliteAtlasStore(d3)
      const res = store.load()
      expect(res.health).toBe('corrupted_readonly')
      expect(res.quarantinePath).toBeTruthy()
      expect(fs.readFileSync(res.quarantinePath!)).toEqual(original)
      expect(store.save(createEmptySnapshot()).ok).toBe(false)
      expect(fs.readFileSync(dbPath)).toEqual(original)

      // Explicit confirmed recovery moves original to quarantine without destroying it
      const recovered = store.save(createEmptySnapshot(), {
        allowOverwriteCorrupted: true,
        confirmedCorruptedRaw: null
      })
      expect(recovered.ok).toBe(true)
      expect(store.load().health).toBe('healthy')
      const quarantineFiles = fs.readdirSync(store.quarantineDir)
      expect(quarantineFiles.some((f) => f.includes('.original.'))).toBe(true)
      store.close()
    } finally {
      fs.rmSync(d3, { recursive: true, force: true })
    }

    // 4. corrupted_readonly (malformed JSON row)
    const d4 = makeTempDir('atlas-sqlite-badjson-')
    try {
      const store = new SqliteAtlasStore(d4)
      expect(store.save(createEmptySnapshot()).ok).toBe(true)
      store.close()
      const rawDb = new nodeSqlite.DatabaseSync(path.join(d4, 'data', DB_FILE_NAME))
      rawDb.prepare('UPDATE atlas_state SET payload_json = ? WHERE id = 1').run('{corrupt-json')
      rawDb.close()

      const reopened = new SqliteAtlasStore(d4)
      const loaded = reopened.load()
      expect(loaded.health).toBe('corrupted_readonly')
      expect(loaded.corruptedRaw).toBe('{corrupt-json')
      expect(reopened.save(createEmptySnapshot()).ok).toBe(false)
      const fixed = reopened.save(createEmptySnapshot(), {
        allowOverwriteCorrupted: true,
        confirmedCorruptedRaw: '{corrupt-json'
      })
      expect(fixed.ok).toBe(true)
      expect(reopened.load().health).toBe('healthy')
      reopened.close()
    } finally {
      fs.rmSync(d4, { recursive: true, force: true })
    }

    // 5. schema_too_new
    const d5 = makeTempDir('atlas-sqlite-newschema-')
    try {
      const store = new SqliteAtlasStore(d5)
      store.close()
      const rawDb = new nodeSqlite.DatabaseSync(path.join(d5, 'data', DB_FILE_NAME))
      rawDb.exec('PRAGMA user_version = 99;')
      rawDb.close()
      const reopened = new SqliteAtlasStore(d5)
      expect(reopened.load().health).toBe('schema_too_new')
      expect(reopened.save(createEmptySnapshot(), { allowOverwriteCorrupted: true }).ok).toBe(false)
      reopened.close()
    } finally {
      fs.rmSync(d5, { recursive: true, force: true })
    }

    // 6. error classifier & Step 0 probe
    expect(classifyStorageError({ code: 'EBUSY', message: 'busy' })).toBe('file_locked')
    expect(classifyStorageError({ code: 'EACCES', message: 'denied' })).toBe('permission_denied')
    expect(classifyStorageError({ code: 'ENOSPC', message: 'no space' })).toBe('disk_full')
    const probeDir = makeTempDir('atlas-step0-')
    try {
      const probe = runStep0DatabaseProbe(probeDir)
      expect(probe.ok).toBe(true)
      expect(probe.walOk).toBe(true)
      expect(probe.vacuumIntoOk).toBe(true)
      expect(probe.integrityOk).toBe(true)
      expect(probe.storeOk).toBe(true)
    } finally {
      fs.rmSync(probeDir, { recursive: true, force: true })
    }
  })
})

test.describe('Desktop Main — LanSyncServer', () => {
  test('picks best RFC1918 interface, enforces single-use token for pull/push, and auto-stops on idle', async () => {
    const picked = pickLanIPv4({
      Loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      'vEthernet (WSL)': [{ address: '172.24.16.1', family: 'IPv4', internal: false }],
      'Wi-Fi': [{ address: '192.168.1.42', family: 'IPv4', internal: false }],
      Public: [{ address: '8.8.8.8', family: 'IPv4', internal: false }]
    })
    expect(picked).toBe('192.168.1.42')

    // Pull roundtrip
    const stopReasons: string[] = []
    const payload = new Uint8Array([80, 75, 3, 4, 1, 2, 3, 4, 5])
    const pullServer = new LanSyncServer(
      {
        onIncomingPush: () => {},
        onStopped: (reason) => stopReasons.push(reason)
      },
      { hostOverride: '127.0.0.1' }
    )
    const { session, qrUri } = await pullServer.start({
      direction: 'pull',
      payloadBytes: payload,
      deviceName: 'Test-PC'
    })
    // Unauthenticated health checks must be rejected (401) without leaking deviceName or wildcard CORS
    const unauthHealth = await httpGetStatus(`${session.httpBaseUrl}${LAN_SYNC_ENDPOINTS.HEALTH}`)
    expect(unauthHealth.status).toBe(401)
    expect(unauthHealth.body).not.toContain('Test-PC')
    expect(unauthHealth.headers['access-control-allow-origin']).toBeUndefined()

    const unauthLegacyHealth = await httpGetStatus(`${session.httpBaseUrl}/health`)
    expect(unauthLegacyHealth.status).toBe(401)
    expect(unauthLegacyHealth.body).not.toContain('Test-PC')
    expect(unauthLegacyHealth.headers['access-control-allow-origin']).toBeUndefined()

    // Query-string ?token= must be rejected on both health & sealpack (header-only x-atlasseal-token)
    const queryTokenHealth = await httpGetStatus(
      `${session.httpBaseUrl}${LAN_SYNC_ENDPOINTS.HEALTH}?token=${session.token}`
    )
    expect(queryTokenHealth.status).toBe(401)
    expect(queryTokenHealth.body).not.toContain('Test-PC')
    expect(queryTokenHealth.headers['access-control-allow-origin']).toBeUndefined()

    const queryTokenPull = await httpGetStatus(
      `${session.httpBaseUrl}${LAN_SYNC_ENDPOINTS.SEALPACK}?token=${session.token}`
    )
    expect(queryTokenPull.status).toBe(401)
    expect(queryTokenPull.headers['access-control-allow-origin']).toBeUndefined()

    // Authenticated health check succeeds with x-atlasseal-token header and still emits no CORS wildcard
    const authHealth = await httpGetStatus(`${session.httpBaseUrl}${LAN_SYNC_ENDPOINTS.HEALTH}`, {
      [LAN_SYNC_HEADER_TOKEN]: session.token
    })
    expect(authHealth.status).toBe(200)
    expect(authHealth.body).toContain('Test-PC')
    expect(authHealth.headers['access-control-allow-origin']).toBeUndefined()

    const badAuth = await httpGetStatus(`${session.httpBaseUrl}${LAN_SYNC_ENDPOINTS.SEALPACK}`, {
      [LAN_SYNC_HEADER_TOKEN]: '0'.repeat(64)
    })
    expect(badAuth.status).toBe(401)
    expect(badAuth.headers['access-control-allow-origin']).toBeUndefined()

    const pulled = await pullSealpackFromUri(qrUri)
    expect(Array.from(pulled)).toEqual(Array.from(payload))
    await new Promise((r) => setTimeout(r, 80))
    expect(pullServer.isRunning).toBe(false)
    expect(stopReasons).toContain('transfer_complete')

    // Push roundtrip (including recovery from premature client abort mid-upload)
    const pushedChunks: Uint8Array[] = []
    const pushServer = new LanSyncServer(
      { onIncomingPush: (bytes) => pushedChunks.push(bytes) },
      { hostOverride: '127.0.0.1' }
    )
    const pushStart = await pushServer.start({ direction: 'push', deviceName: 'Test-PC' })
    await new Promise<void>((resolve) => {
      const abortReq = http.request({
        host: pushStart.session.host,
        port: pushStart.session.port,
        path: LAN_SYNC_ENDPOINTS.SEALPACK,
        method: 'POST',
        headers: {
          [LAN_SYNC_HEADER_TOKEN]: pushStart.session.token,
          'Content-Type': 'application/octet-stream',
          'Content-Length': 1024
        }
      })
      abortReq.on('error', () => resolve())
      abortReq.on('close', () => resolve())
      abortReq.write(Buffer.from([1, 2, 3, 4]))
      setTimeout(() => abortReq.destroy(), 25)
    })
    await new Promise((r) => setTimeout(r, 60))
    expect(pushServer.isRunning).toBe(true)

    const sent = new Uint8Array([9, 8, 7, 6, 5, 4])
    await pushSealpackToUri(pushStart.qrUri, sent)
    expect(pushedChunks.length).toBe(1)
    expect(Array.from(pushedChunks[0]!)).toEqual(Array.from(sent))
    await new Promise((r) => setTimeout(r, 80))
    expect(pushServer.isRunning).toBe(false)

    // Idle auto-stop: repeated unauthenticated 401 requests must NOT extend TTL
    const idleReasons: string[] = []
    const idleServer = new LanSyncServer(
      {
        onIncomingPush: () => {},
        onStopped: (reason) => idleReasons.push(reason)
      },
      { hostOverride: '127.0.0.1', idleMs: 140 }
    )
    const idleStart = await idleServer.start({ direction: 'push', deviceName: 'Idle-PC' })
    for (let i = 0; i < 4; i += 1) {
      await new Promise((r) => setTimeout(r, 50))
      if (idleServer.isRunning) {
        const probe = await httpGetStatus(`${idleStart.session.httpBaseUrl}${LAN_SYNC_ENDPOINTS.HEALTH}`).catch(
          () => null
        )
        if (probe) {
          expect(probe.status).toBe(401)
          expect(probe.headers['access-control-allow-origin']).toBeUndefined()
        }
      }
    }
    await new Promise((r) => setTimeout(r, 100))
    expect(idleServer.isRunning).toBe(false)
    expect(idleReasons).toContain('idle_timeout')

    // Public IP rejection
    await expect(
      pullSealpackFromUri(`atlasseal-lan://8.8.8.8:8080?token=${'a'.repeat(64)}&dir=pull`)
    ).rejects.toThrow(/INVALID_LAN_HOST/)
  })
})

function buildMinimalWhitePng(width = 64, height = 24): Uint8Array {
  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    crcTable[n] = c >>> 0
  }
  const crc32 = (buf: Buffer): number => {
    let crc = 0xffffffff
    for (let i = 0; i < buf.length; i += 1) {
      crc = crcTable[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8)
    }
    return (crc ^ 0xffffffff) >>> 0
  }
  const makeChunk = (type: string, data: Buffer): Buffer => {
    const typeBuf = Buffer.from(type, 'ascii')
    const lenBuf = Buffer.alloc(4)
    lenBuf.writeUInt32BE(data.length, 0)
    const crcBuf = Buffer.alloc(4)
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // 8-bit depth
  ihdr[9] = 0 // grayscale
  const rawScanlines = Buffer.alloc(height * (1 + width), 255)
  for (let y = 0; y < height; y += 1) {
    rawScanlines[y * (1 + width)] = 0 // filter type 0
  }
  const idat = zlib.deflateSync(rawScanlines)
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ])
  return new Uint8Array(png.buffer, png.byteOffset, png.byteLength)
}

test.describe('Desktop Main — Offline MRZ OCR Worker (.gz) & Packaging Pruner', () => {
  test('lazily gunzips tesseract-core-lstm.wasm.js.gz + eng.traineddata.gz inside worker and guards invalid inputs', async () => {
    const ocrDir = path.resolve(__dirname, '..', '..', 'web', 'public', 'ocr')
    const files = fs.readdirSync(ocrDir).sort()
    expect(files).toEqual(['eng.traineddata.gz', 'tesseract-core-lstm.wasm.js.gz', 'worker.min.js'])

    await expect(recognizeMrzInWorker(new Uint8Array(0), ocrDir)).rejects.toThrow('OCR_EMPTY_IMAGE')
    await expect(
      recognizeMrzInWorker(new Uint8Array(MAX_OCR_IMAGE_BYTES + 1), ocrDir)
    ).rejects.toThrow('OCR_IMAGE_TOO_LARGE')

    const emptyDir = makeTempDir('atlas-ocr-missing-')
    try {
      await expect(recognizeMrzInWorker(buildMinimalWhitePng(), emptyDir)).rejects.toThrow(
        /OCR_ASSETS_MISSING/
      )
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true })
    }

    const text = await recognizeMrzInWorker(buildMinimalWhitePng(96, 32), ocrDir)
    expect(typeof text).toBe('string')
    clearCachedOcrAssets()
  })

  test('prune-locales.cjs narrows locales to zh-CN/en-US and prunes only unused win32 shader/Vulkan DLLs', () => {
    const pruner = require('../scripts/prune-locales.cjs') as {
      KEEP_LOCALE_PAKS: Set<string>
      PRUNE_WIN32_RUNTIME_FILES: readonly string[]
      PROTECTED_WIN32_RUNTIME_FILES: Set<string>
      pruneUnusedRuntimeFiles: (appOutDir: string, platform: string) => void
    }
    expect(Array.from(pruner.KEEP_LOCALE_PAKS).sort()).toEqual(['en-US.pak', 'zh-CN.pak'])
    expect(pruner.PRUNE_WIN32_RUNTIME_FILES).toContain('dxcompiler.dll')
    expect(pruner.PRUNE_WIN32_RUNTIME_FILES).toContain('vk_swiftshader.dll')
    expect(pruner.PRUNE_WIN32_RUNTIME_FILES).toContain('vulkan-1.dll')

    const fakeOutDir = makeTempDir('atlas-prune-test-')
    try {
      for (const f of [...pruner.PRUNE_WIN32_RUNTIME_FILES, ...pruner.PROTECTED_WIN32_RUNTIME_FILES]) {
        fs.writeFileSync(path.join(fakeOutDir, f), Buffer.from('stub'))
      }
      pruner.pruneUnusedRuntimeFiles(fakeOutDir, 'win32')
      for (const pruned of pruner.PRUNE_WIN32_RUNTIME_FILES) {
        expect(fs.existsSync(path.join(fakeOutDir, pruned))).toBe(false)
      }
      for (const kept of pruner.PROTECTED_WIN32_RUNTIME_FILES) {
        expect(fs.existsSync(path.join(fakeOutDir, kept))).toBe(true)
      }
    } finally {
      fs.rmSync(fakeOutDir, { recursive: true, force: true })
    }
  })
})

function createMockHttpsRequest(
  routes: Record<string, { status: number; headers?: Record<string, string>; body?: Buffer | string }>
): HttpsRequestFn {
  return (url, _options, callback) => {
    const req = new EventEmitter() as ClientRequest
    req.destroy = ((err?: Error) => {
      if (err) queueMicrotask(() => req.emit('error', err))
      return req
    }) as ClientRequest['destroy']
    req.end = (() => {
      const route = routes[url]
      if (!route) {
        queueMicrotask(() => req.emit('error', new Error(`MOCK_404:${url}`)))
        return req
      }
      queueMicrotask(() => {
        const res = new EventEmitter() as IncomingMessage
        res.statusCode = route.status
        res.headers = Object.fromEntries(
          Object.entries(route.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
        )
        res.complete = true
        res.resume = () => res
        res.pause = () => res
        callback(res)
        if (route.body !== undefined) {
          const buf = Buffer.isBuffer(route.body) ? route.body : Buffer.from(route.body, 'utf8')
          res.emit('data', buf)
        }
        res.emit('end')
      })
      return req
    }) as ClientRequest['end']
    return req
  }
}

test.describe('Desktop Main — Manual Update Checker & SHA-256 Verified Download', () => {
  test('enforces strict GitHub host allowlists, verifies SHA-256 on stream, and deletes tampered temp files', async () => {
    // 1. URL & redirect guards
    expect(() => assertTrustedUpdateUrl('http://api.github.com/repos/suirinx/atlas-seal/releases/latest', 'api')).toThrow(
      /UPDATE_URL_REJECTED/
    )
    expect(() =>
      resolveTrustedRedirectUrl(
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/AtlasSeal-Setup-1.0.2.exe',
        'https://evil.example.com/malicious.exe'
      )
    ).toThrow(/UPDATE_URL_REJECTED/)
    expect(
      resolveTrustedRedirectUrl(
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/AtlasSeal-Setup-1.0.2.exe',
        'https://objects.githubusercontent.com/github-production-release-asset/123?sig=ok'
      )
    ).toContain('objects.githubusercontent.com')

    const installerBytes = Buffer.from('MZ-ATLASSEAL-VERIFIED-SETUP-BINARY-1.0.2', 'utf8')
    const installerSha = crypto.createHash('sha256').update(installerBytes).digest('hex')
    expect(verifySha256HexConstantTime(installerSha, installerSha.toUpperCase())).toBe(true)
    expect(verifySha256HexConstantTime(installerSha, '0'.repeat(64))).toBe(false)

    const releaseUrl = 'https://api.github.com/repos/suirinx/atlas-seal/releases/latest'
    const sumsDownloadUrl = 'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/SHA256SUMS.txt'
    const sumsRedirectUrl = 'https://objects.githubusercontent.com/atlas-seal/v1.0.2/SHA256SUMS.txt'
    const exeDownloadUrl = 'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/AtlasSeal-Setup-1.0.2.exe'
    const exeRedirectUrl = 'https://objects.githubusercontent.com/atlas-seal/v1.0.2/AtlasSeal-Setup-1.0.2.exe'

    const mockReq = createMockHttpsRequest({
      [releaseUrl]: {
        status: 200,
        body: JSON.stringify({
          tag_name: 'v1.0.2',
          name: 'AtlasSeal · 星篆 v1.0.2',
          html_url: 'https://github.com/suirinx/atlas-seal/releases/tag/v1.0.2',
          published_at: '2026-12-22T00:00:00Z',
          body: '- Verified manual updater release note',
          assets: [
            { name: 'AtlasSeal-Setup-1.0.2.exe', size: installerBytes.length, browser_download_url: exeDownloadUrl },
            { name: 'SHA256SUMS.txt', size: 120, browser_download_url: sumsDownloadUrl }
          ]
        })
      },
      [sumsDownloadUrl]: { status: 302, headers: { location: sumsRedirectUrl } },
      [sumsRedirectUrl]: { status: 200, body: `${installerSha}  AtlasSeal-Setup-1.0.2.exe\n` },
      [exeDownloadUrl]: { status: 302, headers: { location: exeRedirectUrl } },
      [exeRedirectUrl]: {
        status: 200,
        headers: { 'content-length': String(installerBytes.length) },
        body: installerBytes
      }
    })

    // 2. Check for updates resolves version + SHA256SUMS.txt over redirect
    const check = await checkForDesktopUpdates(
      { currentVersion: '1.0.1', platform: 'windows', arch: 'x64', windowsVariant: 'setup' },
      mockReq
    )
    expect(check.updateAvailable).toBe(true)
    expect(check.latestVersion).toBe('1.0.2')
    expect(check.recommendedAsset?.name).toBe('AtlasSeal-Setup-1.0.2.exe')
    expect(check.recommendedAsset?.sha256).toBe(installerSha)

    // 3. Verified download commits target file cleanly
    const tmpDir = makeTempDir('atlas-updater-dl-')
    try {
      const destOk = path.join(tmpDir, 'AtlasSeal-Setup-1.0.2.exe')
      const progressPhases: string[] = []
      const dl = await downloadAndVerifyFile(
        {
          assetName: 'AtlasSeal-Setup-1.0.2.exe',
          downloadUrl: exeDownloadUrl,
          expectedSha256: installerSha,
          destPath: destOk,
          userAgent: 'AtlasSeal/1.0.1',
          onProgress: (p) => progressPhases.push(p.phase)
        },
        mockReq
      )
      expect(dl.verified).toBe(true)
      expect(dl.sha256).toBe(installerSha)
      expect(fs.readFileSync(destOk)).toEqual(installerBytes)
      expect(progressPhases).toContain('verifying')
      expect(progressPhases).toContain('done')

      // 4. SHA-256 mismatch rejects and deletes temp `.part` file without creating dest
      const destBad = path.join(tmpDir, 'tampered.exe')
      await expect(
        downloadAndVerifyFile(
          {
            assetName: 'AtlasSeal-Setup-1.0.2.exe',
            downloadUrl: exeDownloadUrl,
            expectedSha256: '0'.repeat(64),
            destPath: destBad,
            userAgent: 'AtlasSeal/1.0.1'
          },
          mockReq
        )
      ).rejects.toThrow('UPDATE_SHA256_MISMATCH')
      expect(fs.existsSync(destBad)).toBe(false)

      // 5. Direct CDN URL without repo prefix rejected as initial download URL; encoded traversal rejected
      await expect(
        downloadAndVerifyFile(
          {
            assetName: 'AtlasSeal-Setup-1.0.2.exe',
            downloadUrl: exeRedirectUrl,
            expectedSha256: installerSha,
            destPath: path.join(tmpDir, 'direct-cdn.exe'),
            userAgent: 'AtlasSeal/1.0.1'
          },
          mockReq
        )
      ).rejects.toThrow(/UPDATE_URL_REJECTED/)
      expect(() =>
        assertTrustedUpdateUrl(
          'https://github.com/suirinx/atlas-seal/releases/download/v1/%2e%2e%2fother.exe',
          'initialDownload'
        )
      ).toThrow(/UPDATE_URL_REJECTED/)
      // Allow async close handlers on Windows to settle before asserting zero `.part` orphans
      await new Promise((r) => setTimeout(r, 40))
      expect(fs.readdirSync(tmpDir)).toEqual(['AtlasSeal-Setup-1.0.2.exe'])
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
