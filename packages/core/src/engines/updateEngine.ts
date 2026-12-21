export type UpdatePlatform = 'windows' | 'macos' | 'android' | 'web'
export type UpdateArch = 'x64' | 'arm64' | 'universal'
export type WindowsInstallVariant = 'setup' | 'portable'

export const GITHUB_REPO_OWNER = 'suirinx'
export const GITHUB_REPO_NAME = 'atlas-seal'
export const GITHUB_LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`

export const ALLOWED_UPDATE_API_HOSTS: ReadonlySet<string> = new Set(['api.github.com'])
export const ALLOWED_UPDATE_DOWNLOAD_HOSTS: ReadonlySet<string> = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

export const SHA256SUMS_ASSET_NAME = 'SHA256SUMS.txt'

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i
const CANONICAL_INSTALLER_NAME_RE = /^AtlasSeal-[0-9A-Za-z._-]+\.(exe|dmg|apk)$/
const UNSAFE_URL_CHAR_RE = /[\x00-\x1f\x7f\\]/
const ENCODED_TRAVERSAL_RE = /%2e|%2f|%5c/i

export interface ParsedSemver {
  major: number
  minor: number
  patch: number
  prerelease: string[]
}

export interface ReleaseAssetInfo {
  name: string
  size: number
  downloadUrl: string
  contentType?: string
  sha256?: string
}

export interface UpdateCheckResult {
  currentVersion: string
  latestVersion: string
  tagName: string
  updateAvailable: boolean
  releaseName: string
  releaseUrl: string
  publishedAt: string | null
  releaseNotes: string
  highlights: string[]
  assets: ReleaseAssetInfo[]
  recommendedAsset: ReleaseAssetInfo | null
  alternateAssets: ReleaseAssetInfo[]
  sha256Available: boolean
  platform: UpdatePlatform
  arch: UpdateArch
  checkedAt: string
}

export interface UpdateDownloadProgress {
  assetName: string
  receivedBytes: number
  totalBytes: number
  percent: number
  phase: 'downloading' | 'verifying' | 'done'
}

export interface UpdateDownloadResult {
  canceled?: boolean
  savedPath?: string
  assetName: string
  bytes: number
  sha256: string
  verified: boolean
  canInstallDirectly?: boolean
}

export function normalizeVersionTag(raw: string): string {
  return raw.trim().replace(/^v/i, '')
}

export function parseSemver(raw: string): ParsedSemver | null {
  if (typeof raw !== 'string') return null
  const match = SEMVER_RE.exec(raw.trim())
  if (!match) return null
  const major = Number.parseInt(match[1]!, 10)
  const minor = Number.parseInt(match[2]!, 10)
  const patch = Number.parseInt(match[3]!, 10)
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null
  }
  const prerelease = match[4] ? match[4].split('.').filter(Boolean) : []
  return { major, minor, patch, prerelease }
}

/**
 * Compares two SemVer 2.0.0 version strings (`-1` if `a < b`, `0` if equal, `1` if `a > b`).
 * Throws if either string is not a valid SemVer version.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) {
    throw new Error(`INVALID_SEMVER: ${!pa ? a : b}`)
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1

  // Stable release outranks any prerelease of the same major.minor.patch
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0
  if (pa.prerelease.length === 0) return 1
  if (pb.prerelease.length === 0) return -1

  const maxLen = Math.max(pa.prerelease.length, pb.prerelease.length)
  for (let i = 0; i < maxLen; i += 1) {
    const idA = pa.prerelease[i]
    const idB = pb.prerelease[i]
    if (idA === undefined) return -1
    if (idB === undefined) return 1
    if (idA === idB) continue
    const numA = /^\d+$/.test(idA)
    const numB = /^\d+$/.test(idB)
    if (numA && numB) {
      const na = Number.parseInt(idA, 10)
      const nb = Number.parseInt(idB, 10)
      if (na !== nb) return na > nb ? 1 : -1
    } else if (numA !== numB) {
      return numA ? -1 : 1
    } else {
      return idA > idB ? 1 : -1
    }
  }
  return 0
}

export function isNewerVersion(current: string, latest: string): boolean {
  const pc = parseSemver(current)
  const pl = parseSemver(latest)
  if (!pc || !pl) return false
  return compareSemver(latest, current) > 0
}

export function isValidSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX_RE.test(value.trim())
}

export function isCanonicalInstallerAssetName(name: string): boolean {
  return typeof name === 'string' && name.length <= 128 && CANONICAL_INSTALLER_NAME_RE.test(name)
}

function parseSafeHttpsUrl(rawUrl: string): URL | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (trimmed.length === 0 || trimmed.length > 2048 || UNSAFE_URL_CHAR_RE.test(trimmed)) {
    return null
  }
  // Reject slash-normalized variants (`https:@host`, `https:/@host`, `https:///@host`) and userinfo
  if (!/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(trimmed)) {
    return null
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username !== '' || parsed.password !== '') return null
  if (parsed.port !== '' && parsed.port !== '443') return null
  return parsed
}

function hasUnsafePathTraversal(pathname: string): boolean {
  return pathname.includes('..') || ENCODED_TRAVERSAL_RE.test(pathname)
}

