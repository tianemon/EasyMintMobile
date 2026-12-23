package expo.modules.androidupdater

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.IBinder
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.io.IOException
import java.net.HttpURLConnection
import java.util.concurrent.CancellationException

/** Foreground service keeps the transfer independent from the React view. A new app launch can
 * recover its partial file and re-resolve the official asset even after an Android process stop. */
class GithubDownloadService : Service() {
  companion object {
    private const val CHANNEL = "app-update"
    private const val NOTIFICATION = UpdateStorage.NOTIFICATION_ID
    @Volatile private var started = false
    @Volatile private var owner: GithubDownloadService? = null

    fun ensureRunning(context: Context) {
      if (started) return
      started = true
      try {
        ContextCompat.startForegroundService(context, Intent(context, GithubDownloadService::class.java))
      } catch (e: Exception) {
        started = false
        throw e
      }
    }

    fun interruptTransfer() { owner?.connection?.disconnect() }
  }

  private lateinit var storage: UpdateStorage
  private val networkManager get() = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
  private val notifications get() = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  @Volatile private var stopped = false
  @Volatile private var connection: HttpURLConnection? = null
  private var worker: Thread? = null
  private var notifiedAt = 0L
  @Volatile private var lastStartId = 0

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    storage = UpdateStorage(this)
    owner = this
    if (Build.VERSION.SDK_INT >= 26) notifications.createNotificationChannel(
      NotificationChannel(CHANNEL, "应用更新", NotificationManager.IMPORTANCE_LOW)
    )
  }

  @Suppress("DEPRECATION")
  private fun notification(record: UpdateRecord?, message: String): Notification {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val pending = launch?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    val ready = record?.phase == "ready"
    builder.setSmallIcon(if (ready) android.R.drawable.stat_sys_download_done else android.R.drawable.stat_sys_download).setContentTitle("EasyMint ${record?.version.orEmpty()}")
      .setContentText(message).setOnlyAlertOnce(!ready).setOngoing(!ready).setAutoCancel(ready).setContentIntent(pending)
    if (record != null && record.phase == "downloading") {
      val percent = (storage.partial(record.id).length().toDouble() / record.size * 100).toInt().coerceIn(0, 100)
      builder.setProgress(100, percent, false)
    } else if (!ready) builder.setProgress(0, 0, true)
    return builder.build()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    lastStartId = startId
    started = true
    val record = synchronized(UpdateStorage.lock) { storage.read() }
    try {
      ServiceCompat.startForeground(this, NOTIFICATION, notification(record, "正在准备更新"),
        if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0)
    } catch (_: Exception) {
      if (record != null) storage.update(record.id) {
        it.copy(phase = "failed", message = "Android 暂时无法启动后台下载，请重试")
      }
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (worker == null) startWorker()
    return START_STICKY
  }

  private fun eligibleNetwork(wifiOnly: Boolean): Network? {
    val network = networkManager.activeNetwork ?: return null
    val caps = networkManager.getNetworkCapabilities(network) ?: return null
    if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return null
    return network.takeIf { !wifiOnly || caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) }
  }

  private fun active(record: UpdateRecord) = !stopped && synchronized(UpdateStorage.lock) {
    val latest = storage.read()
    latest?.id == record.id && latest.wifiOnly == record.wifiOnly
  }
  private fun startWorker() {
    worker = Thread({ runDownloads() }, "easymint-apk-download").also { it.start() }
  }

  private fun waitWhileCurrent(record: UpdateRecord, millis: Long) {
    val deadline = SystemClock.elapsedRealtime() + millis
    while (active(record) && SystemClock.elapsedRealtime() < deadline) {
      Thread.sleep(minOf(500L, maxOf(1L, deadline - SystemClock.elapsedRealtime())))
    }
  }

  private fun runDownloads() {
    try {
      while (!stopped) {
        val record = synchronized(UpdateStorage.lock) { storage.read() } ?: break
        if (!record.active) break
        download(record)
      }
    } catch (_: Exception) {
      // Leave a resumable state rather than crashing the application process.
      synchronized(UpdateStorage.lock) {
        storage.read()?.takeIf { it.active }?.let {
          storage.update(it.id) { current -> current.copy(phase = "failed", message = "后台下载中断，请重试") }
        }
      }
    } finally {
      Handler(Looper.getMainLooper()).post {
        synchronized(UpdateStorage.lock) {
          worker = null
          if (owner !== this) return@synchronized
          if (!stopped && storage.read()?.active == true) startWorker()
          else {
            started = false
            val current = storage.read()
            if (!stopped && current?.phase == "ready") {
              ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH)
              notifications.notify(NOTIFICATION, notification(current, "更新已准备就绪，打开 EasyMint 安装"))
            }
            stopSelfResult(lastStartId)
          }
        }
      }
    }
  }

  private fun download(record: UpdateRecord) {
    val partial = storage.partial(record.id)
    val routes = buildList {
      add(record.url)
      if (record.assetId.isNotEmpty()) add("https://api.github.com/repos/tianemon/EasyMintMobile/releases/assets/${record.assetId}")
    }
    var attempt = 0
    var delay = 1000L
    var permanentFailures = 0
    while (active(record)) {
      if (partial.length() == record.size || storage.apk(record.id).isFile) {
        finish(record)
        return
      }
      val network = eligibleNetwork(record.wifiOnly)
      if (network == null) {
        val message = if (record.wifiOnly) "等待 Wi-Fi 连接" else "等待网络恢复"
        storage.update(record.id) { it.copy(phase = "waiting", message = message) }
        notifications.notify(NOTIFICATION, notification(record.copy(phase = "waiting"), message))
        waitWhileCurrent(record, 3000)
        continue
      }

      val before = partial.length()
      val current = synchronized(UpdateStorage.lock) { storage.read() } ?: return
      if (current.id != record.id) return
      storage.update(record.id) { it.copy(phase = "downloading", message = null) }
      try {
        GithubTransfer(
          open = { url -> network.openConnection(url) as HttpURLConnection },
          active = { active(record) && (!record.wifiOnly || eligibleNetwork(true) == network) },
          onConnection = { connection = it }
        ).download(routes[attempt % routes.size], partial, record.size, current.etag,
          saveTag = { tag -> storage.update(record.id) { it.copy(etag = tag) } },
          progress = {
            val now = SystemClock.elapsedRealtime()
            if (now - notifiedAt >= 1000) {
              notifications.notify(NOTIFICATION, notification(record.copy(phase = "downloading"), "正在下载更新"))
              notifiedAt = now
            }
          })
        permanentFailures = 0
        delay = 1000
      } catch (e: Exception) {
        if (!active(record)) break
        val response = e as? DownloadResponseError
        if (response != null && !response.retry) {
          permanentFailures++
          if (permanentFailures >= routes.size) {
            storage.update(record.id) { it.copy(phase = "failed", message = response.message) }
            return
          }
        } else if (e !is IOException && e !is CancellationException) {
          storage.update(record.id) { it.copy(phase = "failed", message = "下载无法继续，请重试") }
          return
        } else permanentFailures = 0

        attempt++
        if (partial.length() > before) delay = 1000
        val message = if (record.wifiOnly && eligibleNetwork(true) == null) "等待 Wi-Fi 连接"
          else "网络波动，正在恢复下载"
        storage.update(record.id) { it.copy(phase = "waiting", message = message) }
        notifications.notify(NOTIFICATION, notification(record.copy(phase = "downloading"), message))
        waitWhileCurrent(record, maxOf(delay, response?.retryAfter ?: 0))
        delay = minOf(delay * 2, 30_000)
      }
    }
    // A cancelled job cannot write to a newer job's file.
    if (!storage.isCurrent(record.id)) {
      partial.delete()
      storage.apk(record.id).delete()
    }
  }

  private fun finish(record: UpdateRecord) {
    try {
      val file = storage.apk(record.id)
      synchronized(UpdateStorage.lock) {
        if (!active(record)) return
        storage.update(record.id) { it.copy(phase = "verifying") }
        if (!file.exists()) check(storage.partial(record.id).renameTo(file)) { "无法保存安装包" }
      }
      storage.verify(file, record)
      storage.update(record.id) { it.copy(phase = "ready", message = null) }
    } catch (e: Exception) {
      storage.apk(record.id).delete()
      storage.partial(record.id).delete()
      storage.update(record.id) { it.copy(phase = "failed", message = e.message ?: "安装包校验失败") }
    }
  }

  // Android 15+ bounds dataSync services. Keep the partial file and resume next time the app can start.
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopped = true
    synchronized(UpdateStorage.lock) {
      storage.read()?.takeIf { it.active }?.let {
        storage.update(it.id) { current -> current.copy(phase = "failed", message = "系统已暂停后台下载，点按可续传") }
      }
    }
    connection?.disconnect()
    stopSelf(startId)
  }

  override fun onDestroy() {
    stopped = true
    connection?.disconnect()
    if (owner === this) {
      owner = null
      started = false
    }
    super.onDestroy()
  }
}
