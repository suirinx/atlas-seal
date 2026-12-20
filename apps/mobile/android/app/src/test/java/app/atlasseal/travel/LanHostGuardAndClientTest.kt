package app.atlasseal.travel

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.BufferedReader
import java.io.EOFException
import java.io.IOException
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors

class LanHostGuardAndClientTest {

    @Test
    fun acceptsRfc1918AndLoopbackTargets() {
        val allowed = listOf(
            "http://10.0.0.1:45678/pull?v=1",
            "http://10.255.255.254:8080/push",
            "http://172.16.0.1:9000/status",
            "http://172.31.255.254:9000/status",
            "http://192.168.0.1:51234/sync",
            "http://192.168.1.42/sync",
            "http://127.0.0.1:8765/health",
            "http://localhost:8765/health"
        )
        for (url in allowed) {
            val target = LanHostGuard.parseAndValidate(url)
            assertNotNull(target.address)
        }
    }

    @Test
    fun rejectsPublicHostsDomainsAndUnsafeUrls() {
        val rejected = listOf(
            "https://192.168.1.10:8443/pull",
            "http://8.8.8.8:80/pull",
            "http://1.1.1.1:80/pull",
            "http://172.15.255.254:80/pull",
            "http://172.32.0.1:80/pull",
            "http://192.169.1.1:80/pull",
            "http://169.254.169.254/latest/meta-data/",
            "http://example.com:8080/pull",
            "http://192.168.1.1@8.8.8.8/pull",
            "http://012.0.0.1:8080/pull",
            "http://[::1]:8080/pull",
            "file:///etc/hosts"
        )
        for (url in rejected) {
            assertThrows(
                "Expected rejection for $url",
                LanHostGuard.LanHostRejectedException::class.java
            ) {
                LanHostGuard.parseAndValidate(url)
            }
        }
    }

    @Test
    fun rejectsHeaderInjectionAndUnsupportedMethods() {
        assertThrows(LanHostGuard.LanHostRejectedException::class.java) {
            LanHostGuard.validateHeaderEntry("X-Token", "abc\r\nEvil: 1")
        }
        assertThrows(LanHostGuard.LanHostRejectedException::class.java) {
            LanHostGuard.validateMethod("CONNECT")
        }
        assertNull(LanHostGuard.parseAllowedPrivateIpv4("100.64.0.1"))
    }

