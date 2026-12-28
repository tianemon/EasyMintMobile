package expo.modules.mibolink

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.Call
import okhttp3.Callback
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

private val JSON = "application/json; charset=utf-8".toMediaType()
private const val REQUEST_TIMEOUT_SECONDS = 12L

/**
 * MiBo 直连传输层。
 *
 * MiBo 主机跨设备只监听 HTTPS，且证书是桌面端现生成的自签证书（SAN = IP），
 * 系统信任库认不了；RN 内置的 fetch / WebSocket 走共享 OkHttpClient，JS 层注入不了 TrustManager。
 * 所以这里自建一个按配对指纹 pin 证书的 client，HTTP 与 WebSocket 都走它。
 *
 * 指纹口径与桌面端 `miBoFingerprint` 一致：证书 DER 的 SHA-256，去冒号、小写十六进制。
 */
class MiBoLinkModule : Module() {
  private var cached: Pair<String, OkHttpClient>? = null
  private var socket: WebSocket? = null
  /** 每次 connect 自增：旧 socket 的回调迟到时据此丢弃，避免上一条连接的事件串进新连接。 */
  @Volatile private var generation = 0
  private fun notificationPreferences(context: Context) =
    context.getSharedPreferences("mibo_notification_selection", Context.MODE_PRIVATE)

  private fun startNotifications(context: Context, url: String, instanceId: String, credential: String, fingerprint: String, profile: String?, device: String) {
    val intent = Intent(context, MiBoNotificationService::class.java)
      .putExtra("url", url).putExtra("instanceId", instanceId)
      .putExtra("profile", profile).putExtra("device",device)
      .putExtra("credential", credential).putExtra("fingerprint", fingerprint)
    if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
    else context.startService(intent)
  }

  private val savePending = PendingSave<Pair<java.io.File, Promise>>()

  private fun cachedDelivery(context: android.content.Context, uri: String): java.io.File {
    val parsed = android.net.Uri.parse(uri)
    val file = java.io.File(requireNotNull(parsed.path)).canonicalFile
    require(parsed.scheme == "file" && file.parentFile == context.cacheDir.canonicalFile && file.name.startsWith("mibo-") && file.isFile) { "不是已下载的 MiBo 文件" }
    return file
  }

  private fun deliveryMime(name: String): String =
    android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
      ?: "application/octet-stream"