export function isTrustedGitHubApiUrl(rawUrl: string): boolean {
  const parsed = parseSafeHttpsUrl(rawUrl)
  if (!parsed || hasUnsafePathTraversal(parsed.pathname)) return false
  const host = parsed.hostname.toLowerCase()
  return (
    ALLOWED_UPDATE_API_HOSTS.has(host) &&
    parsed.pathname === `/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`
  )
}

export function isTrustedGitHubReleaseUrl(rawUrl: string): boolean {
  const parsed = parseSafeHttpsUrl(rawUrl)
  if (!parsed || hasUnsafePathTraversal(parsed.pathname)) return false
  const host = parsed.hostname.toLowerCase()
  if (host !== 'github.com') return false
  const prefix = `/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`
  return parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`)
}

/**
 * Validates an initial GitHub Release asset download URL (strictly scoped to this repository's
 * `/releases/download/` path on `github.com`, never arbitrary CDN URLs supplied by untrusted callers).
 */
export function isTrustedGitHubInitialDownloadUrl(rawUrl: string): boolean {
  const parsed = parseSafeHttpsUrl(rawUrl)
  if (!parsed || hasUnsafePathTraversal(parsed.pathname)) return false
  const host = parsed.hostname.toLowerCase()
  if (host !== 'github.com') return false
  const dlPrefix = `/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/download/`
  return parsed.pathname.startsWith(dlPrefix) && parsed.pathname.length > dlPrefix.length
}

/**
 * Validates a GitHub Release download URL or subsequent CDN redirect hop
 * (`github.com/suirinx/atlas-seal/releases/download/...`, `objects.githubusercontent.com`, or
 * `release-assets.githubusercontent.com`).
 */
export function isTrustedGitHubDownloadUrl(rawUrl: string): boolean {
  const parsed = parseSafeHttpsUrl(rawUrl)
  if (!parsed || hasUnsafePathTraversal(parsed.pathname)) return false
  const host = parsed.hostname.toLowerCase()
  if (!ALLOWED_UPDATE_DOWNLOAD_HOSTS.has(host)) return false
  if (host === 'github.com') {
    const dlPrefix = `/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/download/`
    return parsed.pathname.startsWith(dlPrefix) && parsed.pathname.length > dlPrefix.length
  }
  return parsed.pathname.length > 1
}

/**
 * Parses GNU `sha256sum` formatted text (`<64-hex>  <filename>` or `<64-hex> *<filename>`).
 * Returns a null-prototype dictionary and rejects malformed hashes or path-traversal filenames cleanly.
 */
export function parseSha256Sums(rawText: string): Record<string, string> {
  const result = Object.create(null) as Record<string, string>
  if (typeof rawText !== 'string' || rawText.length === 0) return result
  const lines = rawText.split(/\r?\n/)
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const match = /^([a-f0-9]{64})\s+\*?([^\r\n]+)$/i.exec(line)
    if (!match) continue
    const hash = match[1]!.toLowerCase()
    const rawFile = match[2]!.trim().replace(/^\.\//, '')
    if (!rawFile || rawFile.includes('/') || rawFile.includes('\\') || rawFile.includes('..')) {
      continue
    }
    result[rawFile] = hash
  }
  return result
}

export function selectReleaseAssetsForPlatform(
  assets: readonly ReleaseAssetInfo[],
  platform: UpdatePlatform,
  arch: UpdateArch = 'x64',
  windowsVariant: WindowsInstallVariant = 'setup'
): { recommended: ReleaseAssetInfo | null; alternates: ReleaseAssetInfo[] } {
  const installers = assets.filter((a) => isCanonicalInstallerAssetName(a.name))

  if (platform === 'windows') {
    const setup = installers.find((a) => /^AtlasSeal-Setup-.*\.exe$/i.test(a.name)) ?? null
    const portable = installers.find((a) => /^AtlasSeal-.*-portable\.exe$/i.test(a.name)) ?? null
    const ordered =
      windowsVariant === 'portable'
        ? [portable, setup].filter((x): x is ReleaseAssetInfo => x !== null)
        : [setup, portable].filter((x): x is ReleaseAssetInfo => x !== null)
    return {
      recommended: ordered[0] ?? null,
      alternates: ordered.slice(1)
    }
  }

  if (platform === 'macos') {
    const arm64 = installers.find((a) => /-arm64\.dmg$/i.test(a.name)) ?? null
    const x64 = installers.find((a) => /-x64\.dmg$/i.test(a.name)) ?? null
    const ordered =
      arch === 'arm64'
        ? [arm64, x64].filter((x): x is ReleaseAssetInfo => x !== null)
        : [x64, arm64].filter((x): x is ReleaseAssetInfo => x !== null)
    return {
      recommended: ordered[0] ?? null,
      alternates: ordered.slice(1)
    }
  }

  if (platform === 'android') {
    const apk = installers.find((a) => /\.apk$/i.test(a.name)) ?? null
    return {
      recommended: apk,
      alternates: []
    }
  }

  return {
    recommended: null,
    alternates: installers
  }
}

export function extractReleaseHighlights(markdown: string, maxItems = 6): string[] {
  if (typeof markdown !== 'string' || markdown.trim().length === 0) return []
  const items: string[] = []
  const lines = markdown.split(/\r?\n/)
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const bullet = /^[-*]\s+(.+)$/.exec(trimmed)
    if (!bullet) continue
    const cleaned = bullet[1]!
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/<[^>]+>/g, '')
      .trim()
    if (cleaned.length < 4) continue
    // Skip raw download artifact bullets or SHA256 table echoes
    if (/^AtlasSeal-(Setup-|\d)/i.test(cleaned) || /^SHA256SUMS\.txt/i.test(cleaned)) {
      continue
    }
    items.push(cleaned)
    if (items.length >= maxItems) break
  }
  return items
}

export interface ParseReleaseOptions {
  currentVersion: string
  platform: UpdatePlatform
  arch?: UpdateArch
  windowsVariant?: WindowsInstallVariant
  nowIso?: string
}

interface RawGitHubAsset {
  name?: unknown
  size?: unknown
  browser_download_url?: unknown
  content_type?: unknown
}

interface RawGitHubRelease {
  tag_name?: unknown
  name?: unknown
  html_url?: unknown
  published_at?: unknown
  body?: unknown
  draft?: unknown
  prerelease?: unknown
  assets?: unknown
}

export function findSha256SumsAssetUrl(rawRelease: unknown): string | null {
  if (!rawRelease || typeof rawRelease !== 'object') return null
  const rel = rawRelease as RawGitHubRelease
  if (!Array.isArray(rel.assets)) return null
  for (const entry of rel.assets) {
    if (!entry || typeof entry !== 'object') continue
    const asset = entry as RawGitHubAsset
    if (
      asset.name === SHA256SUMS_ASSET_NAME &&
      typeof asset.browser_download_url === 'string' &&
      isTrustedGitHubInitialDownloadUrl(asset.browser_download_url)
    ) {
      return asset.browser_download_url
    }
  }
  return null
}

export function parseGitHubReleasePayload(
  rawRelease: unknown,
  sha256SumsText: string | null,
  options: ParseReleaseOptions
): UpdateCheckResult {
  if (!rawRelease || typeof rawRelease !== 'object') {
    throw new Error('INVALID_RELEASE_PAYLOAD')
  }
  const rel = rawRelease as RawGitHubRelease
  if (typeof rel.tag_name !== 'string' || !parseSemver(rel.tag_name)) {
    throw new Error('INVALID_RELEASE_TAG')
  }

  const tagName = rel.tag_name.trim()
  const latestVersion = normalizeVersionTag(tagName)
  const currentVersion = normalizeVersionTag(options.currentVersion)
  const releaseUrl =
    typeof rel.html_url === 'string' && isTrustedGitHubReleaseUrl(rel.html_url)
      ? rel.html_url.trim()
      : `${GITHUB_RELEASES_PAGE_URL}/tag/${encodeURIComponent(tagName)}`

  const sha256Map = sha256SumsText ? parseSha256Sums(sha256SumsText) : Object.create(null)
  const rawAssets = Array.isArray(rel.assets) ? rel.assets : []
  const assets: ReleaseAssetInfo[] = []

  for (const entry of rawAssets) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as RawGitHubAsset
    if (typeof raw.name !== 'string' || typeof raw.browser_download_url !== 'string') continue
    if (!isTrustedGitHubInitialDownloadUrl(raw.browser_download_url)) continue
    const size = typeof raw.size === 'number' && Number.isFinite(raw.size) && raw.size >= 0 ? raw.size : 0
    const expectedSha = Object.prototype.hasOwnProperty.call(sha256Map, raw.name)
      ? sha256Map[raw.name]
      : undefined
    assets.push({
      name: raw.name,
      size,
      downloadUrl: raw.browser_download_url,
      ...(typeof raw.content_type === 'string' ? { contentType: raw.content_type } : {}),
      ...(expectedSha ? { sha256: expectedSha } : {})
    })
  }

  const arch = options.arch ?? 'x64'
  const { recommended, alternates } = selectReleaseAssetsForPlatform(
    assets,
    options.platform,
    arch,
    options.windowsVariant ?? 'setup'
  )

  const releaseNotes = typeof rel.body === 'string' ? rel.body : ''
  const releaseName =
    typeof rel.name === 'string' && rel.name.trim().length > 0 ? rel.name.trim() : `AtlasSeal ${tagName}`

  return {
    currentVersion,
    latestVersion,
    tagName,
    updateAvailable: isNewerVersion(currentVersion, latestVersion),
    releaseName,
    releaseUrl,
    publishedAt: typeof rel.published_at === 'string' ? rel.published_at : null,
    releaseNotes,
    highlights: extractReleaseHighlights(releaseNotes),
    assets,
    recommendedAsset: recommended,
    alternateAssets: alternates,
    sha256Available: Object.keys(sha256Map).length > 0,
    platform: options.platform,
    arch,
    checkedAt: options.nowIso ?? new Date().toISOString()
  }
}
