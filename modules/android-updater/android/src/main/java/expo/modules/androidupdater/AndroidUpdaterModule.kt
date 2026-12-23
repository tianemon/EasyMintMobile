package expo.modules.androidupdater

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

class UpdateFileProvider : FileProvider()

class AndroidUpdaterModule : Module() {
  private val context get() = checkNotNull(appContext.reactContext).applicationContext
  private val storage get() = UpdateStorage(context)

  private fun state(): Map<String, Any?> {
    val result = storage.snapshot()
    val current = storage.read()
    if (current?.active == true) {
      try {
        GithubDownloadService.ensureRunning(context)
      } catch (_: Exception) {
        storage.update(current.id) { it.copy(phase = "failed", message = "Android 暂时无法启动后台下载，请返回应用后重试") }
        return storage.snapshot()
      }
    }
    return result
  }

  private fun start(version: String, url: String, size: Double, digest: String, assetId: String, wifiOnly: Boolean): Map<String, Any?> {
    check(storage.newer(version)) { "当前应用无需安装此版本" }
    check(url == "https://github.com/tianemon/EasyMintMobile/releases/download/v$version/EasyMint-v$version.apk") { "更新地址无效" }
    check(size.isFinite() && size > 0 && size <= Long.MAX_VALUE.toDouble() && size == size.toLong().toDouble()) { "安装包大小无效" }
    check(Regex("[0-9a-f]{64}").matches(digest)) { "缺少有效的安装包 SHA-256" }
    check(assetId.isEmpty() || Regex("[1-9][0-9]*").matches(assetId))
    if (wifiOnly && !storage.autoDownload()) return state()
    val previous = storage.read()
    if (previous != null && previous.version == version && previous.sha256 == digest) {
      if (previous.phase == "ready" && storage.apk(previous.id).isFile) return state()
      // Continue the same partial file even when the user elects to use mobile data.
      if (previous.active && previous.wifiOnly == wifiOnly) return state()
      storage.save(previous.copy(wifiOnly = wifiOnly, phase = "waiting", message = null))
      GithubDownloadService.interruptTransfer()
    } else {
      storage.clear()
      storage.prepare()
      storage.save(UpdateRecord(UUID.randomUUID().toString(), version, url, size.toLong(), digest, assetId, wifiOnly))
    }
    return state()
  }

  override fun definition() = ModuleDefinition {
    Name("AndroidUpdater")
    AsyncFunction("state") { synchronized(UpdateStorage.lock) { state() } }
    AsyncFunction("start") { version: String, url: String, size: Double, digest: String, assetId: String, wifiOnly: Boolean ->
      synchronized(UpdateStorage.lock) { start(version, url, size, digest, assetId, wifiOnly) }
    }
    AsyncFunction("setAutoDownload") { enabled: Boolean ->
      synchronized(UpdateStorage.lock) {
        storage.setAutoDownload(enabled)
        val update = storage.read()
        if (!enabled && update?.wifiOnly == true && update.phase != "ready") {
          storage.clear()
          GithubDownloadService.interruptTransfer()
        }
        state()
      }
    }
    AsyncFunction("cancel") {
      synchronized(UpdateStorage.lock) {
        storage.clear()
        GithubDownloadService.interruptTransfer()
        storage.snapshot()
      }
    }
    AsyncFunction("install") { promise: Promise ->
      try {
        synchronized(UpdateStorage.lock) {
          val update = storage.read() ?: error("请先下载更新")
          check(update.phase == "ready" && storage.newer(update.version)) { "安装包尚未就绪" }
          try {
            storage.verify(storage.apk(update.id), update)
          } catch (e: Exception) {
            storage.apk(update.id).delete()
            storage.save(update.copy(phase = "failed", message = e.message ?: "安装包校验失败"))
            throw e
          }
          val activity = appContext.currentActivity ?: error("请返回 EasyMint 后安装")
          val needsPermission = Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()
          val intent = if (needsPermission) {
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
          } else {
            val uri = FileProvider.getUriForFile(context, context.packageName + ".update-files", storage.apk(update.id))
            Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
              .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = ClipData.newRawUri("APK", uri) }
          }
          activity.runOnUiThread {
            try {
              activity.startActivity(intent)
              promise.resolve(if (needsPermission) "permission" else "opened")
            } catch (e: Exception) {
              promise.reject("E_INSTALL", "无法打开 Android 安装界面", e)
            }
          }
        }
      } catch (e: Exception) {
        promise.reject("E_INSTALL", e.message ?: "无法安装更新", e)
      }
    }
  }
}
