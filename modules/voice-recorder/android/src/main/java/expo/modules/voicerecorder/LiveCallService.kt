package expo.modules.voicerecorder

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Holds foreground microphone access only for the call explicitly begun in the visible app. */
class LiveCallService : Service() {
  companion object {
    // Android won't change the importance of the previous LOW channel in place.
    private const val CHANNEL = "mibo_live_call_v2"
    private const val LEGACY_CHANNEL = "mibo_live_call"
    private const val PREFERENCES = "mibo_voice_call"
    private const val BACKGROUND_ENABLED = "background_enabled"
    private const val NOTIFICATION_ID = 8012
    private const val HANG_UP = "expo.modules.voicerecorder.HANG_UP"
    private const val TOGGLE_MUTE = "expo.modules.voicerecorder.TOGGLE_MUTE"
    private const val CALL_ID = "callId"
    private val main = Handler(Looper.getMainLooper())
    private class Request(
      val id: String,
      val avatar: Icon?,
      val onToggleMute: () -> Unit,
      val onReady: (Throwable?) -> Unit,
      val onStopped: () -> Unit,
      val timeout: Runnable,
      var ready: Boolean = false,
      var muted: Boolean? = null,
      var refresh: (() -> Unit)? = null,
    )
    // Accessed on the main thread by the service and Expo module.
    private var request: Request? = null

    internal fun backgroundEnabled(context: Context): Boolean {
      ensureChannel(context)
      return context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
        .getBoolean(BACKGROUND_ENABLED, true)
    }

    internal fun setBackgroundEnabled(context: Context, value: Boolean) {
      check(context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
        .edit().putBoolean(BACKGROUND_ENABLED, value).commit()) { "未能保存后台通话设置。" }
    }

    private fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      if (manager.getNotificationChannel(CHANNEL) == null) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL, "MiBo 语音通话", NotificationManager.IMPORTANCE_DEFAULT).apply {
            setSound(null, null)
            enableVibration(false)
          },
        )
      }
      if (manager.getNotificationChannel(LEGACY_CHANNEL) != null) {
        manager.deleteNotificationChannel(LEGACY_CHANNEL)
      }
    }

    internal fun avatarIcon(context: Context, resource: String, x: Int, y: Int, size: Int): Icon? {
      val res = context.resources
      val requested = if (resource.matches(Regex("[a-z0-9_]+"))) {
        res.getIdentifier(resource, "drawable", context.packageName)
      } else 0
      if (requested != 0 && x >= 0 && y >= 0 && size in 1..256) {
        val bitmap = BitmapFactory.decodeResource(res, requested, BitmapFactory.Options().apply { inScaled = false })
        if (bitmap != null && x + size <= bitmap.width && y + size <= bitmap.height) {
          return Icon.createWithBitmap(Bitmap.createBitmap(bitmap, x, y, size, size))
        }
      }
      val defaultAvatar = res.getIdentifier("assets_mibo_miboidle", "drawable", context.packageName)
      val bitmap = if (defaultAvatar == 0) null else BitmapFactory.decodeResource(
        res, defaultAvatar, BitmapFactory.Options().apply { inScaled = false },
      )
      return if (bitmap != null && bitmap.width >= 152 && bitmap.height >= 112)
        Icon.createWithBitmap(Bitmap.createBitmap(bitmap, 40, 0, 112, 112))
      else context.applicationInfo.icon.takeIf { it != 0 }?.let { Icon.createWithResource(context, it) }
    }

    internal fun setMuteState(id: String, muted: Boolean) {
      val current = request?.takeIf { it.id == id && it.ready } ?: return
      if (current.muted == muted) return
      current.muted = muted
      current.refresh?.invoke()
    }

    internal fun prepare(context: Context, id: String, avatar: Icon?, onToggleMute: () -> Unit,
      onReady: (Throwable?) -> Unit, onStopped: () -> Unit) {
      check(request == null) { "MiBo 已有正在运行的通话。" }
      val timeout = Runnable { interrupt(context, id, IllegalStateException("无法启动后台通话服务。")) }
      request = Request(id, avatar, onToggleMute, onReady, onStopped, timeout)
      main.postDelayed(timeout, 4500)
      try {
        ContextCompat.startForegroundService(context, Intent(context, LiveCallService::class.java).putExtra(CALL_ID, id))
      } catch (error: Exception) {
        interrupt(context, id, error)
      }
    }

    internal fun isReady(id: String) = request?.let { it.id == id && it.ready } == true

    /** App already coordinates audio/socket shutdown, so no stop event back to JS. */
    internal fun release(context: Context, id: String) {
      val current = take(id) ?: return
      if (!current.ready) current.onReady(IllegalStateException("通话已结束。"))
      context.stopService(Intent(context, LiveCallService::class.java))
    }

    private fun take(id: String): Request? {
      val current = request?.takeIf { it.id == id } ?: return null
      request = null
      main.removeCallbacks(current.timeout)
      return current
    }

    private fun interrupt(context: Context, id: String, error: Throwable? = null) {
      val current = take(id) ?: return
      try {
        if (current.ready) current.onStopped()
        else current.onReady(error ?: IllegalStateException("通话已结束。"))
      } finally {
        context.stopService(Intent(context, LiveCallService::class.java))
      }
    }
  }

  private var serviceCallId: String? = null
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val id = intent?.getStringExtra(CALL_ID)
    if (intent?.action == HANG_UP) {
      if (id != null) interrupt(this, id)
      // A stale notification action must not start or end another call.
      if (request == null) stopSelf(startId)
      return START_NOT_STICKY
    }

    val current = request?.takeIf { it.id == id }
    if (intent?.action == TOGGLE_MUTE) {
      if (current?.ready == true && current.muted != null) current.onToggleMute()
      if (request == null) stopSelf(startId)
      return START_NOT_STICKY
    }
    if (current == null) {
      if (request == null) stopSelf(startId)
      return START_NOT_STICKY
    }
    if (current.ready) return START_NOT_STICKY
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(current),
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      serviceCallId = current.id
      current.refresh = {
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification(current))
      }
      // Screen may sleep; the CPU must continue dispatching live PCM and socket events.
      if (wakeLock == null) {
        val power = getSystemService(PowerManager::class.java)
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "${packageName}:mibo-live-call").apply {
          setReferenceCounted(false)
          acquire()
        }
      }
      current.ready = true
      main.removeCallbacks(current.timeout)
      current.onReady(null)
    } catch (error: Exception) {
      interrupt(this, current.id, error)
    }
    return START_NOT_STICKY
  }

  private fun notification(call: Request): Notification {
    val id = call.id
    ensureChannel(this)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL)
      else Notification.Builder(this)
    val hangup = Intent(this, LiveCallService::class.java).setAction(HANG_UP)
      .setData(android.net.Uri.parse("mibo-call://hangup/$id")).putExtra(CALL_ID, id)
    val stop = PendingIntent.getService(this, 0, hangup, PendingIntent.FLAG_IMMUTABLE)
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      builder.setContentIntent(PendingIntent.getActivity(this, NOTIFICATION_ID, it, PendingIntent.FLAG_IMMUTABLE))
    }
    builder.setSmallIcon(android.R.drawable.stat_sys_phone_call)
      .setContentTitle("MiBo 语音")
      .setContentText("")
      .setShowWhen(false)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_CALL)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setPriority(Notification.PRIORITY_LOW)
      .setOngoing(true)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      // Let System UI render its built-in hang-up control, not an optional generic action.
      val caller = Person.Builder().setName("MiBo 语音").apply {
        call.avatar?.let { setIcon(it) }
      }.build()
      builder.setStyle(Notification.CallStyle.forOngoingCall(caller, stop))
    } else {
      call.avatar?.let { builder.setLargeIcon(it) }
      builder.addAction(Notification.Action.Builder(null, "挂断", stop).build())
    }
    call.muted?.let { muted ->
      val toggle = Intent(this, LiveCallService::class.java).setAction(TOGGLE_MUTE)
        .setData(android.net.Uri.parse("mibo-call://toggle-mute/$id")).putExtra(CALL_ID, id)
      val pending = PendingIntent.getService(this, 0, toggle, PendingIntent.FLAG_IMMUTABLE)
      val icon = if (muted) R.drawable.mibo_call_mic else R.drawable.mibo_call_mic_off
      builder.addAction(Notification.Action.Builder(icon, if (muted) "取消静音" else "静音", pending).build())
    }
    if (Build.VERSION.SDK_INT >= 36 && getSystemService(NotificationManager::class.java).canPostPromotedNotifications()) {
      // Notification.EXTRA_REQUEST_PROMOTED_ONGOING, absent from the bundled SDK stubs.
      builder.extras.putBoolean("android.requestPromotedOngoing", true)
    }
    return builder.build()
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    serviceCallId?.let { interrupt(this, it) }
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    if (wakeLock?.isHeld == true) wakeLock?.release()
    wakeLock = null
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    // An Android-initiated service shutdown must also release the audio session.
    serviceCallId?.let { id -> take(id)?.let { current ->
      if (current.ready) current.onStopped()
      else current.onReady(IllegalStateException("后台通话服务已停止。"))
    } }
    super.onDestroy()
  }
}
