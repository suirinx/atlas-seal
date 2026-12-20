package app.atlasseal.travel

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.util.LinkedHashMap

/**
 * Minimal RFC 9110 HTTP/1.1 client strictly scoped to RFC1918/loopback targets validated
 * by [LanHostGuard]. Connects directly to raw IPv4 bytes without DNS lookups, never follows
 * redirects, and enforces a 256 MiB response cap so Android's global HTTPS-only
 * NetworkSecurityConfig remains intact for all other app traffic.
 */
object LanHttpClient {

    const val DEFAULT_TIMEOUT_MS = 60_000
    const val MAX_TIMEOUT_MS = 300_000
    const val CONNECT_TIMEOUT_MS = 10_000
    const val MAX_RESPONSE_BYTES = 256 * 1024 * 1024 // 256 MiB
    private const val MAX_HEADER_LINE_BYTES = 16 * 1024
    private const val MAX_HEADER_COUNT = 128
    private const val READ_CHUNK_BYTES = 64 * 1024

    data class LanHttpResponse(
        val status: Int,
        val headers: Map<String, String>,
        val body: ByteArray
    )

    @JvmStatic
    @Throws(IOException::class)
    fun execute(
        url: String,
        method: String,
        headers: Map<String, String>,
        body: ByteArray,
        timeoutMs: Int = DEFAULT_TIMEOUT_MS
    ): LanHttpResponse {
        val target = LanHostGuard.parseAndValidate(url)
        val normalizedMethod = LanHostGuard.validateMethod(method)
        val effectiveTimeout = timeoutMs.coerceIn(1_000, MAX_TIMEOUT_MS)

        val sanitizedHeaders = LinkedHashMap<String, String>()
        for ((k, v) in headers) {
            val trimmedKey = k.trim()
            LanHostGuard.validateHeaderEntry(trimmedKey, v)
            val lower = trimmedKey.lowercase()
            if (lower != "host" && lower != "content-length" && lower != "connection" && lower != "transfer-encoding") {
                sanitizedHeaders[trimmedKey] = v
            }
        }

        Socket().use { socket ->
            socket.connect(
                InetSocketAddress(target.address, target.port),
                minOf(CONNECT_TIMEOUT_MS, effectiveTimeout)
            )
            socket.soTimeout = effectiveTimeout

            val out = BufferedOutputStream(socket.getOutputStream())
            val reqHead = StringBuilder()
            reqHead.append(normalizedMethod).append(' ')
                .append(target.requestTarget).append(" HTTP/1.1\r\n")
            reqHead.append("Host: ").append(target.hostHeader).append("\r\n")
            reqHead.append("Connection: close\r\n")
            for ((k, v) in sanitizedHeaders) {
                reqHead.append(k).append(": ").append(v).append("\r\n")
            }
            if (body.isNotEmpty() || normalizedMethod == "POST" || normalizedMethod == "PUT") {
                reqHead.append("Content-Length: ").append(body.size).append("\r\n")
            }
            reqHead.append("\r\n")

            out.write(reqHead.toString().toByteArray(StandardCharsets.ISO_8859_1))
            if (body.isNotEmpty()) {
                out.write(body)
            }
            out.flush()

            val input = BufferedInputStream(socket.getInputStream())
            val statusLine = readAsciiLine(input)
                ?: throw IOException("Empty HTTP response from LAN peer")
            val statusCode = parseStatusCode(statusLine)

            val responseHeaders = LinkedHashMap<String, String>()
            var headerCount = 0
            while (true) {
                val line = readAsciiLine(input) ?: break
                if (line.isEmpty()) break
                headerCount += 1
                if (headerCount > MAX_HEADER_COUNT) {
                    throw IOException("Too many HTTP response headers from LAN peer")
                }
                val colon = line.indexOf(':')
                if (colon > 0) {
                    val name = line.substring(0, colon).trim().lowercase()
                    val value = line.substring(colon + 1).trim()
                    val existing = responseHeaders[name]
                    responseHeaders[name] = if (existing == null) value else "$existing, $value"
                }
            }

            val responseBody = when {
                normalizedMethod == "HEAD" || statusCode == 204 || statusCode == 304 -> ByteArray(0)
                responseHeaders["transfer-encoding"]?.lowercase()?.contains("chunked") == true ->
                    readChunkedBody(input)
                responseHeaders.containsKey("content-length") -> {
                    val len = responseHeaders["content-length"]!!.toLongOrNull()
                        ?: throw IOException("Invalid Content-Length header")
                    if (len < 0 || len > MAX_RESPONSE_BYTES) {
                        throw IOException("LAN response exceeds 256 MiB limit ($len bytes)")
                    }
                    readFixedLength(input, len.toInt())
                }
                else -> readUntilEof(input)
            }

            return LanHttpResponse(
                status = statusCode,
                headers = responseHeaders,
                body = responseBody
            )
        }
    }

