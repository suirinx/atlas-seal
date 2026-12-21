package app.atlasseal.travel

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

class UpdateHostGuardAndClientTest {

    private fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return UpdateHttpClient.bytesToHex(digest)
    }

    @Test
    fun acceptsTrustedGitHubUpdateUrls() {
        assertEquals(
            "api.github.com",
            UpdateHostGuard.validateApiUrl(UpdateHostGuard.LATEST_RELEASE_API_URL).host
        )
        assertEquals(
            "github.com",
            UpdateHostGuard.validateReleasePageUrl(
                "https://github.com/suirinx/atlas-seal/releases/tag/v1.0.1"
            ).host
        )
        assertEquals(
            "github.com",
            UpdateHostGuard.validateInitialDownloadUrl(
                "https://github.com/suirinx/atlas-seal/releases/download/v1.0.1/AtlasSeal-1.0.1-release.apk"
            ).host
        )
        assertEquals(
            "github.com",
            UpdateHostGuard.validateDownloadUrl(
                "https://github.com/suirinx/atlas-seal/releases/download/v1.0.1/AtlasSeal-1.0.1-release.apk"
            ).host
        )
        assertEquals(
            "objects.githubusercontent.com",
            UpdateHostGuard.validateDownloadUrl(
                "https://objects.githubusercontent.com/github-production-release-asset/123?sig=ok"
            ).host
        )
        assertEquals(
            "release-assets.githubusercontent.com",
            UpdateHostGuard.validateDownloadUrl(
                "https://release-assets.githubusercontent.com/github-production-release-asset/456"
            ).host
        )
        assertEquals("AtlasSeal-1.0.1-release.apk", UpdateHostGuard.validateApkFilename("AtlasSeal-1.0.1-release.apk"))
    }

    @Test
    fun rejectsCleartextUntrustedHostsAndTraversal() {
        val badApi = listOf(
            "http://api.github.com/repos/suirinx/atlas-seal/releases/latest",
            "https://api.github.com/repos/other/repo/releases/latest",
            "https://evil.com/repos/suirinx/atlas-seal/releases/latest",
            "https://user:pass@api.github.com/repos/suirinx/atlas-seal/releases/latest"
        )
        for (url in badApi) {
            assertThrows(UpdateHostGuard.UpdateUrlRejectedException::class.java) {
                UpdateHostGuard.validateApiUrl(url)
            }
        }

        val badDownload = listOf(
            "http://objects.githubusercontent.com/asset.apk",
            "https://evil.example.com/AtlasSeal-1.0.1-release.apk",
            "https://github.com/other/repo/releases/download/v1.0.1/AtlasSeal-1.0.1-release.apk",
            "https://github.com/suirinx/atlas-seal/releases/download/../evil.apk",
            "https://github.com/suirinx/atlas-seal/releases/download/v1/%2e%2e%2f%2e%2e%2fother/evil.apk",
            "https://@github.com/suirinx/atlas-seal/releases/download/v1/AtlasSeal-1.0.1-release.apk",
            "https://127.0.0.1/AtlasSeal-1.0.1-release.apk",
            "https://objects.githubusercontent.com:8443/asset.apk"
        )
        for (url in badDownload) {
            assertThrows(UpdateHostGuard.UpdateUrlRejectedException::class.java) {
                UpdateHostGuard.validateDownloadUrl(url)
            }
        }
        // Direct CDN URLs must be rejected on initial download requests (only allowed after redirect)
        assertThrows(UpdateHostGuard.UpdateUrlRejectedException::class.java) {
            UpdateHostGuard.validateInitialDownloadUrl(
                "https://objects.githubusercontent.com/github-production-release-asset/123?sig=ok"
            )
        }

        val badRelease = listOf(
            "http://github.com/suirinx/atlas-seal/releases",
            "https://github.com/other/repo/releases",
            "https://@github.com/suirinx/atlas-seal/releases",
            "https://github.com/suirinx/atlas-seal/releases/%2e%2e%2fother",
            "https://evil.com/suirinx/atlas-seal/releases"
        )
        for (url in badRelease) {
            assertThrows(UpdateHostGuard.UpdateUrlRejectedException::class.java) {
                UpdateHostGuard.validateReleasePageUrl(url)
            }
        }

        for (badName in listOf("../evil.apk", "AtlasSeal-1.0.1.exe", "other.apk", "")) {
            assertThrows(UpdateHostGuard.UpdateUrlRejectedException::class.java) {
                UpdateHostGuard.validateApkFilename(badName)
            }
        }
    }

    @Test
    fun streamsVerifiesAndCommitsMatchingSha256File() {
        val tmpDir = Files.createTempDirectory("atlas-update-ok-").toFile()
        try {
            val payload = "ATLASSEAL-VERIFIED-APK-STREAM-PAYLOAD".toByteArray(StandardCharsets.UTF_8)
            val expectedSha = sha256Hex(payload)
            val target = File(tmpDir, "AtlasSeal-1.0.1-release.apk")
            val phases = mutableListOf<String>()

            val result = UpdateHttpClient.streamAndVerifyToFile(
                input = ByteArrayInputStream(payload),
                targetFile = target,
                expectedSha256Hex = expectedSha,
                declaredTotalBytes = payload.size.toLong(),
                maxBytes = 1024L * 1024L,
                cancelCheck = { false },
                progressListener = { _, _, phase -> phases.add(phase) }
            )

            assertTrue(target.isFile)
            assertEquals(payload.size.toLong(), result.bytes)
            assertEquals(expectedSha, result.sha256)
            assertTrue(phases.contains("verifying"))
            assertTrue(phases.contains("done"))
            assertEquals(listOf("AtlasSeal-1.0.1-release.apk"), tmpDir.list()?.toList())
        } finally {
            tmpDir.deleteRecursively()
        }
    }

    @Test
    fun deletesTempPartOnSha256MismatchOversizeOrCancel() {
        val tmpDir = Files.createTempDirectory("atlas-update-fail-").toFile()
        try {
            val payload = "TAMPERED-APK-BYTES".toByteArray(StandardCharsets.UTF_8)
            val wrongSha = "0".repeat(64)
            val target = File(tmpDir, "AtlasSeal-1.0.1-release.apk")

            // 1. SHA-256 mismatch
            assertThrows(UpdateHttpClient.Sha256MismatchException::class.java) {
                UpdateHttpClient.streamAndVerifyToFile(
                    input = ByteArrayInputStream(payload),
                    targetFile = target,
                    expectedSha256Hex = wrongSha,
                    declaredTotalBytes = payload.size.toLong(),
                    maxBytes = 1024L,
                    cancelCheck = { false },
                    progressListener = null
                )
            }
            assertFalse(target.exists())
            assertTrue(tmpDir.list()?.isEmpty() == true)

            // 2. Oversize cap rejection
            val realSha = sha256Hex(payload)
            assertThrows(IOException::class.java) {
                UpdateHttpClient.streamAndVerifyToFile(
                    input = ByteArrayInputStream(payload),
                    targetFile = target,
                    expectedSha256Hex = realSha,
                    declaredTotalBytes = payload.size.toLong(),
                    maxBytes = 4L,
                    cancelCheck = { false },
                    progressListener = null
                )
            }
            assertFalse(target.exists())
            assertTrue(tmpDir.list()?.isEmpty() == true)

            // 3. Cancellation cleanup
            val canceled = AtomicBoolean(true)
            assertThrows(UpdateHttpClient.DownloadCanceledException::class.java) {
                UpdateHttpClient.streamAndVerifyToFile(
                    input = ByteArrayInputStream(payload),
                    targetFile = target,
                    expectedSha256Hex = realSha,
                    declaredTotalBytes = payload.size.toLong(),
                    maxBytes = 1024L,
                    cancelCheck = { canceled.get() },
                    progressListener = null
                )
            }
            // 4. Truncated stream raises UPDATE_INCOMPLETE_STREAM (never misclassified as SHA-256 tamper)
            val incompleteEx = assertThrows(IOException::class.java) {
                UpdateHttpClient.streamAndVerifyToFile(
                    input = ByteArrayInputStream(payload),
                    targetFile = target,
                    expectedSha256Hex = realSha,
                    declaredTotalBytes = payload.size.toLong() + 100L,
                    maxBytes = 1024L,
                    cancelCheck = { false },
                    progressListener = null
                )
            }
            assertEquals("UPDATE_INCOMPLETE_STREAM", incompleteEx.message)
            assertFalse(target.exists())
            assertTrue(tmpDir.list()?.isEmpty() == true)
        } finally {
            tmpDir.deleteRecursively()
        }
    }
}
