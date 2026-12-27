package expo.modules.mibolink

import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DeliveryFilesTest {
  @get:Rule val temp = TemporaryFolder()
  private fun hash(bytes: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

  @Test fun aRejectedSecondPickerCannotStealTheFirstResult() {
    val pending = PendingSave<Any>()
    val first = Any()
    assertTrue(pending.launch(first) {})
    assertTrue(pending.busy)
    assertFalse(pending.launch(Any()) { fail("second picker opened") })
    assertSame(first, pending.take())
    assertFalse(pending.busy)
    assertNull(pending.take())
    assertThrows(IOException::class.java) { pending.launch(Any()) { throw IOException() } }
    assertTrue(pending.launch(Any()) {})
  }

  @Test fun usesTheSelectedPinnedClientWithoutRedirectsOrAWholeDownloadDeadline() {
    val base = OkHttpClient.Builder().connectTimeout(12, TimeUnit.SECONDS).build()
    val client = downloadClient("host-a") { id -> assertEquals("host-a", id); base }
    assertSame(base.connectionPool, client.connectionPool)
    assertFalse(client.followRedirects)
    assertFalse(client.followSslRedirects)
    assertEquals(60_000, client.readTimeoutMillis)
    assertEquals(0, client.callTimeoutMillis)
  }

  @Test fun streamsMultipleBuffersAndReturnsTheExactBytes() {
    val bytes = ByteArray(150_000) { it.toByte() }
    val file = File(temp.root, "result")
    val input = object : ByteArrayInputStream(bytes) {
      override fun read(b: ByteArray, off: Int, len: Int): Int {
        assertTrue("asked for the whole file", len < bytes.size)
        return super.read(b, off, len)
      }
    }
    storeDownload(input, file, bytes.size.toDouble(), hash(bytes))
    assertArrayEquals(bytes, file.readBytes())
  }

  @Test fun failedTransfersDoNotLeavePartialFiles() {
    val file = File(temp.root, "result")
    val bytes = "receipt".toByteArray()
    fun rejected(size: Double, digest: String, input: InputStream = bytes.inputStream()) {
      assertThrows(IOException::class.java) { storeDownload(input, file, size, digest) }
      assertFalse(file.exists())
    }
    rejected(3.0, hash(bytes))
    rejected(8.0, hash(bytes))
    rejected(7.0, hash(byteArrayOf()))
    rejected(7.2, hash(bytes))
    rejected(7.0, hash(bytes), object : InputStream() {
      override fun read(): Int = throw IOException("interrupted")
    })
  }
}
