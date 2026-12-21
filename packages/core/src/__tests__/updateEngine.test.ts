import { describe, expect, it } from 'vitest'
import {
  GITHUB_LATEST_RELEASE_API_URL,
  GITHUB_RELEASES_PAGE_URL,
  compareSemver,
  extractReleaseHighlights,
  findSha256SumsAssetUrl,
  isCanonicalInstallerAssetName,
  isNewerVersion,
  isTrustedGitHubApiUrl,
  isTrustedGitHubDownloadUrl,
  isTrustedGitHubInitialDownloadUrl,
  isTrustedGitHubReleaseUrl,
  parseGitHubReleasePayload,
  parseSemver,
  parseSha256Sums,
  selectReleaseAssetsForPlatform
} from '../engines/updateEngine'

const SAMPLE_HASH_WIN_SETUP = 'a'.repeat(64)
const SAMPLE_HASH_WIN_PORTABLE = 'b'.repeat(64)
const SAMPLE_HASH_MAC_ARM64 = 'c'.repeat(64)
const SAMPLE_HASH_MAC_X64 = 'd'.repeat(64)
const SAMPLE_HASH_APK = 'e'.repeat(64)

const SAMPLE_RELEASE = {
  tag_name: 'v1.0.2',
  name: 'AtlasSeal · 星篆 v1.0.2',
  html_url: 'https://github.com/suirinx/atlas-seal/releases/tag/v1.0.2',
  published_at: '2026-12-22T08:00:00Z',
  body: [
    "### What's New",
    '- Added manual **Check for Updates** with SHA-256 verification.',
    '- Reduced macOS `icon.icns` footprint without visual loss.',
    '- `AtlasSeal-Setup-1.0.2.exe` — Windows NSIS installer'
  ].join('\n'),
  assets: [
    {
      name: 'AtlasSeal-Setup-1.0.2.exe',
      size: 120_000_000,
      browser_download_url:
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/AtlasSeal-Setup-1.0.2.exe'
    },
    {
      name: 'AtlasSeal-1.0.2-portable.exe',
      size: 110_000_000,
      browser_download_url:
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/AtlasSeal-1.0.2-portable.exe'
    },
    {
      name: 'AtlasSeal-1.0.2-arm64.dmg',
      size: 108_000_000,
      browser_download_url:
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/AtlasSeal-1.0.2-arm64.dmg'
    },
    {
      name: 'AtlasSeal-1.0.2-x64.dmg',
      size: 119_000_000,
      browser_download_url:
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/AtlasSeal-1.0.2-x64.dmg'
    },
    {
      name: 'AtlasSeal-1.0.2-release.apk',
      size: 17_000_000,
      browser_download_url:
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/AtlasSeal-1.0.2-release.apk'
    },
    {
      name: 'SHA256SUMS.txt',
      size: 512,
      browser_download_url:
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/SHA256SUMS.txt'
    },
    {
      name: 'AtlasSeal-1.0.2-evil.exe',
      size: 999,
      browser_download_url: 'https://evil.example.com/AtlasSeal-1.0.2-evil.exe'
    }
  ]
}

const SAMPLE_SUMS = [
  `${SAMPLE_HASH_WIN_SETUP}  AtlasSeal-Setup-1.0.2.exe`,
  `${SAMPLE_HASH_WIN_PORTABLE} *AtlasSeal-1.0.2-portable.exe`,
  `${SAMPLE_HASH_MAC_ARM64}  ./AtlasSeal-1.0.2-arm64.dmg`,
  `${SAMPLE_HASH_MAC_X64}  AtlasSeal-1.0.2-x64.dmg`,
  `${SAMPLE_HASH_APK}  AtlasSeal-1.0.2-release.apk`,
  `${'f'.repeat(64)}  ../escape.exe`,
  'not-a-hash  broken.exe'
].join('\n')