    @Test
    fun executesContentLengthPostAndChunkedGetOverLoopback() {
        val pool = Executors.newSingleThreadExecutor()
        val payload = byteArrayOf(0x50, 0x4B, 0x03, 0x04, 0x00, 0x7F, -1, 0x42)

        ServerSocket(0, 5, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))).use { server ->
            val port = server.localPort

            // 1. POST with binary payload + Content-Length response
            val postServer = pool.submit {
                server.accept().use { client ->
                    val input = client.getInputStream()
                    val headerBuf = StringBuilder()
                    while (!headerBuf.endsWith("\r\n\r\n")) {
                        val b = input.read()
                        if (b == -1) break
                        headerBuf.append(b.toChar())
                    }
                    val reqHeaders = headerBuf.toString()
                    val lenLine = reqHeaders.lines().first { it.lowercase().startsWith("content-length:") }
                    val contentLength = lenLine.substringAfter(':').trim().toInt()
                    val received = ByteArray(contentLength)
                    var off = 0
                    while (off < contentLength) {
                        val r = input.read(received, off, contentLength - off)
                        if (r == -1) break
                        off += r
                    }
                    val respHeaders = "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: ${received.size}\r\nConnection: close\r\n\r\n"
                    client.getOutputStream().write(respHeaders.toByteArray(StandardCharsets.ISO_8859_1))
                    client.getOutputStream().write(received)
                    client.getOutputStream().flush()
                }
            }

            val postResp = LanHttpClient.execute(
                url = "http://127.0.0.1:$port/push?v=1",
                method = "POST",
                headers = mapOf("x-atlasseal-token" to "deadbeef"),
                body = payload,
                timeoutMs = 5_000
            )
            postServer.get()
            assertEquals(200, postResp.status)
            assertEquals("application/octet-stream", postResp.headers["content-type"])
            assertArrayEquals(payload, postResp.body)

            // 2. GET with Transfer-Encoding: chunked
            val chunkedServer = pool.submit {
                server.accept().use { client ->
                    val reader = BufferedReader(InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1))
                    while (true) {
                        val line = reader.readLine()
                        if (line.isNullOrEmpty()) break
                    }
                    val resp = "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n" +
                        "5\r\nAtlas\r\n4\r\nSeal\r\n0\r\n\r\n"
                    client.getOutputStream().write(resp.toByteArray(StandardCharsets.ISO_8859_1))
                    client.getOutputStream().flush()
                }
            }

            val getResp = LanHttpClient.execute(
                url = "http://localhost:$port/pull",
                method = "GET",
                headers = emptyMap(),
                body = ByteArray(0),
                timeoutMs = 5_000
            )
            chunkedServer.get()
            assertEquals(200, getResp.status)
            assertEquals("AtlasSeal", String(getResp.body, StandardCharsets.UTF_8))
        }
        pool.shutdownNow()
    }

    @Test
    fun rejectsForgedOversizedContentLengthWithoutOom() {
        val pool = Executors.newSingleThreadExecutor()
        try {
            ServerSocket(0, 5, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))).use { server ->
                val port = server.localPort
                val mockServer = pool.submit {
                    server.accept().use { client ->
                        val reader = BufferedReader(InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1))
                        while (true) {
                            val line = reader.readLine()
                            if (line.isNullOrEmpty()) break
                        }
                        // Claim full 256 MiB Content-Length then close after 5 bytes.
                        val resp = "HTTP/1.1 200 OK\r\nContent-Length: ${LanHttpClient.MAX_RESPONSE_BYTES}\r\nConnection: close\r\n\r\nshort"
                        client.getOutputStream().write(resp.toByteArray(StandardCharsets.ISO_8859_1))
                        client.getOutputStream().flush()
                    }
                }

                assertThrows(EOFException::class.java) {
                    LanHttpClient.execute(
                        url = "http://127.0.0.1:$port/pull",
                        method = "GET",
                        headers = mapOf("x-atlasseal-token" to "deadbeef"),
                        body = ByteArray(0),
                        timeoutMs = 5_000
                    )
                }
                mockServer.get()
            }
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun rejectsChunkedResponseWithExcessiveTrailers() {
        val pool = Executors.newSingleThreadExecutor()
        try {
            ServerSocket(0, 5, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))).use { server ->
                val port = server.localPort
                val mockServer = pool.submit {
                    server.accept().use { client ->
                        val reader = BufferedReader(InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1))
                        while (true) {
                            val line = reader.readLine()
                            if (line.isNullOrEmpty()) break
                        }
                        val sb = StringBuilder()
                        sb.append("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n")
                        sb.append("5\r\nAtlas\r\n0\r\n")
                        for (i in 1..135) {
                            sb.append("X-Trailer-").append(i).append(": v\r\n")
                        }
                        sb.append("\r\n")
                        client.getOutputStream().write(sb.toString().toByteArray(StandardCharsets.ISO_8859_1))
                        client.getOutputStream().flush()
                    }
                }

                val ex = assertThrows(IOException::class.java) {
                    LanHttpClient.execute(
                        url = "http://127.0.0.1:$port/pull",
                        method = "GET",
                        headers = mapOf("x-atlasseal-token" to "deadbeef"),
                        body = ByteArray(0),
                        timeoutMs = 5_000
                    )
                }
                assertTrue(
                    "Expected trailer header limit error, got: ${ex.message}",
                    ex.message?.contains("trailer", ignoreCase = true) == true
                )
                mockServer.get()
            }
        } finally {
            pool.shutdownNow()
        }
    }
}
