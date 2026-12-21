package app.atlasseal.travel

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import javax.net.ssl.HttpsURLConnection

/**
 * HTTPS-only streaming update client for GitHub Releases and SHA-256 verified APK downloads.
 * Validates EVERY redirect hop manually against [UpdateHostGuard] and verifies constant-time
 * SHA-256 equality before committing any downloaded file to its final location.
 */
object UpdateHttpClient {

    const val CONNECT_TIMEOUT_MS = 15_000
    const val METADATA_READ_TIMEOUT_MS = 15_000
    const val DOWNLOAD_READ_TIMEOUT_MS = 120_000
    const val MAX_METADATA_BYTES = 1 * 1024 * 1024 // 1 MiB
    const val MAX_SHA256SUMS_BYTES = 128 * 1024 // 128 KiB
    const val MAX_APK_BYTES = 64 * 1024 * 1024 // 64 MiB
    const val MAX_REDIRECTS = 5
    private const val IO_BUFFER_BYTES = 32 * 1024
    private val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)
    private val RANDOM = SecureRandom()

    class Sha256MismatchException(message: String) : IOException(message)
    class DownloadCanceledException(message: String) : IOException(message)
    class RateLimitException(val statusCode: Int) : IOException("UPDATE_RATE_LIMITED:$statusCode")

    data class VerifiedDownload(
        val file: File,
        val bytes: Long,
        val sha256: String
    )

    /** Per-download cancellation handle that interrupts any active HttpsURLConnection immediately. */
    class DownloadCancelHandle {
        private val canceled = AtomicBoolean(false)
        private val activeConn = AtomicReference<HttpsURLConnection?>(null)

        fun isCanceled(): Boolean = canceled.get()

        fun attach(conn: HttpsURLConnection?) {
            activeConn.set(conn)
            if (canceled.get() && conn != null) {
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                    // ignore
                }
            }
        }

        fun cancel() {
            canceled.set(true)
            val conn = activeConn.getAndSet(null)
            if (conn != null) {
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                    // ignore
                }
            }
        }
    }

    fun interface ProgressListener {
        fun onProgress(receivedBytes: Long, totalBytes: Long, phase: String)
    }

    fun interface CancelCheck {
        fun isCanceled(): Boolean
    }

    private fun resolveRedirectSafely(currentUri: URI, location: String): URI {
        val resolved = try {
            currentUri.resolve(location).toString()
        } catch (ex: IllegalArgumentException) {
            throw UpdateHostGuard.UpdateUrlRejectedException("Invalid redirect Location header")
        }
        return UpdateHostGuard.validateDownloadUrl(resolved)
    }

    @JvmStatic
    @Throws(IOException::class)
    fun fetchText(
        initialUrl: String,
        isApiUrl: Boolean,
        maxBytes: Int,
        userAgent: String,
        acceptHeader: String
    ): String {
        var currentUri = if (isApiUrl) {
            UpdateHostGuard.validateApiUrl(initialUrl)
        } else {
            UpdateHostGuard.validateInitialDownloadUrl(initialUrl)
        }

        for (hop in 0..MAX_REDIRECTS) {
            val conn = (URL(currentUri.toString()).openConnection() as? HttpsURLConnection)
                ?: throw IOException("UPDATE_NON_HTTPS_CONNECTION")
            try {
                conn.instanceFollowRedirects = false
                conn.requestMethod = "GET"
                conn.connectTimeout = CONNECT_TIMEOUT_MS
                conn.readTimeout = METADATA_READ_TIMEOUT_MS
                conn.setRequestProperty("User-Agent", userAgent)
                conn.setRequestProperty("Accept", acceptHeader)
                if (isApiUrl && hop == 0) {
                    conn.setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
                }

                val status = conn.responseCode
                if (status in REDIRECT_CODES) {
                    val location = conn.getHeaderField("Location")
                        ?: throw IOException("UPDATE_REDIRECT_MISSING_LOCATION")
                    currentUri = resolveRedirectSafely(currentUri, location)
                    continue
                }
                if (status == 403 || status == 429) {
                    throw RateLimitException(status)
                }
                if (status !in 200..299) {
                    throw IOException("UPDATE_HTTP_$status")
                }

                val contentLength = conn.contentLengthLong
                if (contentLength > maxBytes.toLong()) {
                    throw IOException("UPDATE_RESPONSE_TOO_LARGE")
                }

                conn.inputStream.use { input ->
                    val out = ByteArrayOutputStream()
                    val buf = ByteArray(8 * 1024)
                    var total = 0
                    while (true) {
                        val read = input.read(buf)
                        if (read == -1) break
                        total += read
                        if (total > maxBytes) {
                            throw IOException("UPDATE_RESPONSE_TOO_LARGE")
                        }
                        out.write(buf, 0, read)
                    }
                    return out.toString(StandardCharsets.UTF_8.name())
                }
            } catch (ex: SocketTimeoutException) {
                throw IOException("UPDATE_TIMEOUT", ex)
            } finally {
                conn.disconnect()
            }
        }
        throw IOException("UPDATE_TOO_MANY_REDIRECTS")
    }

    @JvmStatic
    @Throws(IOException::class)
    fun downloadAndVerifyFile(
        initialUrl: String,
        targetFile: File,
        expectedSha256Hex: String,
        maxBytes: Long,
        userAgent: String,
        cancelHandle: DownloadCancelHandle,
        progressListener: ProgressListener?
    ): VerifiedDownload {
        val expectedHex = UpdateHostGuard.validateSha256Hex(expectedSha256Hex)
        var currentUri: URI = UpdateHostGuard.validateInitialDownloadUrl(initialUrl)

        for (hop in 0..MAX_REDIRECTS) {
            if (cancelHandle.isCanceled()) {
                throw DownloadCanceledException("UPDATE_CANCELED")
            }
            val conn = (URL(currentUri.toString()).openConnection() as? HttpsURLConnection)
                ?: throw IOException("UPDATE_NON_HTTPS_CONNECTION")
            cancelHandle.attach(conn)
            try {
                if (cancelHandle.isCanceled()) {
                    throw DownloadCanceledException("UPDATE_CANCELED")
                }
                conn.instanceFollowRedirects = false
                conn.requestMethod = "GET"
                conn.connectTimeout = CONNECT_TIMEOUT_MS
                conn.readTimeout = DOWNLOAD_READ_TIMEOUT_MS
                conn.setRequestProperty("User-Agent", userAgent)
                conn.setRequestProperty("Accept", "application/octet-stream")

                val status = conn.responseCode
                if (status in REDIRECT_CODES) {
                    val location = conn.getHeaderField("Location")
                        ?: throw IOException("UPDATE_REDIRECT_MISSING_LOCATION")
                    currentUri = resolveRedirectSafely(currentUri, location)
                    continue
                }
                if (status == 403 || status == 429) {
                    throw RateLimitException(status)
                }
                if (status !in 200..299) {
                    throw IOException("UPDATE_HTTP_$status")
                }

                val totalBytes = conn.contentLengthLong.coerceAtLeast(0L)
                if (totalBytes > maxBytes) {
                    throw IOException("UPDATE_INSTALLER_TOO_LARGE")
                }

                conn.inputStream.use { input ->
                    return streamAndVerifyToFile(
                        input = input,
                        targetFile = targetFile,
                        expectedSha256Hex = expectedHex,
                        declaredTotalBytes = totalBytes,
                        maxBytes = maxBytes,
                        cancelCheck = { cancelHandle.isCanceled() },
                        progressListener = progressListener
                    )
                }
            } catch (ex: SocketTimeoutException) {
                if (cancelHandle.isCanceled()) {
                    throw DownloadCanceledException("UPDATE_CANCELED")
                }
                throw IOException("UPDATE_TIMEOUT", ex)
            } catch (ex: IOException) {
                if (cancelHandle.isCanceled() && ex !is DownloadCanceledException) {
                    throw DownloadCanceledException("UPDATE_CANCELED")
                }
                throw ex
            } finally {
                cancelHandle.attach(null)
                conn.disconnect()
            }
        }
        throw IOException("UPDATE_TOO_MANY_REDIRECTS")
    }

    /**
     * Streams bytes from [input] into a sibling `.part` file while computing SHA-256.
     * Commits to [targetFile] ONLY if length matches `declaredTotalBytes` (when known) AND
     * constant-time SHA-256 digest comparison succeeds.
     */
    @JvmStatic
    @Throws(IOException::class)
    fun streamAndVerifyToFile(
        input: InputStream,
        targetFile: File,
        expectedSha256Hex: String,
        declaredTotalBytes: Long,
        maxBytes: Long,
        cancelCheck: CancelCheck,
        progressListener: ProgressListener?
    ): VerifiedDownload {
        val expectedHex = UpdateHostGuard.validateSha256Hex(expectedSha256Hex)
        val expectedDigest = hexToBytes(expectedHex)

        val parentDir = targetFile.parentFile ?: throw IOException("UPDATE_INVALID_TARGET_DIR")
        if (!parentDir.exists() && !parentDir.mkdirs()) {
            throw IOException("UPDATE_MKDIR_FAILED")
        }

        val nonce = ByteArray(6)
        RANDOM.nextBytes(nonce)
        val partFile = File(parentDir, "${targetFile.name}.${bytesToHex(nonce)}.part")
        var committed = false

        try {
            val md = MessageDigest.getInstance("SHA-256")
            var received = 0L
            var lastEmitMs = 0L
            var lastEmitPct = -1

            FileOutputStream(partFile).use { fos ->
                val buf = ByteArray(IO_BUFFER_BYTES)
                while (true) {
                    if (cancelCheck.isCanceled()) {
                        throw DownloadCanceledException("UPDATE_CANCELED")
                    }
                    val n = input.read(buf)
                    if (n == -1) break
                    received += n
                    if (received > maxBytes) {
                        throw IOException("UPDATE_INSTALLER_TOO_LARGE")
                    }
                    md.update(buf, 0, n)
                    fos.write(buf, 0, n)

                    if (progressListener != null) {
                        val now = System.currentTimeMillis()
                        val pct = if (declaredTotalBytes > 0L) {
                            ((received * 100L) / declaredTotalBytes).toInt().coerceIn(0, 100)
                        } else {
                            0
                        }
                        if (now - lastEmitMs >= 120L || pct != lastEmitPct) {
                            lastEmitMs = now
                            lastEmitPct = pct
                            progressListener.onProgress(received, declaredTotalBytes, "downloading")
                        }
                    }
                }
                fos.fd.sync()
            }

            if (cancelCheck.isCanceled()) {
                throw DownloadCanceledException("UPDATE_CANCELED")
            }

            if (declaredTotalBytes > 0L && received != declaredTotalBytes) {
                throw IOException("UPDATE_INCOMPLETE_STREAM")
            }

            progressListener?.onProgress(received, declaredTotalBytes, "verifying")
            val actualDigest = md.digest()
            if (!MessageDigest.isEqual(actualDigest, expectedDigest)) {
                throw Sha256MismatchException("UPDATE_SHA256_MISMATCH")
            }

            if (targetFile.exists() && !targetFile.delete()) {
                throw IOException("UPDATE_TARGET_REPLACE_FAILED")
            }
            if (!partFile.renameTo(targetFile)) {
                throw IOException("UPDATE_COMMIT_RENAME_FAILED")
            }
            committed = true
            progressListener?.onProgress(received, received, "done")
            return VerifiedDownload(
                file = targetFile,
                bytes = received,
                sha256 = bytesToHex(actualDigest)
            )
        } finally {
            if (!committed && partFile.exists()) {
                partFile.delete()
            }
        }
    }

    @JvmStatic
    fun bytesToHex(bytes: ByteArray): String {
        val hexChars = CharArray(bytes.size * 2)
        val digits = "0123456789abcdef"
        for (i in bytes.indices) {
            val v = bytes[i].toInt() and 0xFF
            hexChars[i * 2] = digits[v ushr 4]
            hexChars[i * 2 + 1] = digits[v and 0x0F]
        }
        return String(hexChars)
    }

    @JvmStatic
    fun hexToBytes(hex: String): ByteArray {
        val clean = UpdateHostGuard.validateSha256Hex(hex)
        val out = ByteArray(32)
        for (i in 0 until 32) {
            val hi = Character.digit(clean[i * 2], 16)
            val lo = Character.digit(clean[i * 2 + 1], 16)
            out[i] = ((hi shl 4) or lo).toByte()
        }
        return out
    }
}
