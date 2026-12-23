package expo.modules.androidupdater

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CancellationException

internal class DownloadResponseError(message: String, val retry: Boolean = false, val retryAfter: Long = 0) :
  IOException(message)

/** Each attempt starts at an official asset URL; signed CDN redirects are never persisted.
 * Range and If-Range let an interrupted transfer resume against the freshly resolved asset. */
internal class GithubTransfer(
  private val open: (URL) -> HttpURLConnection,
  private val active: () -> Boolean,
  private val onConnection: (HttpURLConnection?) -> Unit,
) {
  private fun checkActive() {
    if (!active()) throw CancellationException("Download cancelled")
  }

  private fun allowed(url: URL): Boolean = url.protocol == "https" &&
    (url.host == "github.com" || url.host == "api.github.com" ||
      url.host.endsWith(".githubusercontent.com"))

  fun download(source: String, file: File, size: Long, etag: String?, saveTag: (String?) -> Unit, progress: () -> Unit = {}) {
    var url = URL(source)
    val offset = file.length()
    if (offset == size) return
    if (offset > size) throw DownloadResponseError("安装包大小异常，请重新下载")
    // HTTP redirections have a bounded chain and only GitHub's HTTPS endpoints are accepted.
    repeat(9) {
      checkActive()
      if (!allowed(url)) throw DownloadResponseError("GitHub 返回了无效的下载地址")
      val connection = open(url)
      onConnection(connection)
      try {
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 15_000
        connection.readTimeout = 20_000
        connection.setRequestProperty("Accept", "application/octet-stream")
        connection.setRequestProperty("Accept-Encoding", "identity")
        connection.setRequestProperty("User-Agent", "EasyMint-Android")
        if (offset > 0) {
          connection.setRequestProperty("Range", "bytes=$offset-")
          if (!etag.isNullOrBlank() && !etag.startsWith("W/")) connection.setRequestProperty("If-Range", etag)
        }
        val status = connection.responseCode
        if (status in listOf(301, 302, 303, 307, 308)) {
          val location = connection.getHeaderField("Location") ?: throw DownloadResponseError("GitHub 下载跳转缺少地址")
          url = URL(url, location)
          return@repeat
        }
        if (status != 200 && status != 206) {
          val seconds = connection.getHeaderField("Retry-After")?.toLongOrNull() ?: 0
          throw DownloadResponseError("GitHub 下载返回 HTTP $status",
            status == 408 || status == 429 || status >= 500, seconds.coerceIn(0, 3600) * 1000)
        }
        if (connection.contentType?.contains("json", ignoreCase = true) == true ||
          connection.contentType?.contains("text/html", ignoreCase = true) == true) {
          throw DownloadResponseError("GitHub 未返回 APK 文件")
        }
        val receivedTag = connection.getHeaderField("ETag")
        val start = if (status == 206) {
          val range = Regex("bytes ([0-9]+)-([0-9]+)/([0-9]+)")
            .matchEntire(connection.getHeaderField("Content-Range").orEmpty())
            ?: throw DownloadResponseError("GitHub 返回了无效的续传范围")
          val first = range.groupValues[1].toLongOrNull()
          val last = range.groupValues[2].toLongOrNull()
          val total = range.groupValues[3].toLongOrNull()
          if (first != offset || last == null || total != size || last < offset || last >= size) {
            throw DownloadResponseError("安装包续传范围不匹配")
          }
          if (offset > 0 && etag != null && receivedTag != null && receivedTag != etag) {
            // The object changed; restart rather than joining bytes of two releases.
            RandomAccessFile(file, "rw").use { it.setLength(0) }
            saveTag(null)
            throw DownloadResponseError("下载地址已更新，正在重新下载", retry = true)
          }
          offset
        } else {
          // A server may ignore Range, or If-Range may detect a new object. A full response
          // replaces the partial file and is verified over its entire contents at the end.
          val length = connection.contentLengthLong
          if (length >= 0 && length != size) throw DownloadResponseError("GitHub 返回的安装包大小不匹配")
          0L
        }
        checkActive()
        RandomAccessFile(file, "rw").use { output ->
          output.setLength(start)
          output.seek(start)
          saveTag(receivedTag)
          var count = start
          connection.inputStream.buffered().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
              checkActive()
              val length = input.read(buffer)
              if (length < 0) break
              checkActive()
              if (count + length > size) throw DownloadResponseError("下载数据超过安装包大小")
              output.write(buffer, 0, length)
              count += length
              progress()
            }
          }
          output.fd.sync()
        }
        if (file.length() != size) throw IOException("下载中断，保留已接收的数据")
        return
      } finally {
        connection.disconnect()
        onConnection(null)
      }
    }
    throw DownloadResponseError("GitHub 下载重定向次数过多")
  }
}