  override fun definition() = ModuleDefinition {
    Name("MiBoLink")

    Events("onMessage", "onClose", "onFailure")

    AsyncFunction("remoteEndpoint") { url: String, pin: String, token: String, raw: String, preferRemote: Boolean, promise: Promise ->
      val profile = RemotePaths.register(raw,false)
      RemotePaths.resolve(Endpoint(url,pin),token,profile,preferRemote).whenComplete { route, error ->
        if (error != null) promise.reject("E_MIBO_ROUTE","暂时无法连接 MiBo 主机",null)
        else promise.resolve(mapOf("url" to route.url,"fingerprint" to route.fingerprint))
      }
      Unit
    }
    AsyncFunction("releaseRemote") { device: String, forget: Boolean -> RemotePaths.release(device,forget) }
    AsyncFunction("updateRemote") { device: String, raw: String ->
      val p = RemoteProfile(raw)
      require(device == p.device)
      RemotePaths.update(p)
    }
    AsyncFunction("remotePath") { device: String, promise: Promise ->
      RemotePaths.background { promise.resolve(RemotePaths.path(device)) }
    }
    AsyncFunction("enableBackgroundNotifications") { url: String, instanceId: String, credential: String, fingerprint: String, profile: String?, device: String ->
      val context = requireNotNull(appContext.reactContext)
      val prefs = notificationPreferences(context)
      val previous = prefs.getString("instanceId", null)
      // Persist just the chosen host, never its credential or certificate.
      check(prefs.edit().putString("instanceId", instanceId).commit()) { "未能保存后台通知设置。" }
      try {
        startNotifications(context, url, instanceId, credential, fingerprint, profile, device)
      } catch (error: Exception) {
        prefs.edit().putString("instanceId", previous).commit()
        throw error
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("restoreBackgroundNotifications") { url: String, instanceId: String, credential: String, fingerprint: String, profile: String?, device: String ->
      val context = requireNotNull(appContext.reactContext)
      val configured = notificationPreferences(context).getString("instanceId", null)
      // A close/unpair may have occurred since JS checked; compare again before restoring.
      if (configured == instanceId && MiBoNotificationService.instanceId == null &&
        context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) {
        startNotifications(context, url, instanceId, credential, fingerprint, profile, device)
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("disableBackgroundNotifications") { instanceId: String? ->
      val context = requireNotNull(appContext.reactContext)
      val prefs = notificationPreferences(context)
      val configured = prefs.getString("instanceId", null)
      if (instanceId == null || instanceId == configured) {
        check(prefs.edit().remove("instanceId").commit()) { "未能保存后台通知设置。" }
        context.stopService(Intent(context, MiBoNotificationService::class.java))
      } else if (configured == null && instanceId == MiBoNotificationService.instanceId) {
        context.stopService(Intent(context, MiBoNotificationService::class.java))
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("notificationsAllowed") {
      val context = requireNotNull(appContext.reactContext)
      context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openNotificationSettings") {
      val context = requireNotNull(appContext.reactContext)
      val appInfo = Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        android.net.Uri.fromParts("package", context.packageName, null))
      val settings = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
          .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName)
      } else appInfo
      try {
        context.startActivity(settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      } catch (_: android.content.ActivityNotFoundException) {
        context.startActivity(appInfo.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("backgroundNotificationsState") {
      val context = requireNotNull(appContext.reactContext)
      val configured = notificationPreferences(context).getString("instanceId", null)
      val running = MiBoNotificationService.instanceId
      val state = when {
        configured != null && !context.getSystemService(NotificationManager::class.java).areNotificationsEnabled() -> "permission"
        configured != null && running != configured -> "paused"
        else -> MiBoNotificationService.state
      }
      mapOf("instanceId" to (configured ?: running), "state" to state)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("request") { url: String, method: String, headers: Map<String, String>, body: String?, fingerprint: String, timeoutMs: Double?, promise: Promise ->
      val builder = Request.Builder().url(url)
      headers.forEach { (name, value) -> builder.header(name, value) }
      when (method.uppercase()) {
        "GET" -> builder.get()
        "POST" -> builder.post((body ?: "").toRequestBody(JSON))
        else -> {
          promise.reject("E_MIBO_METHOD", "不支持的请求方法：$method", null)
          return@AsyncFunction
        }
      }
      // /chat 包含主机密钥等敏感配置，禁止把带凭证的请求转投到另一个地址或 HTTP。
      val client = clientFor(fingerprint)
      val request = builder.build()
      val call = if (request.url.encodedPath in setOf("/chat", "/config"))
        client.newBuilder().followRedirects(false).followSslRedirects(false).build().newCall(request)
      else client.newCall(request)
      // 与桌面端 rpcRequest 的 12 秒一致；client 本身不设读超时（WebSocket 要长连）。
      // 传了 timeoutMs 就按它来：上传附件（最大 4MB 的 base64）在慢 Wi-Fi 下 12 秒不够。
      val timeout = timeoutMs?.toLong()?.takeIf { it > 0 } ?: REQUEST_TIMEOUT_SECONDS * 1000
      call.timeout().timeout(timeout, TimeUnit.MILLISECONDS)
      call.enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
          promise.reject("E_MIBO_REQUEST", e.message ?: "连接 MiBo 失败。", e)
        }

        override fun onResponse(call: Call, response: Response) {
          response.use {
            // 状态码与正文都交给 JS：MiBo 的错误既走 4xx/5xx，也走 200 + { error }。
            val text = try { it.body?.string() ?: "" } catch (e: IOException) {
              promise.reject("E_MIBO_REQUEST", "unexpected end of stream", e)
              return
            }
            promise.resolve(mapOf("status" to it.code, "body" to text))
          }
        }
      })
    }

    AsyncFunction("previewDownloadedFile") { uri: String, name: String ->
      val context = requireNotNull(appContext.reactContext)
      val source = cachedDelivery(context, uri)
      val contentUri = androidx.core.content.FileProvider.getUriForFile(context, context.packageName + ".FileSystemFileProvider", source)
      val mime = deliveryMime(name)
      val intent = Intent(Intent.ACTION_VIEW).setDataAndType(contentUri, mime)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      try {
        requireNotNull(appContext.currentActivity).startActivity(intent)
        true
      } catch (_: android.content.ActivityNotFoundException) { false }
    }

    AsyncFunction("saveDownloadedFile") { uri:String,name:String,promise:Promise ->
      if (savePending.busy) {
        promise.reject("E_MIBO_SAVE", "请先完成当前保存操作", null)
        return@AsyncFunction
      }
      try {
        val context=requireNotNull(appContext.reactContext)
        val source=cachedDelivery(context,uri)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          val resolver = context.contentResolver
          val values = android.content.ContentValues().apply {
            put(android.provider.MediaStore.Downloads.DISPLAY_NAME, java.io.File(name).name)
            put(android.provider.MediaStore.Downloads.MIME_TYPE, deliveryMime(name))
            put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS)
            put(android.provider.MediaStore.Downloads.IS_PENDING, 1)
          }
          // New insert (not an update by filename); MediaStore owns collision handling.
          val dest = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw IOException("无法创建下载文件")
          try {
            requireNotNull(resolver.openOutputStream(dest)).use { out -> source.inputStream().use { it.copyTo(out) } }
            values.clear()
            values.put(android.provider.MediaStore.Downloads.IS_PENDING, 0)
            check(resolver.update(dest, values, null, null) == 1)
            promise.resolve(true)
          } catch(e:Exception) { resolver.delete(dest, null, null); throw e }
          return@AsyncFunction
        }
        val activity=requireNotNull(appContext.currentActivity)
        val opened = savePending.launch(Pair(source, promise)) {
          activity.startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type="application/octet-stream"
            putExtra(Intent.EXTRA_TITLE,java.io.File(name).name)
          }, 7419)
        }
        check(opened) { "请先完成当前保存操作" }
      } catch(e:Exception) {promise.reject("E_MIBO_SAVE",e.message,e)}
    }
    OnActivityResult { _, (requestCode,resultCode,data) ->
      if(requestCode==7419) {
        val pending = savePending.take()
        if(pending!=null) {
          val destination=data?.data
          if(resultCode!=android.app.Activity.RESULT_OK || destination==null) pending.second.resolve(false)
          else Thread {
            try {
              val resolver=requireNotNull(appContext.reactContext).contentResolver
              requireNotNull(resolver.openOutputStream(destination)).use { output -> pending.first.inputStream().use { it.copyTo(output) } }
              pending.second.resolve(true)
            } catch(e:Exception) {pending.second.reject("E_MIBO_SAVE",e.message,e)}
          }.start()
        }
      }
    }

    // Pinned streaming download: never hold a whole document/base64 string in JS memory.
    AsyncFunction("download") { url: String, headers: Map<String,String>, fingerprint: String, name: String, size: Double, sha256: String, promise: Promise ->
      val context = requireNotNull(appContext.reactContext)
      val safeName = name.replace(Regex("[^a-zA-Z0-9._\\-\u4e00-\u9fff]"), "_").takeLast(100).ifBlank { "file" }
      val file = java.io.File(context.cacheDir, "mibo-${java.util.UUID.randomUUID()}-$safeName")
      val builder = Request.Builder().url(url).get()
      headers.forEach { (key,value) -> builder.header(key,value) }
      // Time out stalled reads, not a large download that keeps making progress.
      val call = downloadClient(fingerprint, ::clientFor).newCall(builder.build())
      call.enqueue(object:Callback {
        override fun onFailure(call:Call,e:IOException) { file.delete();promise.reject("E_MIBO_DOWNLOAD",e.message,e) }
        override fun onResponse(call:Call,response:Response) {
          try {
            response.use {
              if(!it.isSuccessful) throw IOException("文件下载失败（${it.code}）")
              requireNotNull(it.body).byteStream().use { input -> storeDownload(input, file, size, sha256) }
              promise.resolve(android.net.Uri.fromFile(file).toString())
            }
          } catch(e:Exception) {file.delete();promise.reject("E_MIBO_DOWNLOAD",e.message,e)}
        }
      })
    }

    AsyncFunction("connect") { url: String, headers: Map<String, String>, fingerprint: String, promise: Promise ->
      // 先自增再取消：旧 socket 的回调必须已经失效，否则它的 onFailure 会与新连接的事件混在一起。
      val mine = ++generation
      val path = if (url.startsWith("wss://127.0.0.1:")) "remote" else "host"
      // Fixed labels only. Never log URLs, headers, message text or exception messages.
      android.util.Log.i("MiBoTransport", "connect #$mine $path")
      socket?.cancel()
      val settled = AtomicBoolean(false)
      val builder = Request.Builder().url(url)
      headers.forEach { (name, value) -> builder.header(name, value) }
      // Bound the HTTP upgrade as well as detecting a half-open event stream.
      // OkHttp removes the socket read timeout after a successful upgrade.
      val events = clientFor(fingerprint).newBuilder()
        .readTimeout(8, TimeUnit.SECONDS)
        .pingInterval(6, TimeUnit.SECONDS)
        .build()
      socket = events.newWebSocket(builder.build(), object : WebSocketListener() {
        private fun stale() = mine != generation

        override fun onOpen(webSocket: WebSocket, response: Response) {
          if (stale() || !settled.compareAndSet(false, true)) return
          android.util.Log.i("MiBoTransport", "open #$mine")
          promise.resolve(null)
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
          if (stale()) return
          sendEvent("onMessage", mapOf("data" to text))
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
          webSocket.close(code, null)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
          if (stale()) return
          android.util.Log.i("MiBoTransport", "closed #$mine code=$code")
          sendEvent("onClose", mapOf("code" to code, "reason" to reason))
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
          if (stale()) return
          val category = if (t is java.net.SocketTimeoutException && t.message?.contains("ping")==true) "ping-timeout" else t.javaClass.simpleName
          android.util.Log.w("MiBoTransport","failure #$mine $category http=${response?.code ?: 0}")
          val message = t.message ?: "MiBo 事件通道断开。"
          if (settled.compareAndSet(false, true)) promise.reject("E_MIBO_SOCKET", message, t)
          else sendEvent("onFailure", mapOf("message" to message, "status" to (response?.code ?: 0)))
        }
      })
    }

    // Only a foreground chat subscribes. This is not an arbitrary WebSocket send API.
    AsyncFunction("subscribePetThrows") { chatGeneration: String?, subscriptionId: String? ->
      val active = chatGeneration != null && subscriptionId != null
      val value = JSONObject().put("active", active)
      if (active) value.put("generation", chatGeneration).put("subscriptionId", subscriptionId)
      val frame = JSONObject().put("channel", "mintbot:pet-throw-subscribe").put("value", value)
      socket?.send(frame.toString()) == true
    }

    AsyncFunction("subscribePetStage") { generation: String, subscriptionId: String ->
      val value = JSONObject().put("active", true).put("actions", true)
        .put("generation", generation).put("subscriptionId", subscriptionId)
      socket?.send(JSONObject().put("channel", "mintbot:pet-throw-subscribe").put("value", value).toString()) == true
    }
    AsyncFunction("confirmPetStart") { id: String, subscriptionId: String, started: Boolean ->
      val value = JSONObject().put("id", id).put("subscriptionId", subscriptionId).put("started", started)
      socket?.send(JSONObject().put("channel", "mintbot:pet-receipt").put("value", value).toString()) == true
    }

    AsyncFunction("close") {
      // 旧 socket 的 onClosed/onFailure 是异步的：不先让它失效，它会晚到并落进**下一条**订阅的监听器里，
      // 把刚建好的连接误判成断线（切主机、换网络重连都会走到这里）。
      generation++
      socket?.close(1000, "client closed")
      socket = null
    }
  }

  /** 指纹变了（换了主机 / 重新配对）才重建 client，否则复用连接池。 */
  private fun clientFor(fingerprint: String): OkHttpClient {
    cached?.let { if (it.first == fingerprint) return it.second }
    val client = pinnedMiBoClient(fingerprint)
    cached = fingerprint to client
    return client
  }
}

internal fun pinnedMiBoClient(fingerprint: String, notification: Boolean = false): OkHttpClient {
    val trust = pinnedTrustManager(fingerprint)
    val context = SSLContext.getInstance("TLS").apply { init(null, arrayOf<TrustManager>(trust), SecureRandom()) }
    val builder = OkHttpClient.Builder()
      .sslSocketFactory(context.socketFactory, trust)
      // MiBo's HTTP edge advertises a 5 s idle timeout. Retire idle sockets
      // before that deadline even if the tunnel has not forwarded the FIN yet.
      // This does not expire active requests or upgraded WebSockets.
      .connectionPool(ConnectionPool(5, 3, TimeUnit.SECONDS))
      .connectTimeout(REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
      // HTTP 请求各自设置总时限，前台事件通道另设握手时限和心跳。
      .readTimeout(0, TimeUnit.MILLISECONDS)
    builder.followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
    if (notification) builder.pingInterval(45, TimeUnit.SECONDS)
    return builder.build()
}

  /**
   * 只认配对时记下的那一张证书。
   *
   * 不做链式校验——自签证书没有链，pin 住叶证书本身比「信任某个 CA」更强：
   * 换一张证书（哪怕同一台主机重新生成）就会握手失败，符合「指纹不符就拒绝」的预期。
   * 有效期仍然要查，避免一张过期证书被永久信任。
   */
private fun pinnedTrustManager(fingerprint: String) = object : X509TrustManager {
    private val expected = fingerprint.replace(":", "").lowercase()

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
      val leaf = chain?.firstOrNull() ?: throw CertificateException("MiBo 未提供证书。")
      leaf.checkValidity()
      val digest = MessageDigest.getInstance("SHA-256").digest(leaf.encoded)
      val actual = digest.joinToString("") { byte -> "%02x".format(byte.toInt() and 0xff) }
      if (actual != expected) throw CertificateException("MiBo 证书指纹与配对信息不符。")
    }

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) =
      throw CertificateException("MiBo 链路不使用客户端证书。")

    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
  }
