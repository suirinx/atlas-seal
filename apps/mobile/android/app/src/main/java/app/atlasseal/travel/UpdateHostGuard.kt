package app.atlasseal.travel

import java.net.URI
import java.net.URISyntaxException

/**
 * Strict HTTPS-only host and path guard for manual GitHub Release update checks
 * and SHA-256-verified APK downloads. Rejects cleartext HTTP, arbitrary hosts,
 * empty or non-empty userinfo credentials, non-443 ports, encoded or raw path
 * traversal, backslashes, and control characters.
 */
object UpdateHostGuard {

    const val GITHUB_OWNER = "suirinx"
    const val GITHUB_REPO = "atlas-seal"
    const val LATEST_RELEASE_API_URL =
        "https://api.github.com/repos/$GITHUB_OWNER/$GITHUB_REPO/releases/latest"

    private const val EXPECTED_API_PATH = "/repos/$GITHUB_OWNER/$GITHUB_REPO/releases/latest"
    private const val EXPECTED_RELEASES_PREFIX = "/$GITHUB_OWNER/$GITHUB_REPO/releases"
    private const val EXPECTED_DOWNLOAD_PREFIX = "/$GITHUB_OWNER/$GITHUB_REPO/releases/download/"

    private val ALLOWED_REDIRECT_DOWNLOAD_HOSTS = setOf(
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com"
    )

    private val APK_FILENAME_REGEX = Regex("^AtlasSeal-[0-9A-Za-z._-]+\\.apk$")
    private val SHA256_HEX_REGEX = Regex("^[0-9a-fA-F]{64}$")
    private val ENCODED_TRAVERSAL_REGEX = Regex("%2e|%2f|%5c", RegexOption.IGNORE_CASE)

    class UpdateUrlRejectedException(message: String) : IllegalArgumentException(message)

    @JvmStatic
    fun validateApiUrl(rawUrl: String?): URI {
        val uri = parseSafeHttpsUri(rawUrl, "API")
        val host = uri.host.lowercase()
        val rawPath = uri.rawPath ?: ""
        val decodedPath = uri.path ?: ""
        if (hasUnsafeTraversal(rawPath, decodedPath) || host != "api.github.com" || rawPath != EXPECTED_API_PATH) {
            throw UpdateUrlRejectedException("Untrusted GitHub API URL: $host$rawPath")
        }
        return uri
    }

    /**
     * Validates an initial asset download URL (must reside strictly under this repository's
     * `/releases/download/` path on `github.com`).
     */
    @JvmStatic
    fun validateInitialDownloadUrl(rawUrl: String?): URI {
        val uri = parseSafeHttpsUri(rawUrl, "download")
        val host = uri.host.lowercase()
        val rawPath = uri.rawPath ?: ""
        val decodedPath = uri.path ?: ""
        if (
            host != "github.com" ||
            hasUnsafeTraversal(rawPath, decodedPath) ||
            !rawPath.startsWith(EXPECTED_DOWNLOAD_PREFIX) ||
            rawPath.length <= EXPECTED_DOWNLOAD_PREFIX.length
        ) {
            throw UpdateUrlRejectedException("Untrusted initial GitHub download URL")
        }
        return uri
    }

    /**
     * Validates a redirect-hop asset download URL (`github.com/suirinx/atlas-seal/releases/download/...`,
     * `objects.githubusercontent.com`, or `release-assets.githubusercontent.com`).
     */
    @JvmStatic
    fun validateDownloadUrl(rawUrl: String?): URI {
        val uri = parseSafeHttpsUri(rawUrl, "download")
        val host = uri.host.lowercase()
        if (host !in ALLOWED_REDIRECT_DOWNLOAD_HOSTS) {
            throw UpdateUrlRejectedException("Untrusted update download host: $host")
        }
        val rawPath = uri.rawPath ?: ""
        val decodedPath = uri.path ?: ""
        if (rawPath.isEmpty() || hasUnsafeTraversal(rawPath, decodedPath)) {
            throw UpdateUrlRejectedException("Invalid update download path")
        }
        if (host == "github.com" && (!rawPath.startsWith(EXPECTED_DOWNLOAD_PREFIX) || rawPath.length <= EXPECTED_DOWNLOAD_PREFIX.length)) {
            throw UpdateUrlRejectedException("Untrusted GitHub release download path: $rawPath")
        }
        return uri
    }

    @JvmStatic
    fun validateReleasePageUrl(rawUrl: String?): URI {
        val uri = parseSafeHttpsUri(rawUrl, "release")
        val host = uri.host.lowercase()
        val rawPath = uri.rawPath ?: ""
        val decodedPath = uri.path ?: ""
        val validPath = rawPath == EXPECTED_RELEASES_PREFIX || rawPath.startsWith("$EXPECTED_RELEASES_PREFIX/")
        if (host != "github.com" || !validPath || hasUnsafeTraversal(rawPath, decodedPath)) {
            throw UpdateUrlRejectedException("Untrusted GitHub release page URL")
        }
        return uri
    }

    @JvmStatic
    fun validateApkFilename(name: String?): String {
        val trimmed = name?.trim() ?: ""
        if (trimmed.isEmpty() || trimmed.length > 128 || !APK_FILENAME_REGEX.matches(trimmed)) {
            throw UpdateUrlRejectedException("Invalid APK filename: $trimmed")
        }
        return trimmed
    }

    @JvmStatic
    fun validateSha256Hex(hex: String?): String {
        val trimmed = hex?.trim()?.lowercase() ?: ""
        if (!SHA256_HEX_REGEX.matches(trimmed)) {
            throw UpdateUrlRejectedException("Expected 64-character lowercase SHA-256 hex digest")
        }
        return trimmed
    }

    private fun hasUnsafeTraversal(rawPath: String, decodedPath: String): Boolean {
        return rawPath.contains("..") ||
            decodedPath.contains("..") ||
            ENCODED_TRAVERSAL_REGEX.containsMatchIn(rawPath)
    }

    private fun parseSafeHttpsUri(rawUrl: String?, label: String): URI {
        if (rawUrl.isNullOrBlank()) {
            throw UpdateUrlRejectedException("Missing $label URL")
        }
        val trimmed = rawUrl.trim()
        if (trimmed.length > 2048 || containsUnsafeChars(trimmed)) {
            throw UpdateUrlRejectedException("Invalid characters or length in $label URL")
        }
        val uri = try {
            URI(trimmed)
        } catch (ex: URISyntaxException) {
            throw UpdateUrlRejectedException("Malformed $label URL: ${ex.message}")
        }
        if (uri.scheme?.lowercase() != "https") {
            throw UpdateUrlRejectedException("Only https:// URLs are permitted for $label")
        }
        if (uri.rawUserInfo != null || (uri.rawAuthority?.contains('@') == true)) {
            throw UpdateUrlRejectedException("Credentials in $label URL are forbidden")
        }
        if (uri.host.isNullOrBlank()) {
            throw UpdateUrlRejectedException("Missing host in $label URL")
        }
        if (uri.port != -1 && uri.port != 443) {
            throw UpdateUrlRejectedException("Non-standard HTTPS port rejected for $label: ${uri.port}")
        }
        return uri
    }

    private fun containsUnsafeChars(s: String): Boolean {
        for (ch in s) {
            val code = ch.code
            if (code < 0x20 || code == 0x7F || ch == '\\') return true
        }
        return false
    }
}
