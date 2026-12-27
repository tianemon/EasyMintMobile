package em.lens

import android.net.LocalServerSocket
import android.os.Handler
import android.os.Looper
import android.view.View
import androidx.annotation.RequiresApi
import org.json.JSONObject
import java.io.DataInputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

@RequiresApi(33)
internal object LensLab : GlassMaterial() {
  const val enabled = true
  private const val name = "em.mintlens.tune.v1"
  private val ui = Handler(Looper.getMainLooper())
  private var current = ""
  @Volatile var probeListener: ((Map<String, Int>) -> Unit)? = null
  @Volatile var probe = mapOf("visible" to 1, "circle" to 0, "width" to 168, "diameter" to 96, "reset" to 0)
    private set
  override fun onReady() {
    thread(isDaemon = true, name = "MintLens-ADB") { serve() }
  }

  private fun serve() {
    LocalServerSocket(name).use { server ->
      while (true) {
        val client = server.accept()
        try {
          client.use {
            val uid = client.peerCredentials.uid
            if (uid != 2000 && uid != 0) return@use
            client.soTimeout = 6000
            val input = DataInputStream(client.inputStream)
            val output = client.outputStream.bufferedWriter()
            while (true) {
              val length = input.readInt()
              require(length in 1..16384)
              val bytes = ByteArray(length)
              input.readFully(bytes)
              val message = JSONObject(String(bytes, Charsets.UTF_8))
              val id = message.getString("id")
              require(id.length <= 64)
              val next = message.optJSONArray("profiles")?.let { list ->
                require(list.length() == 2)
                Array(2) { theme ->
                  val values = list.getJSONObject(theme)
                  FloatArray(fields.size) { i ->
                    val f = fields[i]
                    val v = values.getDouble(f.name).toFloat()
                    require(v.isFinite() && v in f.lo..f.hi)
                    v
                  }
                }
              }
              // Geometry is global, independent of the two optical profiles.
              val size = message.optJSONObject("probe")?.let {
                mapOf("visible" to it.getInt("visible").coerceIn(0, 1),
                  "circle" to it.getInt("circle").coerceIn(0, 1),
                  "width" to it.getInt("width").coerceIn(104, 336),
                  "diameter" to it.getInt("diameter").coerceIn(44, 240),
                  "reset" to it.getInt("reset").coerceIn(0, 1000000))
              }
              val done = CountDownLatch(1)
              var result = ""
              ui.post {
                if (next != null && current != id) {
                  if (size != null && size != probe) {
                    probe = size
                    probeListener?.invoke(size)
                  }
                  profiles = next
                  current = id
                  revision++
                  for (v in views.keys.toList()) v.invalidate()
                }
                val active = themes.keys.filter { it.isShown && it.windowVisibility == View.VISIBLE }
                val rendered = active.count { applied[it] == revision }
                result = JSONObject().put("id",current).put("revision",revision)
                  .put("probe", JSONObject(probe)).put("visible",active.size).put("rendered",rendered)
                  .put("theme",when (active.firstOrNull()?.let { themes[it] }) {
                    true -> "light"
                    false -> "dark"
                    null -> "none"
                  }).put("error",error).toString()
                done.countDown()
              }
              if (!done.await(3,TimeUnit.SECONDS)) break
              output.write(result)
              output.newLine()
              output.flush()
            }
          }
        } catch (_: Exception) {
          // EOF, transport timeout or rejected frame: allow the next ADB session.
          runCatching { client.close() }
        }
      }
    }
  }
}
