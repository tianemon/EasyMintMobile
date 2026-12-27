package em.lens

import android.content.Context
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.view.View
import androidx.annotation.RequiresApi
import org.json.JSONObject
import java.util.WeakHashMap

/** Shared renderer. Ordinary builds use only the packaged light and dark profiles. */
@RequiresApi(33)
internal abstract class GlassMaterial {
  protected open fun onReady() = Unit
  protected data class Field(val name: String, val lo: Float, val hi: Float, val initial: Float)
  protected val fields = mutableListOf<Field>()
  protected val views = WeakHashMap<View, RuntimeShader?>()
  protected val themes = WeakHashMap<View, Boolean>()
  protected val applied = WeakHashMap<View, Int>()
  private var source = ""
  protected var error = ""
  protected lateinit var profiles: Array<FloatArray>
  var revision = 0
    protected set

  fun watch(view: View) {
    if (source.isEmpty()) {
      load(view.context)
      onReady()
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
