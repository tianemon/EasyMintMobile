package expo.modules.shareintent

import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * 接收别的 App 通过系统分享面板发过来的文字与图片（`ACTION_SEND` / `ACTION_SEND_MULTIPLE`）。
 *
 * MainActivity 是 `singleTask`，App 已在运行时分享会走 `onNewIntent` 并把新意图写回 `activity.intent`，
 * 所以 JS 侧在「启动时」和「每次回到前台」各读一次就够。
 */
class ShareIntentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ShareIntent")

    AsyncFunction("consume") { promise: Promise ->
      val activity = appContext.currentActivity
      val intent = activity?.intent
      if (activity == null || intent == null ||
        (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE)) {
        promise.resolve(null)
        return@AsyncFunction
      }
      val resolver = activity.contentResolver
      val uris = when (intent.action) {
        Intent.ACTION_SEND -> listOfNotNull(intent.parcelableUri(Intent.EXTRA_STREAM))
        else -> intent.parcelableUris(Intent.EXTRA_STREAM)
      }
      val images = uris.mapNotNull { uri ->
        val type = resolver.getType(uri) ?: return@mapNotNull null
        if (!type.startsWith("image/")) return@mapNotNull null
        mapOf("uri" to uri.toString(), "name" to (displayName(resolver, uri) ?: "shared-image"), "type" to type)
      }
      val text = intent.getStringExtra(Intent.EXTRA_TEXT)
      // 消费掉：换成普通启动意图，否则下次回到前台又会导入一遍
      activity.intent = Intent(Intent.ACTION_MAIN)
      promise.resolve(mapOf("text" to text, "images" to images))
    }
  }

  private fun displayName(resolver: android.content.ContentResolver, uri: Uri): String? = runCatching {
    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) cursor.getString(0) else null
    }
  }.getOrNull()

  @Suppress("DEPRECATION")
  private fun Intent.parcelableUri(key: String): Uri? = getParcelableExtra(key) as? Uri

  @Suppress("DEPRECATION")
  private fun Intent.parcelableUris(key: String): List<Uri> =
    (getParcelableArrayListExtra<Uri>(key) ?: emptyList())
}
