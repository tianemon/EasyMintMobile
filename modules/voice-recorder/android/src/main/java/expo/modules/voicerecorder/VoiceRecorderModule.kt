package expo.modules.voicerecorder

import android.Manifest
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

/**
 * 语音输入的录音。
 *
 * 为什么不用 `expo-audio`：它的 Android 输出只有 3gp/mpeg4/amr/aac/webm 这些容器与编码器，
 * 出不了 PCM；而 DeepSeek ASR 只收 16kHz 单声道 16bit 的 WAV（桌面端 `voice-input.ts` 连 RIFF 头都逐字段校验）。
 * 所以这里直接用 `AudioRecord` 采 PCM，停止时把 44 字节 WAV 头补上。
 */
class VoiceRecorderModule : Module() {
  private val sampleRate = 16_000
  private val bytesPerSecond = sampleRate * 2
  private val maxSeconds = 120

  @Volatile private var liveId: String? = null
  private var liveInBackground = false
  private var rtcRoute: CallAudioRoute? = null
  private var restoreMode: Int? = null
  private var liveContext: Context? = null
  private var recorder: AudioRecord? = null
  private var worker: Thread? = null
  private var pcmFile: File? = null
  private var stream: FileOutputStream? = null

  @Volatile private var recording = false
  @Volatile private var written = 0L
  @Volatile private var dictationLevel = 0.0

