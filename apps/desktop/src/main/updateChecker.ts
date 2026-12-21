import crypto from 'node:crypto'
import fs from 'node:fs'
import https from 'node:https'
import type { ClientRequest, IncomingMessage } from 'node:http'
import path from 'node:path'
import {
  GITHUB_LATEST_RELEASE_API_URL,
  findSha256SumsAssetUrl,
  isCanonicalInstallerAssetName,
  isTrustedGitHubApiUrl,
  isTrustedGitHubDownloadUrl,
  isTrustedGitHubInitialDownloadUrl,
  isTrustedGitHubReleaseUrl,
  isValidSha256Hex,
  parseGitHubReleasePayload,
  type UpdateArch,
  type UpdateCheckResult,
  type UpdateDownloadProgress,
  type UpdateDownloadResult,
  type UpdatePlatform,
  type WindowsInstallVariant
} from '@atlas-seal/core/updater'

export const MAX_UPDATE_METADATA_BYTES = 1 * 1024 * 1024 // 1 MiB
export const MAX_SHA256SUMS_BYTES = 128 * 1024 // 128 KiB
export const MAX_DESKTOP_INSTALLER_BYTES = 250 * 1024 * 1024 // 250 MiB
export const MAX_UPDATE_REDIRECTS = 5
export const METADATA_TIMEOUT_MS = 15_000
export const DOWNLOAD_TIMEOUT_MS = 180_000

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export type HttpsRequestFn = (
  url: string,
  options: https.RequestOptions,
  callback: (res: IncomingMessage) => void
) => ClientRequest

export interface DesktopUpdateCheckOptions {
  currentVersion: string
  platform: Extract<UpdatePlatform, 'windows' | 'macos'>
  arch: UpdateArch
  windowsVariant?: WindowsInstallVariant
}

export interface DesktopDownloadVerifiedOptions {
  assetName: string
  downloadUrl: string
  expectedSha256: string
  destPath: string
  userAgent: string
  onProgress?: (progress: UpdateDownloadProgress) => void
}

let activeCancelFn: (() => void) | null = null

export function cancelActiveDesktopUpdateDownload(): boolean {
  if (!activeCancelFn) return false
  const cancel = activeCancelFn
  activeCancelFn = null
  cancel()
  return true
}

export function assertTrustedUpdateUrl(
  rawUrl: string,
  kind: 'api' | 'initialDownload' | 'download' | 'release'
): string {
  const ok =
    kind === 'api'
      ? isTrustedGitHubApiUrl(rawUrl)
      : kind === 'initialDownload'
        ? isTrustedGitHubInitialDownloadUrl(rawUrl)
        : kind === 'download'
          ? isTrustedGitHubDownloadUrl(rawUrl)
          : isTrustedGitHubReleaseUrl(rawUrl)
  if (!ok) {
    throw new Error(`UPDATE_URL_REJECTED:${kind}`)
  }
  return new URL(rawUrl.trim()).toString()
}

export function resolveTrustedRedirectUrl(currentUrl: string, locationHeader: string): string {
  let resolved: URL
  try {
    resolved = new URL(locationHeader, currentUrl)
  } catch {
    throw new Error('UPDATE_REDIRECT_INVALID')
  }
  return assertTrustedUpdateUrl(resolved.toString(), 'download')
}

export function verifySha256HexConstantTime(actualHex: string, expectedHex: string): boolean {
  if (!isValidSha256Hex(actualHex) || !isValidSha256Hex(expectedHex)) return false
  const a = Buffer.from(actualHex.trim().toLowerCase(), 'hex')
  const b = Buffer.from(expectedHex.trim().toLowerCase(), 'hex')
  return a.length === 32 && b.length === 32 && crypto.timingSafeEqual(a, b)
}

function defaultHttpsRequest(
  url: string,
  options: https.RequestOptions,
  callback: (res: IncomingMessage) => void
): ClientRequest {
  return https.request(url, options, callback)
}

/**
 * Fetches a bounded UTF-8 text response over HTTPS with strict GitHub host allowlist
 * enforced on the initial request and every manual redirect hop.
 */
