package em.lens

import android.graphics.RuntimeShader
import android.view.View

/** Ordinary builds have no transport, parameter storage or lab shader. */
@Suppress("UNUSED_PARAMETER")
internal object LensLab {
  const val enabled = false
  val probe: Map<String, Int> get() = emptyMap()
  var probeListener: ((Map<String, Int>) -> Unit)? = null
  const val revision = -1
  fun watch(view: View) = Unit
  fun forget(view: View) = Unit
  fun sampleOutset(light: Boolean, radius: Float) = 0f
  fun blur(light: Boolean, base: Boolean) = 0f
  fun shader(view: View, w: Float, h: Float, radius: Float, light: Boolean, base: Boolean,
    selection: Boolean, shade: Boolean, x: Float, y: Float): RuntimeShader? = null
}
