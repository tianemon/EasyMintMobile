package expo.modules.voicerecorder

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi

/** Route handset calls by proximity while leaving external audio devices to Android. */
internal class CallAudioRoute(
  context: Context,
  private val manager: AudioManager,
  private val onSpeaker: (Boolean) -> Unit,
) {
  private val modern = if (Build.VERSION.SDK_INT >= 31) Modern(context, manager, onSpeaker) else null
  private var previousLegacySpeaker: Boolean? = null

  @Suppress("DEPRECATION")
  fun start() {
    if (modern != null) modern.start() else onSpeaker(manager.isSpeakerphoneOn)
  }

  @Suppress("DEPRECATION")
  fun toggle(): Boolean? {
    if (modern != null) return modern.toggle()
    val wasSpeaker = manager.isSpeakerphoneOn
    if (previousLegacySpeaker == null) previousLegacySpeaker = wasSpeaker
    manager.isSpeakerphoneOn = !wasSpeaker
    return manager.isSpeakerphoneOn
  }

  @Suppress("DEPRECATION")
  fun stop() {
    modern?.stop()
    previousLegacySpeaker?.let { manager.isSpeakerphoneOn = it }
    previousLegacySpeaker = null
  }

  @RequiresApi(31)
  private class Modern(context: Context, private val manager: AudioManager, private val onSpeaker: (Boolean) -> Unit) {
    private val executor = context.mainExecutor
    private val main = Handler(Looper.getMainLooper())
    private val sensors = context.getSystemService(SensorManager::class.java)
    private var observing = false
    private var overrideSet = false
    private var manual = false
    private var near: Boolean? = null
    private val applyProximity = Runnable { applyAutoRoute() }
    private val listener = AudioManager.OnCommunicationDeviceChangedListener { device ->
      if (observing) onSpeaker(device?.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)
    }
    private val devices = object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = updateAutoRoute()
      override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = updateAutoRoute()
    }
    private val proximity = object : SensorEventListener {
      override fun onSensorChanged(event: SensorEvent) {
        val distance = event.values.firstOrNull() ?: return
        val range = event.sensor.maximumRange
        if (!observing || !distance.isFinite() || distance < 0f || !range.isFinite() || range <= 0f) return
        val next = distance < minOf(5f, range)
        if (next != near) {
          near = next
          updateAutoRoute()
        }
      }
      override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit
    }

    fun start() {
      if (observing) return
      observing = true
      manager.addOnCommunicationDeviceChangedListener(executor, listener)
      manager.registerAudioDeviceCallback(devices, main)
      sensors?.getDefaultSensor(Sensor.TYPE_PROXIMITY)?.let { sensor ->
        sensors.registerListener(proximity, sensor, SensorManager.SENSOR_DELAY_NORMAL, main)
      }
      onSpeaker(manager.communicationDevice?.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)
    }

    private fun handset(type: Int) =
      type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER || type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE

    private fun updateAutoRoute() {
      main.removeCallbacks(applyProximity)
      if (!observing || manual || near == null) return
      // Stop projecting near the ear immediately. Require a stable far reading
      // before switching to the louder output, to avoid chatter while moving.
      if (near == true) applyAutoRoute() else main.postDelayed(applyProximity, 350L)
    }

    private fun applyAutoRoute() {
      val close = near ?: return
      if (!observing || manual) return
      val available = manager.availableCommunicationDevices
      val current = manager.communicationDevice
      if (available.any { !handset(it.type) } || current?.let { !handset(it.type) } == true) {
        if (overrideSet) manager.clearCommunicationDevice()
        overrideSet = false
        return
      }
      val type = if (close) AudioDeviceInfo.TYPE_BUILTIN_EARPIECE else AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
      // If there is no physical earpiece, don't opt a tablet into automatic routing.
      if (available.none { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE } || current?.type == type) return
      val target = available.firstOrNull { it.type == type } ?: return
      if (manager.setCommunicationDevice(target)) overrideSet = true
    }

    fun toggle(): Boolean? {
      val next = if (manager.communicationDevice?.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
      } else AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
      val device = manager.availableCommunicationDevices.firstOrNull { it.type == next } ?: return null
      if (!manager.setCommunicationDevice(device)) return null
      overrideSet = true
      manual = true
      main.removeCallbacks(applyProximity)
      sensors?.unregisterListener(proximity)
      return next == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
    }

    fun stop() {
      if (!observing) return
      observing = false
      main.removeCallbacks(applyProximity)
      sensors?.unregisterListener(proximity)
      manager.unregisterAudioDeviceCallback(devices)
      manager.removeOnCommunicationDeviceChangedListener(listener)
      if (overrideSet) manager.clearCommunicationDevice()
      overrideSet = false
      manual = false
      near = null
    }
  }
}
