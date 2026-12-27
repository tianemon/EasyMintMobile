package em.lens

import android.content.Context
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.net.LocalServerSocket
import android.os.Handler
import android.os.Looper
import android.view.View
import androidx.annotation.RequiresApi
import org.json.JSONObject
import java.io.DataInputStream
import java.util.WeakHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Compiled only with -PemGlassLab=true. No TCP listener or remote shader loading. */
@RequiresApi(33)
internal object LensLab {
  const val enabled = true
  private const val name = "em.mintlens.tune.v1"
  private data class Field(val name: String, val lo: Float, val hi: Float, val initial: Float)
  private val fields = mutableListOf<Field>()
  private val ui = Handler(Looper.getMainLooper())
  private val views = WeakHashMap<View, RuntimeShader?>()
  private val themes = WeakHashMap<View, Boolean>()
  private val applied = WeakHashMap<View, Int>()
  private var source = ""
  private var error = ""
  private lateinit var profiles: Array<FloatArray>
  private var current = ""
  @Volatile var probeListener: ((Map<String, Int>) -> Unit)? = null
  @Volatile var probe = mapOf("visible" to 1, "circle" to 0, "width" to 168, "diameter" to 96, "reset" to 0)
    private set
  var revision = 0
    private set

  fun watch(view: View) {
    if (source.isEmpty()) {
      load(view.context)
      thread(isDaemon = true, name = "MintLens-ADB") { serve() }
    }
    views[view] = null
  }

  fun forget(view: View) {
    views.remove(view)
    themes.remove(view)
    applied.remove(view)
  }

  private fun load(context: Context) {
    fun asset(file: String) = context.assets.open(file).bufferedReader().use { it.readText() }
    val schema = JSONObject(asset("mint-lab.json"))
    val groups = schema.getJSONArray("groups")
    for (i in 0 until groups.length()) {
      val rows = groups.getJSONObject(i).getJSONArray("fields")
      for (j in 0 until rows.length()) {
        val r = rows.getJSONArray(j)
        fields.add(Field(r.getString(0),r.getDouble(2).toFloat(),r.getDouble(3).toFloat(),r.getDouble(5).toFloat()))
      }
    }
    val switches = schema.getJSONObject("switches")
    for (key in switches.keys()) fields.add(Field(key,0f,1f,if (switches.getBoolean(key)) 1f else 0f))
    val modes = schema.getJSONArray("modes")
    for (i in 0 until modes.length()) {
      val r = modes.getJSONArray(i)
      fields.add(Field(r.getString(0),r.getDouble(1).toFloat(),r.getDouble(2).toFloat(),r.getDouble(3).toFloat()))
    }
    val reference = schema.getJSONArray("reference")
    profiles = Array(2) { theme ->
      val saved = reference.getJSONObject(theme)
      val level = saved.optDouble("lineLevel", 100.0) / 100.0
      FloatArray(fields.size) { i ->
        val f = fields[i]
        val value = saved.optDouble(f.name, f.initial.toDouble())
        // Match the controller's wire format on cold start without a PC.
        (if (f.name == "whiteLine" || f.name == "blackLine") minOf(100.0, value * level) else value).toFloat()
      }
    }
    // Resolve fixed offsets from the packaged schema, never from the connection.
    val slots = fields.mapIndexed { i, f -> f.name to i }.toMap()
    source = "uniform float knobs[" + fields.size + "];\n" +
      Regex("@([A-Za-z0-9]+)").replace(asset("mint-lab.agsl")) {
        "knobs[" + slots.getValue(it.groupValues[1]) + "]"
      }
    try { RuntimeShader(source) } catch (e: IllegalArgumentException) {
      error = e.message.orEmpty().take(512)
    }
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

  fun sampleOutset(light: Boolean, radius: Float): Float {
    val profile = profiles[if (light) 0 else 1]
    if (profile[fields.indexOfFirst { it.name == "convergence" }] <= 0f) return 0f
    return minOf(112f, radius * profile[fields.indexOfFirst { it.name == "sampleReach" }] + 2f)
  }

  fun blur(light: Boolean, base: Boolean): Float {
    val index = fields.indexOfFirst { it.name == if (base) "frost" else "blur" }
    return profiles[if (light) 0 else 1][index]
  }

  fun shader(view: View, w: Float, h: Float, radius: Float, light: Boolean, base: Boolean,
    selection: Boolean, shade: Boolean, x: Float, y: Float): RuntimeShader? {
    if (error.isNotEmpty()) return null
    return try {
      val shader = views[view] ?: RuntimeShader(source).also {
        if (shade) it.setInputShader("backdrop", LinearGradient(0f,0f,1f,0f,Color.TRANSPARENT,Color.TRANSPARENT, Shader.TileMode.CLAMP))
        views[view] = it
      }
      shader.setFloatUniform("knobs",profiles[if (light) 0 else 1])
      shader.setFloatUniform("size",w,h)
      shader.setFloatUniform("radius",minOf(radius,w/2,h/2))
      shader.setFloatUniform("origin",x,y)
      val pass = when {
        shade -> 1f
        view is LensView && view.labOutset > 0f -> -1f
        else -> 0f
      }
      shader.setFloatUniform("flags",if (light) 0f else 1f,if (base) 1f else 0f,if (selection) 1f else 0f,pass)
      val rail = if (selection && view is LensView) view.railHeightDp else 0f
      shader.setFloatUniform("railHalf",rail * view.resources.displayMetrics.density * .5f)
      shader.setFloatUniform("density",view.resources.displayMetrics.density)
      if (!shade) {
        themes[view] = light
        applied[view] = revision
      }
      shader
    } catch (e: IllegalArgumentException) {
      error = e.message.orEmpty().take(512)
      null
    }
  }
}