    private fun parseStatusCode(statusLine: String): Int {
        val parts = statusLine.split(' ')
        if (parts.size < 2 || !parts[0].startsWith("HTTP/")) {
            throw IOException("Malformed HTTP status line: $statusLine")
        }
        return parts[1].toIntOrNull()
            ?: throw IOException("Invalid HTTP status code: $statusLine")
    }

    private fun readAsciiLine(input: InputStream): String? {
        val buf = ByteArrayOutputStream(128)
        var sawAny = false
        while (true) {
            val b = input.read()
            if (b == -1) {
                return if (sawAny) buf.toString(StandardCharsets.ISO_8859_1.name()) else null
            }
            sawAny = true
            if (b == '\n'.code) {
                val bytes = buf.toByteArray()
                val len = if (bytes.isNotEmpty() && bytes[bytes.size - 1] == '\r'.code.toByte()) {
                    bytes.size - 1
                } else {
                    bytes.size
                }
                return String(bytes, 0, len, StandardCharsets.ISO_8859_1)
            }
            if (buf.size() >= MAX_HEADER_LINE_BYTES) {
                throw IOException("HTTP header line too long")
            }
            buf.write(b)
        }
    }

    private fun readFixedLength(input: InputStream, length: Int): ByteArray {
        if (length <= 0) return ByteArray(0)
        val chunkBufSize = minOf(length, READ_CHUNK_BYTES)
        val out = ByteArrayOutputStream(chunkBufSize)
        val buf = ByteArray(chunkBufSize)
        var remaining = length
        while (remaining > 0) {
            val read = input.read(buf, 0, minOf(buf.size, remaining))
            if (read == -1) {
                throw EOFException("Unexpected EOF reading LAN response body (${length - remaining}/$length)")
            }
            out.write(buf, 0, read)
            remaining -= read
        }
        return out.toByteArray()
    }

    private fun readChunkedBody(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        var total = 0L
        while (true) {
            val sizeLine = readAsciiLine(input)
                ?: throw EOFException("Unexpected EOF in chunked LAN response")
            val semi = sizeLine.indexOf(';')
            val hexPart = (if (semi >= 0) sizeLine.substring(0, semi) else sizeLine).trim()
            val chunkSize = hexPart.toIntOrNull(16)
                ?: throw IOException("Invalid chunk size: $hexPart")
            if (chunkSize < 0) {
                throw IOException("Negative chunk size")
            }
            if (chunkSize == 0) {
                // Consume trailing headers until empty line with strict header count cap
                var trailerCount = 0
                while (true) {
                    val trailer = readAsciiLine(input) ?: break
                    if (trailer.isEmpty()) break
                    trailerCount += 1
                    if (trailerCount > MAX_HEADER_COUNT) {
                        throw IOException("Too many HTTP trailer headers from LAN peer")
                    }
                }
                break
            }
            if (chunkSize > MAX_RESPONSE_BYTES || total > MAX_RESPONSE_BYTES - chunkSize) {
                throw IOException("Chunked LAN response exceeds 256 MiB limit")
            }
            total += chunkSize
            val chunk = readFixedLength(input, chunkSize)
            out.write(chunk)
            // Consume CRLF after chunk payload
            readAsciiLine(input)
        }
        return out.toByteArray()
    }

    private fun readUntilEof(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0L
        while (true) {
            val n = input.read(buf)
            if (n == -1) break
            total += n
            if (total > MAX_RESPONSE_BYTES) {
                throw IOException("LAN response exceeds 256 MiB limit")
            }
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }
}
