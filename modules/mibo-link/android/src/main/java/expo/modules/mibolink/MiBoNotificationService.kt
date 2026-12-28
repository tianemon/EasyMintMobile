package expo.modules.mibolink

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import javax.net.ssl.SSLHandshakeException
import kotlin.random.Random

/** Opt-in background notification listener. Owns its socket without any JS runtime or Activity references. */
class MiBoNotificationService : Service() {
  companion object {
    private const val SERVICE_ID = 8010
    private const val SERVICE_CHANNEL = "mibo_connection"
    private const val MESSAGE_CHANNEL = "mibo_notifications"
    private const val MESSAGE_ID = 8011
    private val MESSAGE_KEY = Regex("[A-Za-z0-9][A-Za-z0-9._:-]{0,159}")
    @Volatile var instanceId: String? = null
      private set
    @Volatile var state = "off"
      private set
  }

  private val main = Handler(Looper.getMainLooper())
  private val manager get() = getSystemService(NotificationManager::class.java)
  private var socket: WebSocket? = null
  private var client: OkHttpClient? = null
  private var pending: Runnable? = null
  private var failures = 0
  private var request: Request? = null
  private var local: Endpoint? = null
  private var device: String? = null
  private val seen = linkedSetOf<String>()

  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val host = intent?.getStringExtra("instanceId")
    val url = intent?.getStringExtra("url")
    val credential = intent?.getStringExtra("credential")
    val fingerprint = intent?.getStringExtra("fingerprint")
    if (host.isNullOrBlank() || url?.startsWith("https://") != true ||
      credential.isNullOrBlank() || fingerprint?.matches(Regex("[0-9a-fA-F]{64}")) != true) {
      stopSelf()
      return START_NOT_STICKY
    }
    createChannels()
    startForeground(SERVICE_ID, notification(SERVICE_CHANNEL)
      .setContentTitle("MiBo 后台通知").setContentText("通知栏接收消息已开启")
      .setOngoing(true).setPriority(Notification.PRIORITY_LOW).build())
    disconnect()
    instanceId = host
    failures = 0
    seen.clear()
    try {
      local = Endpoint(url, fingerprint)
      device = intent.getStringExtra("device")
      device?.let { id ->
        RemotePaths.listen(id)
        intent.getStringExtra("profile")?.let { raw ->
          val profile = RemoteProfile(raw)
          require(profile.host==host && profile.device==id)
          RemotePaths.update(profile)
        }
      }
      request = Request.Builder().url(url + "/notifications")
        .header("Authorization", "Bearer " + credential).build()
      connect()
    } catch (_: IllegalArgumentException) {
      state = "invalid"
    }
    // Do not relaunch in the background. Reopening the app restores its prior opt-in.
    return START_NOT_STICKY
  }

  private fun connect() {
    val prepared = request ?: return
    state = "connecting"
    val endpoint = local ?: return
    val profile = RemotePaths.profile(device)
    if (profile == null) return open(prepared,endpoint)
    val token = prepared.header("Authorization")!!.removePrefix("Bearer ")
    RemotePaths.resolve(endpoint,token,profile).whenComplete { path,error ->
      main.post {
        if(request !== prepared) return@post
        if(error!=null) scheduleRetry(null)
        else open(prepared,path)
      }
    }
  }

  private fun open(prepared: Request, endpoint: Endpoint) {
    client?.connectionPool?.evictAll()
    client = pinnedMiBoClient(endpoint.fingerprint, notification = true)
    val selected=prepared.newBuilder().url(endpoint.url + "/notifications").build()
    socket = client?.newWebSocket(selected, object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        main.post {
          if (socket !== webSocket) return@post
          failures = 0
          state = "connected"
        }
      }

      override fun onMessage(webSocket: WebSocket, text: String) {
        if (text.length > 1024) return
        main.post {
          if (socket !== webSocket) return@post
          val frame = runCatching { JSONObject(text) }.getOrNull() ?: return@post
          if (frame.opt("kind") != "message" || frame.opt("instanceId") != instanceId) return@post
          val id = frame.opt("id") as? String ?: return@post
          if (!MESSAGE_KEY.matches(id) || !seen.add(id)) return@post
          if (seen.size > 128) seen.remove(seen.first())

          val process = ActivityManager.RunningAppProcessInfo()
          ActivityManager.getMyMemoryState(process)
          if (process.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) return@post
          if (!manager.areNotificationsEnabled() ||
            (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(MESSAGE_CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE)) return@post
          manager.notify(id, MESSAGE_ID, notification(MESSAGE_CHANNEL).setContentTitle("MiBo 有新消息")
            .setAutoCancel(true).build())
        }
      }

      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(code, null)
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
        retry(webSocket, null)
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        val terminal = when {
          response?.code == 401 -> "unauthorized"
          response?.code == 404 -> "disabled"
          t is SSLHandshakeException -> "certificate"
          else -> null
        }
        retry(webSocket, terminal)
      }
    })
  }

  private fun retry(from: WebSocket, terminal: String?) {
    main.post {
      if (socket !== from) return@post
      socket = null
      scheduleRetry(terminal)
    }
  }

  private fun scheduleRetry(terminal: String?) {
      state = terminal ?: "reconnecting"
      if (terminal != null) return
      val delay = (2_000L shl failures.coerceAtMost(4)) + Random.nextLong(500L)
      failures++
      pending = Runnable { pending = null; connect() }.also { main.postDelayed(it, delay) }
  }

  private fun createChannels() {
    if (Build.VERSION.SDK_INT < 26) return
    manager.createNotificationChannel(NotificationChannel(SERVICE_CHANNEL, "MiBo 后台连接", NotificationManager.IMPORTANCE_LOW))
    manager.createNotificationChannel(NotificationChannel(MESSAGE_CHANNEL, "MiBo 消息", NotificationManager.IMPORTANCE_DEFAULT))
  }

  private fun notification(channel: String): Notification.Builder {
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, channel) else Notification.Builder(this)
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    if (launch != null) builder.setContentIntent(PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE))
    return builder.setSmallIcon(android.R.drawable.stat_notify_chat).setVisibility(Notification.VISIBILITY_PRIVATE)
  }

  private fun disconnect() {
    pending?.let { main.removeCallbacks(it) }
    pending = null
    val old = socket
    socket = null
    old?.cancel()
    request = null
    device?.let { RemotePaths.release(it,background=true) }
    device = null
    local = null
    client?.connectionPool?.evictAll()
    client = null
  }

  override fun onDestroy() {
    disconnect()
    instanceId = null
    state = "off"
    super.onDestroy()
  }
}
