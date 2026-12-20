package app.atlasseal.travel

import java.net.InetAddress
import java.net.URI
import java.net.URISyntaxException

/**
 * Enforces strict RFC1918 private LAN & loopback IPv4 addressing for same-Wi-Fi sync.
 *
 * Allowed hosts (HTTP only):
 * - 10.0.0.0/8
 * - 172.16.0.0/12
 * - 192.168.0.0/16
 * - 127.0.0.0/8 and literal "localhost" (resolved directly to 127.0.0.1 without DNS)
 *
 * Rejects public IPs, arbitrary DNS hostnames (prevents DNS rebinding), IPv6 literals,
 * link-local/cloud metadata (169.254.x.x), userinfo credentials, and control characters.
 */
object LanHostGuard {

    class LanHostRejectedException(message: String) : IllegalArgumentException(message)

    data class ValidatedTarget(
        val hostHeader: String,
        val address: InetAddress,
        val port: Int,
        val requestTarget: String
    )

    private val ALLOWED_METHODS = setOf("GET", "POST", "PUT", "HEAD")

    @JvmStatic
    fun validateMethod(method: String?): String {
        val normalized = (method ?: "GET").trim().uppercase()
        if (normalized !in ALLOWED_METHODS) {
            throw LanHostRejectedException("Unsupported LAN HTTP method: $normalized")
        }
        return normalized
    }

    @JvmStatic
    fun validateHeaderEntry(name: String, value: String) {
        if (name.isEmpty() || containsControlOrCrLf(name) || name.contains(':')) {
            throw LanHostRejectedException("Invalid HTTP header name")
        }
        if (containsControlOrCrLf(value)) {
            throw LanHostRejectedException("Invalid HTTP header value for $name")
        }
    }

    @JvmStatic
    fun parseAndValidate(rawUrl: String?): ValidatedTarget {
        if (rawUrl.isNullOrBlank()) {
            throw LanHostRejectedException("LAN URL is required")
        }
        val uri = try {
            URI(rawUrl.trim())
        } catch (ex: URISyntaxException) {
            throw LanHostRejectedException("Malformed LAN URL: ${ex.message}")
        }

        val scheme = uri.scheme?.lowercase()
        if (scheme != "http") {
            throw LanHostRejectedException("LAN transfer only permits http:// URLs")
        }
        if (!uri.rawUserInfo.isNullOrEmpty()) {
            throw LanHostRejectedException("Userinfo credentials in LAN URL are not permitted")
        }

        val host = uri.host?.lowercase()
            ?: throw LanHostRejectedException("Missing host in LAN URL")

        val port = if (uri.port == -1) 80 else uri.port
        if (port !in 1..65535) {
            throw LanHostRejectedException("Invalid port in LAN URL: $port")
        }

        val ipv4Bytes = parseAllowedPrivateIpv4(host)
            ?: throw LanHostRejectedException("Host '$host' is outside allowed RFC1918/loopback LAN ranges")

        val rawPath = uri.rawPath?.takeIf { it.isNotEmpty() } ?: "/"
        if (!rawPath.startsWith("/") || containsControlOrCrLf(rawPath)) {
            throw LanHostRejectedException("Invalid LAN request path")
        }
        val rawQuery = uri.rawQuery
        if (rawQuery != null && containsControlOrCrLf(rawQuery)) {
            throw LanHostRejectedException("Invalid LAN query string")
        }

        val target = if (rawQuery != null) "$rawPath?$rawQuery" else rawPath
        val hostHeader = if (port == 80) host else "$host:$port"
        val address = InetAddress.getByAddress(host, ipv4Bytes)

        return ValidatedTarget(
            hostHeader = hostHeader,
            address = address,
            port = port,
            requestTarget = target
        )
    }

    @JvmStatic
    fun parseAllowedPrivateIpv4(host: String): ByteArray? {
        if (host == "localhost") {
            return byteArrayOf(127, 0, 0, 1)
        }
        val parts = host.split('.')
        if (parts.size != 4) return null
        val octets = IntArray(4)
        for (i in 0..3) {
            val part = parts[i]
            if (part.isEmpty() || part.length > 3) return null
            if (part.length > 1 && part[0] == '0') return null // reject octal ambiguity
            if (!part.all { it in '0'..'9' }) return null
            val v = part.toInt()
            if (v !in 0..255) return null
            octets[i] = v
        }

        val a = octets[0]
        val b = octets[1]
        val allowed =
            a == 10 || // 10.0.0.0/8
                (a == 172 && b in 16..31) || // 172.16.0.0/12
                (a == 192 && b == 168) || // 192.168.0.0/16
                a == 127 // 127.0.0.0/8 loopback

        if (!allowed) return null
        return byteArrayOf(
            octets[0].toByte(),
            octets[1].toByte(),
            octets[2].toByte(),
            octets[3].toByte()
        )
    }

    private fun containsControlOrCrLf(s: String): Boolean {
        for (ch in s) {
            val code = ch.code
            if (code == 0x0D || code == 0x0A || code < 0x20 || code == 0x7F) {
                return true
            }
        }
        return false
    }
}