export async function fetchTrustedText(
  initialUrl: string,
  opts: {
    urlKind: 'api' | 'initialDownload' | 'download'
    maxBytes: number
    timeoutMs: number
    headers: Record<string, string>
    requestImpl?: HttpsRequestFn
  }
): Promise<string> {
  const requestFn = opts.requestImpl ?? defaultHttpsRequest
  let currentUrl = assertTrustedUpdateUrl(initialUrl, opts.urlKind)

  for (let hop = 0; hop <= MAX_UPDATE_REDIRECTS; hop += 1) {
    const hopResult = await new Promise<
      { kind: 'redirect'; nextUrl: string } | { kind: 'body'; text: string }
    >((resolve, reject) => {
      let settled = false
      const finishErr = (err: Error) => {
        if (settled) return
        settled = true
        reject(err)
      }

      const req = requestFn(
        currentUrl,
        {
          method: 'GET',
          headers: opts.headers,
          timeout: opts.timeoutMs
        },
        (res) => {
          const status = res.statusCode ?? 0
          const location = typeof res.headers.location === 'string' ? res.headers.location : ''
          if (REDIRECT_STATUSES.has(status) && location) {
            res.resume()
            try {
              const nextUrl = resolveTrustedRedirectUrl(currentUrl, location)
              if (!settled) {
                settled = true
                resolve({ kind: 'redirect', nextUrl })
              }
            } catch (err) {
              finishErr(err instanceof Error ? err : new Error('UPDATE_REDIRECT_REJECTED'))
            }
            return
          }

          if (status === 403 || status === 429) {
            res.resume()
            finishErr(new Error(`UPDATE_RATE_LIMITED:${status}`))
            return
          }
          if (status < 200 || status >= 300) {
            res.resume()
            finishErr(new Error(`UPDATE_HTTP_${status}`))
            return
          }

          const declared = Number(res.headers['content-length'] ?? '0')
          if (Number.isFinite(declared) && declared > opts.maxBytes) {
            res.resume()
            req.destroy()
            finishErr(new Error('UPDATE_RESPONSE_TOO_LARGE'))
            return
          }

          const chunks: Buffer[] = []
          let total = 0
          res.on('data', (chunk: Buffer) => {
            total += chunk.byteLength
            if (total > opts.maxBytes) {
              req.destroy()
              finishErr(new Error('UPDATE_RESPONSE_TOO_LARGE'))
              return
            }
            chunks.push(chunk)
          })
          res.on('close', () => {
            if (!settled && !res.complete) {
              finishErr(new Error('UPDATE_INCOMPLETE_STREAM'))
            }
          })
          res.on('end', () => {
            if (settled) return
            if (!res.complete) {
              finishErr(new Error('UPDATE_INCOMPLETE_STREAM'))
              return
            }
            settled = true
            resolve({ kind: 'body', text: Buffer.concat(chunks).toString('utf8') })
          })
          res.on('error', (err) => finishErr(err instanceof Error ? err : new Error(String(err))))
        }
      )

      req.on('timeout', () => {
        req.destroy()
        finishErr(new Error('UPDATE_TIMEOUT'))
      })
      req.on('error', (err) => finishErr(err instanceof Error ? err : new Error(String(err))))
      req.end()
    })

    if (hopResult.kind === 'body') {
      return hopResult.text
    }
    currentUrl = hopResult.nextUrl
  }

  throw new Error('UPDATE_TOO_MANY_REDIRECTS')
}

/**
 * Streams a GitHub Release installer directly to a sibling `.part` file while hashing SHA-256
 * on the fly. Atomically renames to `destPath` ONLY after constant-time SHA-256 verification
 * succeeds; deletes `.part` reliably (including after async Win32 fd close) on any mismatch,
 * cancellation, or I/O error.
 */