  override fun definition() = ModuleDefinition {
    Name("VoiceRecorder")

    Events("liveSpeaker", "liveStopped", "liveToggleMute")
    OnDestroy {
      Handler(Looper.getMainLooper()).post {
        liveId?.let { stopLive(it) }
      }
      teardown(delete = true)
    }


    AsyncFunction("backgroundCallEnabled") {
      LiveCallService.backgroundEnabled(checkNotNull(appContext.reactContext).applicationContext)
    }
    AsyncFunction("setBackgroundCallEnabled") { enabled: Boolean ->
      LiveCallService.setBackgroundEnabled(checkNotNull(appContext.reactContext).applicationContext, enabled)
    }
    AsyncFunction("setLiveMuteState") { id: String, muted: Boolean ->
      if (liveId == id && liveInBackground) LiveCallService.setMuteState(id, muted)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("prepareLive") { id: String, background: Boolean, avatar: String,
      x: Int, y: Int, size: Int, promise: Promise ->
      val context = checkNotNull(appContext.reactContext).applicationContext
      check(ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
      check(!recording && liveId == null) { "请先结束另一项录音。" }
      liveId = id
      liveContext = context
      liveInBackground = background
      if (!background) {
        promise.resolve(null)
        return@AsyncFunction
      }
      try {
        val icon = LiveCallService.avatarIcon(context, avatar, x, y, size)
        LiveCallService.prepare(context, id, icon, onToggleMute = {
          if (liveId == id) sendEvent("liveToggleMute", mapOf("id" to id))
        }, onReady = { error ->
          if (error == null) promise.resolve(null)
          else {
            if (liveId == id) clearLive()
            promise.reject("E_LIVE_SERVICE", "无法启动锁屏通话，请在 MiBo 页面重新接通。", error)
          }
        }, onStopped = {
          if (liveId == id) {
            clearLive()
            sendEvent("liveStopped", mapOf("id" to id))
          }
        })
      } catch (error: Exception) {
        clearLive()
        throw error
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("startRtcRoute") { id: String ->
      check(liveId == id && (!liveInBackground || LiveCallService.isReady(id)))
      val ctx = checkNotNull(liveContext)
      val manager = ctx.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
      restoreMode = manager.mode
      manager.mode = android.media.AudioManager.MODE_IN_COMMUNICATION
      rtcRoute = CallAudioRoute(ctx, manager) { speaker -> sendEvent("liveSpeaker", mapOf("speaker" to speaker)) }
      rtcRoute?.start()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("stopLive") { id: String ->
      stopLive(id)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("toggleLiveSpeaker") { rtcRoute?.toggle() }.runOnQueue(Queues.MAIN)

    Function("level") { if (recording) dictationLevel else 0.0 }

    AsyncFunction("start") { promise: Promise ->
      if (liveId != null) { promise.reject("E_VOICE_BUSY", "请先结束全双工通话。", null); return@AsyncFunction }
      val context = appContext.reactContext ?: run {
        promise.reject("E_VOICE_CONTEXT", "应用上下文不可用。", null)
        return@AsyncFunction
      }
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        promise.reject("E_VOICE_PERMISSION", "还没有录音权限。", null)
        return@AsyncFunction
      }
      if (recording) {
        promise.reject("E_VOICE_BUSY", "已经在录音。", null)
        return@AsyncFunction
      }
      val minBuffer = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      if (minBuffer <= 0) {
        promise.reject("E_VOICE_UNSUPPORTED", "这台设备不支持 16kHz 单声道录音。", null)
        return@AsyncFunction
      }
      val bufferSize = maxOf(minBuffer, bytesPerSecond / 5)
      val created = try {
        AudioRecord(MediaRecorder.AudioSource.MIC, sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufferSize)
      } catch (error: Throwable) {
        promise.reject("E_VOICE_START", error.message ?: "无法开始录音。", error)
        return@AsyncFunction
      }
      if (created.state != AudioRecord.STATE_INITIALIZED) {
        created.release()
        promise.reject("E_VOICE_START", "录音器初始化失败。", null)
        return@AsyncFunction
      }
      val file = File(context.cacheDir, "voice-${System.currentTimeMillis()}.pcm")
      val output = FileOutputStream(file)
      recorder = created
      pcmFile = file
      stream = output
      written = 0L
      dictationLevel = 0.0
      val meter = DictationMeter { dictationLevel = it }
      recording = true
      // AudioRecord can enter RECORDSTATE_RECORDING before its first read.
      // Capture (and retain) real PCM before acknowledging readiness to JS.
      try {
        created.startRecording()
        check(created.recordingState == AudioRecord.RECORDSTATE_RECORDING)
        val initial = ByteArray(minOf(bufferSize, 1024))
        val deadline = android.os.SystemClock.elapsedRealtime() + 5000
        while (true) {
          val count = created.read(initial, 0, initial.size, AudioRecord.READ_NON_BLOCKING)
          if (count > 0) {
            output.write(initial, 0, count)
            meter.accept(initial, count)
            written = count.toLong()
            break
          }
          check(count == 0 && android.os.SystemClock.elapsedRealtime() < deadline)
          Thread.sleep(5)
        }
      } catch (error: Exception) {
        teardown(delete = true)
        promise.reject("E_VOICE_START", "麦克风未能提供录音数据。", error)
        return@AsyncFunction
      }
      worker = Thread {
        val buffer = ByteArray(4096)
        try {
          while (recording) {
            val read = created.read(buffer, 0, buffer.size)
            if (read > 0) {
              output.write(buffer, 0, read)
              meter.accept(buffer, read)
              written += read
              // 到上限就停：再录下去 ASR 也会拒（桌面端同样卡 120 秒）
              if (written >= maxSeconds.toLong() * bytesPerSecond) break
            } else if (read < 0) {
              break
            }
          }
        } catch (_: Throwable) {
          // 线程被中断或存储写满：交给 stop() 收尾，这里不抛
        }
      }.apply { isDaemon = true; start() }
      promise.resolve(null)
    }

    AsyncFunction("stop") { promise: Promise ->
      val file = pcmFile
      // 只看有没有录音文件：录到 120 秒上限时 worker 已经自己停了，但内容要照样交出去
      if (file == null) {
        promise.reject("E_VOICE_IDLE", "当前没有在录音。", null)
        return@AsyncFunction
      }
      teardown(delete = false)
      val bytes = file.length()
      try {
        val wav = File(file.parentFile, file.nameWithoutExtension + ".wav")
        FileOutputStream(wav).use { target ->
          target.write(wavHeader(bytes))
          file.inputStream().use { input -> input.copyTo(target) }
        }
        file.delete()
        promise.resolve(mapOf("uri" to "file://${wav.absolutePath}", "bytes" to (bytes + WAV_HEADER_BYTES), "seconds" to bytes.toDouble() / bytesPerSecond))
      } catch (error: Throwable) {
        promise.reject("E_VOICE_SAVE", error.message ?: "录音保存失败。", error)
      }
    }

    AsyncFunction("cancel") { teardown(delete = true) }
  }

  private fun stopLive(id: String) {
    if (liveId != id) return
    val context = liveContext
    try { clearLive() }
    finally { context?.let { LiveCallService.release(it, id) } }
  }

  private fun clearLive() {
    rtcRoute?.stop()
    rtcRoute = null
    restoreMode?.let { previous -> (liveContext?.getSystemService(Context.AUDIO_SERVICE) as? android.media.AudioManager)?.mode = previous }; restoreMode = null
    liveId = null
    liveInBackground = false
    liveContext = null
  }

  private fun teardown(delete: Boolean) {
    recording = false
    try { worker?.join(500) } catch (_: Throwable) { }
    worker = null
    dictationLevel = 0.0
    try { recorder?.stop() } catch (_: Throwable) { }
    try { recorder?.release() } catch (_: Throwable) { }
    recorder = null
    try { stream?.close() } catch (_: Throwable) { }
    stream = null
    val file = pcmFile
    pcmFile = null
    if (delete && file != null) {
      file.delete()
      File(file.parentFile, file.nameWithoutExtension + ".wav").delete()
    }
  }

  /** 44 字节的 RIFF/WAVE 头：PCM、单声道、16bit、16kHz。 */
  private fun wavHeader(dataBytes: Long): ByteArray {
    val header = ByteArray(WAV_HEADER_BYTES)
    val byteRate = bytesPerSecond
    fun put(offset: Int, text: String) = text.forEachIndexed { index, char -> header[offset + index] = char.code.toByte() }
    fun putInt(offset: Int, value: Long) {
      for (index in 0 until 4) header[offset + index] = ((value shr (index * 8)) and 0xff).toByte()
    }
    fun putShort(offset: Int, value: Int) {
      header[offset] = (value and 0xff).toByte()
      header[offset + 1] = ((value shr 8) and 0xff).toByte()
    }
    put(0, "RIFF"); putInt(4, 36 + dataBytes); put(8, "WAVE")
    put(12, "fmt "); putInt(16, 16); putShort(20, 1); putShort(22, 1)
    putInt(24, sampleRate.toLong()); putInt(28, byteRate.toLong()); putShort(32, 2); putShort(34, 16)
    put(36, "data"); putInt(40, dataBytes)
    return header
  }

  companion object {
    private const val WAV_HEADER_BYTES = 44
  }
}

// Match the desktop AudioWorklet: 2048 mono samples, RMS × 5, clamped to 1.
private class DictationMeter(val publish: (Double) -> Unit) {
  private var count = 0
  private var energy = 0.0

  fun accept(bytes: ByteArray, length: Int) {
    for (offset in 0 until (length - 1) step 2) {
      val value = (((bytes[offset + 1].toInt() shl 8) or (bytes[offset].toInt() and 0xff)) / 32768.0)
      energy += value * value
      count++
      if (count == 2048) {
        publish(minOf(1.0, kotlin.math.sqrt(energy / count) * 5.0))
        count = 0
        energy = 0.0
      }
    }
  }
}
