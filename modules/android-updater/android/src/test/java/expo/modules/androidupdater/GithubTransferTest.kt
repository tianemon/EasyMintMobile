package expo.modules.androidupdater

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

class GithubTransferTest {
  private class Response(
    url: URL, private val status: Int, private val headers: Map<String, String>,
    private val body: InputStream = ByteArrayInputStream(byteArrayOf())
  ) : HttpURLConnection(url) {
    var expectedRange: String? = null
    override fun getResponseCode(): Int {
      if (expectedRange != null) {
        assertEquals(expectedRange, getRequestProperty("Range"))
        assertEquals("\"asset\"", getRequestProperty("If-Range"))
      }
      return status
    }
    override fun getHeaderField(name: String) = headers[name]
    override fun getInputStream() = body
    override fun getContentLengthLong() = headers["Content-Length"]?.toLong() ?: -1
    override fun disconnect() {}
    override fun usingProxy() = false
    override fun connect() {}
  }

  private val source = "https://github.com/tianemon/EasyMintMobile/releases/download/v0.4.4/EasyMint-v0.4.4.apk"

  @Test fun interruptedTransferReResolvesRedirectAndResumesAtExactOffset() {
    val file = File.createTempFile("update", ".part")
    try {
      val urls = mutableListOf<String>()
      var tag: String? = null
      var request = 0
      val transfer = GithubTransfer({ url ->
        urls.add(url.host + url.path)
        when (request++) {
          0 -> Response(url, 302, mapOf("Location" to "https://release-assets.githubusercontent.com/expired"))
          1 -> Response(url, 200, mapOf("ETag" to "\"asset\"", "Content-Length" to "6"), ByteArrayInputStream("abc".toByteArray()))
          2 -> Response(url, 302, mapOf("Location" to "https://release-assets.githubusercontent.com/fresh")).also {
            it.expectedRange = "bytes=3-"
          }
          else -> Response(url, 206, mapOf("ETag" to "\"asset\"", "Content-Range" to "bytes 3-5/6"), ByteArrayInputStream("def".toByteArray())).also { it.expectedRange = "bytes=3-" }
        }
      }, { true }, { })
      assertThrows(IOException::class.java) { transfer.download(source, file, 6, tag, { tag = it }) }
      assertEquals("abc",file.readText())
      transfer.download(source, file, 6, tag, { tag = it })
      assertEquals("abcdef",file.readText())
      assertEquals(urls[0],urls[2])
      assertTrue(urls.last().endsWith("/fresh"))
    } finally { file.delete() }
  }

  @Test fun fullResponseReplacesPartialAndInvalidRangePreservesIt() {
    val file = File.createTempFile("update", ".part")
    try {
      file.writeText("old")
      val incorrect = GithubTransfer({ url ->
        Response(url, 206, mapOf("Content-Range" to "bytes 2-4/6"), ByteArrayInputStream("bad".toByteArray()))
      }, {true}, {})
      assertThrows(DownloadResponseError::class.java) { incorrect.download(source, file, 6, null, {}) }
      assertEquals("old",file.readText())
      val full = GithubTransfer({ url ->
        Response(url, 200, mapOf("Content-Length" to "6"), ByteArrayInputStream("newapk".toByteArray()))
      }, {true}, {})
      full.download(source, file, 6, null, {})
      assertEquals("newapk",file.readText())
    } finally { file.delete() }
  }

  @Test fun rejectsNonGithubRedirectAndRetainsPartial() {
    val file = File.createTempFile("update", ".part")
    try {
      file.writeText("abc")
      val transfer = GithubTransfer({ url ->
        Response(url, 302, mapOf("Location" to "http://example.invalid/file"))
      }, {true}, {})
      assertThrows(DownloadResponseError::class.java) { transfer.download(source, file, 6, null, {}) }
      assertEquals("abc",file.readText())
    } finally { file.delete() }
  }
}