export async function downloadAndVerifyFile(
  opts: DesktopDownloadVerifiedOptions,
  requestImpl?: HttpsRequestFn
): Promise<UpdateDownloadResult> {
  if (!isCanonicalInstallerAssetName(opts.assetName)) {
    throw new Error('UPDATE_INVALID_ASSET_NAME')
  }
  const initialUrl = assertTrustedUpdateUrl(opts.downloadUrl, 'initialDownload')
  if (!isValidSha256Hex(opts.expectedSha256)) {
    throw new Error('UPDATE_SHA256_REQUIRED')
  }
  const expectedSha256 = opts.expectedSha256.trim().toLowerCase()

  if (activeCancelFn) {
    throw new Error('UPDATE_DOWNLOAD_IN_PROGRESS')
  }

  const requestFn = requestImpl ?? defaultHttpsRequest
  const destPath = path.resolve(opts.destPath)
  const partPath = `${destPath}.atlasseal-dl-${crypto.randomBytes(6).toString('hex')}.part`

  let canceled = false
  let aborted = false
  let committed = false
  let currentReq: ClientRequest | null = null
  let currentOut: fs.WriteStream | null = null
  let cancelCurrentHop: (() => void) | null = null

  const cleanupPart = () => {
    try {
      fs.rmSync(partPath, { force: true })
    } catch {
      /* best-effort cleanup (Windows close listener also retries once fd releases) */
    }
  }

  activeCancelFn = () => {
    canceled = true
    aborted = true
    try {
      currentReq?.destroy(new Error('UPDATE_CANCELED'))
    } catch {
      /* ignore */
    }
    if (cancelCurrentHop) {
      cancelCurrentHop()
    } else if (currentOut) {
      try {
        currentOut.destroy()
      } catch {
        /* ignore */
      }
    } else {
      cleanupPart()
    }
  }

  try {
    let currentUrl = initialUrl
    for (let hop = 0; hop <= MAX_UPDATE_REDIRECTS; hop += 1) {
      if (canceled) throw new Error('UPDATE_CANCELED')

      const hopResult = await new Promise<
        | { kind: 'redirect'; nextUrl: string }
        | { kind: 'done'; receivedBytes: number; actualSha256: string }
      >((resolve, reject) => {
        let settled = false
        const finishErr = (err: Error) => {
          if (settled) return
          settled = true
          aborted = true
          cancelCurrentHop = null
          const outStream = currentOut
          currentOut = null
          if (outStream) {
            try {
              outStream.destroy()
            } catch {
              /* ignore */
            }
          } else {
            cleanupPart()
          }
          reject(err)
        }

        cancelCurrentHop = () => {
          finishErr(new Error('UPDATE_CANCELED'))
        }

        const req = requestFn(
          currentUrl,
          {
            method: 'GET',
            headers: {
              'User-Agent': opts.userAgent,
              Accept: 'application/octet-stream'
            },
            timeout: DOWNLOAD_TIMEOUT_MS
          },
          (res) => {
            const status = res.statusCode ?? 0
            const location = typeof res.headers.location === 'string' ? res.headers.location : ''
            if (REDIRECT_STATUSES.has(status) && location) {
              res.resume()
              try {
                const nextUrl = resolveTrustedRedirectUrl(currentUrl, location)
                if (!settled) {
                  settled = true
                  cancelCurrentHop = null
                  resolve({ kind: 'redirect', nextUrl })
                }
              } catch (err) {
                finishErr(err instanceof Error ? err : new Error('UPDATE_REDIRECT_REJECTED'))
              }
              return
            }

            if (status === 403 || status === 429) {
              res.resume()
              finishErr(new Error(`UPDATE_RATE_LIMITED:${status}`))
              return
            }
            if (status < 200 || status >= 300) {
              res.resume()
              finishErr(new Error(`UPDATE_HTTP_${status}`))
              return
            }

            const declared = Number(res.headers['content-length'] ?? '0')
            const totalBytes = Number.isFinite(declared) && declared > 0 ? declared : 0
            if (totalBytes > MAX_DESKTOP_INSTALLER_BYTES) {
              res.resume()
              req.destroy()
              finishErr(new Error('UPDATE_INSTALLER_TOO_LARGE'))
              return
            }

            let out: fs.WriteStream
            try {
              fs.mkdirSync(path.dirname(destPath), { recursive: true })
              out = fs.createWriteStream(partPath, { flags: 'wx' })
            } catch (err) {
              res.resume()
              req.destroy()
              finishErr(err instanceof Error ? err : new Error(String(err)))
              return
            }
            currentOut = out
            // Delete uncommitted `.part` once Win32 fd closes ONLY when aborted/errored/canceled
            out.once('close', () => {
              if (aborted && !committed) cleanupPart()
            })

            const hash = crypto.createHash('sha256')
            let receivedBytes = 0
            let lastEmitTs = 0
            let lastEmitPct = -1

            const emitProgress = (phase: UpdateDownloadProgress['phase'], force = false) => {
              if (!opts.onProgress) return
              const now = Date.now()
              const percent =
                totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0
              if (force || now - lastEmitTs >= 120 || percent !== lastEmitPct) {
                lastEmitTs = now
                lastEmitPct = percent
                opts.onProgress({
                  assetName: opts.assetName,
                  receivedBytes,
                  totalBytes,
                  percent,
                  phase
                })
              }
            }

            out.on('error', (err) => finishErr(err instanceof Error ? err : new Error(String(err))))
            res.on('error', (err) => finishErr(err instanceof Error ? err : new Error(String(err))))

            res.on('data', (chunk: Buffer) => {
              if (settled || canceled) {
                req.destroy()
                return
              }
              receivedBytes += chunk.byteLength
              if (receivedBytes > MAX_DESKTOP_INSTALLER_BYTES) {
                req.destroy()
                finishErr(new Error('UPDATE_INSTALLER_TOO_LARGE'))
                return
              }
              hash.update(chunk)
              if (!out.write(chunk)) {
                res.pause()
                out.once('drain', () => res.resume())
              }
              emitProgress('downloading')
            })

            res.on('close', () => {
              if (!settled && !res.complete) {
                finishErr(new Error(canceled ? 'UPDATE_CANCELED' : 'UPDATE_INCOMPLETE_STREAM'))
              }
            })

            res.on('end', () => {
              if (settled || canceled) return
              if (!res.complete || (totalBytes > 0 && receivedBytes !== totalBytes)) {
                finishErr(new Error('UPDATE_INCOMPLETE_STREAM'))
                return
              }
              emitProgress('verifying', true)
              // Wait for `close` (not `finish`) so the OS file handle is 100% released before renameSync
              out.once('close', () => {
                currentOut = null
                if (settled || canceled || aborted) return
                const actualSha256 = hash.digest('hex').toLowerCase()
                settled = true
                cancelCurrentHop = null
                resolve({ kind: 'done', receivedBytes, actualSha256 })
              })
              out.end()
            })
          }
        )
        currentReq = req

        req.on('timeout', () => {
          req.destroy()
          finishErr(new Error('UPDATE_TIMEOUT'))
        })
        req.on('error', (err) => {
          if (canceled) {
            finishErr(new Error('UPDATE_CANCELED'))
          } else {
            finishErr(err instanceof Error ? err : new Error(String(err)))
          }
        })
        req.end()
      })

      if (hopResult.kind === 'redirect') {
        currentUrl = hopResult.nextUrl
        continue
      }

      if (canceled) {
        cleanupPart()
        throw new Error('UPDATE_CANCELED')
      }

      if (!verifySha256HexConstantTime(hopResult.actualSha256, expectedSha256)) {
        cleanupPart()
        throw new Error('UPDATE_SHA256_MISMATCH')
      }

      try {
        fs.renameSync(partPath, destPath)
        committed = true
      } catch (err) {
        cleanupPart()
        throw err
      }

      opts.onProgress?.({
        assetName: opts.assetName,
        receivedBytes: hopResult.receivedBytes,
        totalBytes: hopResult.receivedBytes,
        percent: 100,
        phase: 'done'
      })
      return {
        savedPath: destPath,
        assetName: opts.assetName,
        bytes: hopResult.receivedBytes,
        sha256: hopResult.actualSha256,
        verified: true
      }
    }

    cleanupPart()
    throw new Error('UPDATE_TOO_MANY_REDIRECTS')
  } finally {
    if (!committed) cleanupPart()
    activeCancelFn = null
    cancelCurrentHop = null
    currentReq = null
    currentOut = null
  }
}

