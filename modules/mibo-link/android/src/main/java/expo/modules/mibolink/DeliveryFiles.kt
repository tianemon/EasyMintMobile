package expo.modules.mibolink

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import okhttp3.OkHttpClient

/** The picker returns one result for one outstanding request. */
internal class PendingSave<T : Any> {
  private val current = AtomicReference<T?>()
  val busy: Boolean get() = current.get() != null

  fun launch(value: T, open: () -> Unit): Boolean {
    if (!current.compareAndSet(null, value)) return false
    try {
      open()
      return true
    } catch (e: Exception) {
      current.compareAndSet(value, null)
      throw e
    }
  }

  fun take(): T? = current.getAndSet(null)
}

internal fun downloadClient(fingerprint: String, pinned: (String) -> OkHttpClient) =
  pinned(fingerprint).newBuilder()
    .followRedirects(false).followSslRedirects(false)
    .readTimeout(60, TimeUnit.SECONDS)
    .build()

/** The caller owns the input stream. Only a complete verified download may remain. */
internal fun storeDownload(input: InputStream, file: File, size: Double, sha256: String) {
  if (!size.isFinite() || size < 0 || size > 9_007_199_254_740_991.0 || size % 1.0 != 0.0 ||
    !sha256.matches(Regex("[0-9a-f]{64}"))) throw IOException("文件回执无效")
  val digest = MessageDigest.getInstance("SHA-256")
  var total = 0L
  try {
    file.outputStream().use { output ->
      val buffer = ByteArray(65536)
      while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        total += count
        if (total > size.toLong()) throw IOException("下载内容超过文件回执声明的大小")
        digest.update(buffer, 0, count)
        output.write(buffer, 0, count)
      }
      output.fd.sync()
    }
    val hash = digest.digest().joinToString("") { byte -> "%02x".format(byte) }
    if (total != size.toLong() || hash != sha256) throw IOException("文件下载不完整，请重试")
  } catch (e: Exception) {
    file.delete()
    throw e
  }
}
