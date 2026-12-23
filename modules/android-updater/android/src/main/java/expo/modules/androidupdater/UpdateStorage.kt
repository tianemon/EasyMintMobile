package expo.modules.androidupdater

import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

internal data class UpdateRecord(
  val id: String,
  val version: String,
  val url: String,
  val size: Long,
  val sha256: String,
  val assetId: String,
  val wifiOnly: Boolean,
  val phase: String = "waiting",
  val message: String? = null,
  val etag: String? = null,
) {
  fun json() = JSONObject().put("id", id).put("version", version).put("url", url).put("size", size)
    .put("sha256", sha256).put("assetId", assetId).put("wifiOnly", wifiOnly)
    .put("phase", phase).put("message", message).put("etag", etag)
  fun state(bytes: Long) = mapOf(
    "version" to version, "url" to url, "size" to size, "sha256" to sha256,
    "assetId" to assetId, "wifiOnly" to wifiOnly, "phase" to phase, "bytes" to bytes, "message" to message
  )
  val active get() = phase == "waiting" || phase == "downloading" || phase == "verifying"
}

/** This directory contains transient release packages, independent of all chat and pairing data. */
internal class UpdateStorage(private val context: Context) {
  companion object { val lock = Any(); const val NOTIFICATION_ID = 26461 }
  private val prefs = context.getSharedPreferences("android-updates", Context.MODE_PRIVATE)
  private val directory = File(context.filesDir, "app-update")
  fun partial(id: String) = File(directory, "$id.partial")
  fun apk(id: String) = File(directory, "$id.apk")
  fun prepare() = directory.mkdirs()
  fun autoDownload() = prefs.getBoolean("autoDownload", false)
  fun setAutoDownload(enabled: Boolean) {
    check(prefs.edit().putBoolean("autoDownload", enabled).commit()) { "无法保存更新设置" }
  }

  fun read(): UpdateRecord? {
    val raw = prefs.getString("download", null) ?: return null
    val j = JSONObject(raw)
    val id = j.getString("id")
    check(Regex("[0-9a-f-]{36}").matches(id))
    fun optional(key: String) = if (j.isNull(key)) null else j.optString(key)
    return UpdateRecord(id, j.getString("version"), j.getString("url"), j.getLong("size"),
      j.getString("sha256"), j.optString("assetId"), j.getBoolean("wifiOnly"), j.getString("phase"),
      optional("message"), optional("etag"))
  }

  fun save(update: UpdateRecord) {
    check(prefs.edit().putString("download", update.json().toString()).commit()) { "无法保存下载记录" }
  }

  fun update(id: String, change: (UpdateRecord) -> UpdateRecord) = synchronized(lock) {
    val previous = read()
    if (previous?.id == id && previous.active) save(change(previous))
  }

  fun isCurrent(id: String) = synchronized(lock) { read()?.id == id }

  fun clear() {
    val record = read()
    (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIFICATION_ID)
    check(prefs.edit().remove("download").commit()) { "无法清除下载记录" }
    if (record != null) {
      partial(record.id).delete()
      apk(record.id).delete()
    }
  }

  fun snapshot(): Map<String, Any?> {
    val update = read()
    if (update != null && !newer(update.version)) {
      clear()
      return mapOf("autoDownload" to autoDownload(), "download" to null)
    }
    if (update?.phase == "ready" && (!apk(update.id).isFile || apk(update.id).length() != update.size)) {
      save(update.copy(phase = "failed", message = "安装包已被清理，请重新下载"))
    }
    val current = read()
    return mapOf("autoDownload" to autoDownload(), "download" to current?.state(
      if (current.phase == "ready" || current.phase == "verifying") current.size else partial(current.id).length()
    ))
  }

  private fun versionParts(version: String?): List<Int>? {
    if (version == null || !Regex("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)").matches(version)) return null
    return version.split(".").map { it.toIntOrNull() ?: return null }
  }

  fun newer(version: String): Boolean {
    val from = versionParts(installed().versionName) ?: return false
    val to = versionParts(version) ?: return false
    return to.indices.firstOrNull { to[it] != from[it] }?.let { to[it] > from[it] } ?: false
  }

  @Suppress("DEPRECATION")
  private fun signatureFlags(): Int = if (Build.VERSION.SDK_INT >= 28)
    PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

  @Suppress("DEPRECATION")
  private fun installed(): PackageInfo =
    context.packageManager.getPackageInfo(context.packageName, signatureFlags())

  @Suppress("DEPRECATION")
  private fun certificates(info: PackageInfo): List<String> {
    val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
    return signatures.orEmpty().map { hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray())) }.sorted()
  }

  private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }

  @Suppress("DEPRECATION")
  fun verify(file: File, update: UpdateRecord) {
    check(file.length() == update.size) { "安装包大小校验失败" }
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().buffered().use { stream ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val count = stream.read(buffer)
        if (count < 0) break
        digest.update(buffer, 0, count)
      }
    }
    check(hex(digest.digest()) == update.sha256) { "安装包 SHA-256 校验失败，请重新下载" }
    val archive = context.packageManager.getPackageArchiveInfo(file.absolutePath, signatureFlags())
      ?: error("无法识别安装包")
    val current = installed()
    check(archive.packageName == context.packageName) { "安装包与当前应用不匹配" }
    check(archive.versionName == update.version &&
      PackageInfoCompat.getLongVersionCode(archive) > PackageInfoCompat.getLongVersionCode(current)) { "安装包版本校验失败" }
    val signers = certificates(current)
    check(signers.isNotEmpty() && signers == certificates(archive)) { "安装包签名校验失败" }
  }
}