export async function checkForDesktopUpdates(
  opts: DesktopUpdateCheckOptions,
  requestImpl?: HttpsRequestFn
): Promise<UpdateCheckResult> {
  const userAgent = `AtlasSeal/${opts.currentVersion} (${opts.platform}; ${opts.arch})`
  const releaseJsonRaw = await fetchTrustedText(GITHUB_LATEST_RELEASE_API_URL, {
    urlKind: 'api',
    maxBytes: MAX_UPDATE_METADATA_BYTES,
    timeoutMs: METADATA_TIMEOUT_MS,
    headers: {
      'User-Agent': userAgent,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    requestImpl
  })

  let parsedRelease: unknown
  try {
    parsedRelease = JSON.parse(releaseJsonRaw)
  } catch {
    throw new Error('UPDATE_INVALID_JSON')
  }

  let sha256Text: string | null = null
  const sumsUrl = findSha256SumsAssetUrl(parsedRelease)
  if (sumsUrl) {
    try {
      sha256Text = await fetchTrustedText(sumsUrl, {
        urlKind: 'initialDownload',
        maxBytes: MAX_SHA256SUMS_BYTES,
        timeoutMs: METADATA_TIMEOUT_MS,
        headers: {
          'User-Agent': userAgent,
          Accept: 'text/plain, application/octet-stream'
        },
        requestImpl
      })
    } catch {
      sha256Text = null
    }
  }

  return parseGitHubReleasePayload(parsedRelease, sha256Text, {
    currentVersion: opts.currentVersion,
    platform: opts.platform,
    arch: opts.arch,
    windowsVariant: opts.windowsVariant ?? 'setup'
  })
}