describe('updateEngine — SemVer, SHA256SUMS & strict GitHub allowlist', () => {
  it('parses and compares SemVer versions accurately', () => {
    expect(parseSemver('v1.0.1')).toEqual({ major: 1, minor: 0, patch: 1, prerelease: [] })
    expect(parseSemver('not-a-ver')).toBeNull()

    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1)
    expect(compareSemver('v1.0.1', '1.0.1')).toBe(0)
    expect(compareSemver('1.1.0', '1.0.9')).toBe(1)
    expect(compareSemver('1.0.1-beta.1', '1.0.1')).toBe(-1)
    expect(compareSemver('1.0.1-beta.2', '1.0.1-beta.10')).toBe(-1)

    expect(isNewerVersion('1.0.1', 'v1.0.2')).toBe(true)
    expect(isNewerVersion('1.0.1', 'v1.0.1')).toBe(false)
    expect(isNewerVersion('1.1.0', 'v1.0.9')).toBe(false)
    expect(isNewerVersion('1.0.1', 'invalid')).toBe(false)
  })

  it('enforces strict HTTPS GitHub allowlists and rejects untrusted URLs', () => {
    expect(isTrustedGitHubApiUrl(GITHUB_LATEST_RELEASE_API_URL)).toBe(true)
    expect(isTrustedGitHubApiUrl('http://api.github.com/repos/suirinx/atlas-seal/releases/latest')).toBe(false)
    expect(isTrustedGitHubApiUrl('https://api.github.com/repos/other/repo/releases/latest')).toBe(false)

    expect(isTrustedGitHubReleaseUrl(GITHUB_RELEASES_PAGE_URL)).toBe(true)
    expect(isTrustedGitHubReleaseUrl('https://github.com/suirinx/atlas-seal/releases/tag/v1.0.1')).toBe(true)
    expect(isTrustedGitHubReleaseUrl('https://github.com/other/repo/releases')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https://evil.com/suirinx/atlas-seal/releases')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https://user:pass@github.com/suirinx/atlas-seal/releases')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https://@github.com/suirinx/atlas-seal/releases')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https:@github.com/suirinx/atlas-seal/releases')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https:/@github.com/suirinx/atlas-seal/releases')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https:///@github.com/suirinx/atlas-seal/releases')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https://github.com/suirinx/atlas-seal/releases/%2e%2e%2fother')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https://github.com\t/suirinx/atlas-seal/releases')).toBe(false)
    expect(isTrustedGitHubReleaseUrl('https://github.com/suirinx/atlas-seal/releases\\tag\\v1.0.1')).toBe(false)

    expect(
      isTrustedGitHubInitialDownloadUrl(
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.1/AtlasSeal-Setup-1.0.1.exe'
      )
    ).toBe(true)
    expect(
      isTrustedGitHubInitialDownloadUrl(
        'https://objects.githubusercontent.com/github-production-release-asset-2e65be/123?X-Amz-Signature=abc'
      )
    ).toBe(false)
    expect(
      isTrustedGitHubDownloadUrl(
        'https://github.com/suirinx/atlas-seal/releases/download/v1.0.1/AtlasSeal-Setup-1.0.1.exe'
      )
    ).toBe(true)
    expect(
      isTrustedGitHubDownloadUrl(
        'https://objects.githubusercontent.com/github-production-release-asset-2e65be/123?X-Amz-Signature=abc'
      )
    ).toBe(true)
    expect(
      isTrustedGitHubDownloadUrl(
        'https://release-assets.githubusercontent.com/github-production-release-asset/123'
      )
    ).toBe(true)
    expect(isTrustedGitHubDownloadUrl('http://objects.githubusercontent.com/asset')).toBe(false)
    expect(isTrustedGitHubDownloadUrl('https://github.com/other/repo/releases/download/v1/x.exe')).toBe(false)
    expect(isTrustedGitHubDownloadUrl('https://github.com/suirinx/atlas-seal/releases/download/../evil.exe')).toBe(false)
    expect(
      isTrustedGitHubDownloadUrl(
        'https://github.com/suirinx/atlas-seal/releases/download/v1/%2e%2e%2f%2e%2e%2fother/repo'
      )
    ).toBe(false)
    expect(isTrustedGitHubDownloadUrl('https://127.0.0.1/asset.exe')).toBe(false)
  })

  it('parses SHA256SUMS.txt safely and drops traversal/malformed lines', () => {
    const parsed = parseSha256Sums(SAMPLE_SUMS)
    expect(Object.getPrototypeOf(parsed)).toBeNull()
    expect(parsed['toString']).toBeUndefined()
    expect(parsed['constructor']).toBeUndefined()
    expect(parsed['AtlasSeal-Setup-1.0.2.exe']).toBe(SAMPLE_HASH_WIN_SETUP)
    expect(parsed['AtlasSeal-1.0.2-portable.exe']).toBe(SAMPLE_HASH_WIN_PORTABLE)
    expect(parsed['AtlasSeal-1.0.2-arm64.dmg']).toBe(SAMPLE_HASH_MAC_ARM64)
    expect(parsed['../escape.exe']).toBeUndefined()
    expect(parsed['broken.exe']).toBeUndefined()

    expect(isCanonicalInstallerAssetName('AtlasSeal-Setup-1.0.1.exe')).toBe(true)
    expect(isCanonicalInstallerAssetName('AtlasSeal-1.0.1-arm64.dmg')).toBe(true)
    expect(isCanonicalInstallerAssetName('AtlasSeal-1.0.1-release.apk')).toBe(true)
    expect(isCanonicalInstallerAssetName('../AtlasSeal-1.0.1.exe')).toBe(false)
    expect(isCanonicalInstallerAssetName('SHA256SUMS.txt')).toBe(false)
  })

  it('matches platform/arch/variant assets and strips untrusted assets cleanly', () => {
    expect(findSha256SumsAssetUrl(SAMPLE_RELEASE)).toBe(
      'https://github.com/suirinx/atlas-seal/releases/download/v1.0.2/SHA256SUMS.txt'
    )

    const winSetup = parseGitHubReleasePayload(SAMPLE_RELEASE, SAMPLE_SUMS, {
      currentVersion: '1.0.1',
      platform: 'windows',
      arch: 'x64',
      windowsVariant: 'setup'
    })
    expect(winSetup.updateAvailable).toBe(true)
    expect(winSetup.sha256Available).toBe(true)
    expect(winSetup.recommendedAsset?.name).toBe('AtlasSeal-Setup-1.0.2.exe')
    expect(winSetup.recommendedAsset?.sha256).toBe(SAMPLE_HASH_WIN_SETUP)
    expect(winSetup.alternateAssets.map((a) => a.name)).toEqual(['AtlasSeal-1.0.2-portable.exe'])
    expect(winSetup.assets.some((a) => a.name.includes('evil'))).toBe(false)
    expect(winSetup.highlights).toEqual([
      'Added manual Check for Updates with SHA-256 verification.',
      'Reduced macOS icon.icns footprint without visual loss.'
    ])

    const winPortable = selectReleaseAssetsForPlatform(winSetup.assets, 'windows', 'x64', 'portable')
    expect(winPortable.recommended?.name).toBe('AtlasSeal-1.0.2-portable.exe')
    expect(winPortable.alternates.map((a) => a.name)).toEqual(['AtlasSeal-Setup-1.0.2.exe'])

    const macArm = parseGitHubReleasePayload(SAMPLE_RELEASE, SAMPLE_SUMS, {
      currentVersion: '1.0.2',
      platform: 'macos',
      arch: 'arm64'
    })
    expect(macArm.updateAvailable).toBe(false)
    expect(macArm.recommendedAsset?.name).toBe('AtlasSeal-1.0.2-arm64.dmg')
    expect(macArm.recommendedAsset?.sha256).toBe(SAMPLE_HASH_MAC_ARM64)
    expect(macArm.alternateAssets.map((a) => a.name)).toEqual(['AtlasSeal-1.0.2-x64.dmg'])

    const android = parseGitHubReleasePayload(SAMPLE_RELEASE, SAMPLE_SUMS, {
      currentVersion: '1.0.1',
      platform: 'android',
      arch: 'arm64'
    })
    expect(android.recommendedAsset?.name).toBe('AtlasSeal-1.0.2-release.apk')
    expect(android.recommendedAsset?.sha256).toBe(SAMPLE_HASH_APK)
    expect(android.alternateAssets).toEqual([])
  })

  it('extracts concise release highlights without artifact bullet noise', () => {
    const highlights = extractReleaseHighlights(
      '- Feature **one** [link](https://example.com)\n- AtlasSeal-Setup-1.0.1.exe — Windows\n- Feature `two`',
      5
    )
    expect(highlights).toEqual(['Feature one link', 'Feature two'])
  })
})
