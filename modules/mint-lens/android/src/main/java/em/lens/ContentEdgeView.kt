package em.lens

import android.content.Context
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.os.Build
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** Masks only its children; the background and navigation are sibling layers. */
class ContentEdgeView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var topInset = 0f
  var bottomInset = 0f
  var fadeWidth = 22f

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    updateMask()
  }

  fun updateMask() {
    if (Build.VERSION.SDK_INT < 33) return
    if (height <= 0 || (topInset <= 0f && bottomInset <= 0f)) {
      setRenderEffect(null)
      return
    }
    val density = resources.displayMetrics.density
    val fade = fadeWidth.coerceAtLeast(1f) * density
    val shader = RuntimeShader(MATERIAL)
    shader.setFloatUniform("topEdge", if (topInset > 0f) topInset * density else -fade)
    shader.setFloatUniform("bottomEdge", if (bottomInset > 0f) (height - bottomInset * density).coerceAtLeast(0f) else height + fade)
    shader.setFloatUniform("fadeWidth", fade)
    setRenderEffect(RenderEffect.createRuntimeShaderEffect(shader, "content"))
  }

  private companion object {
    const val MATERIAL = """
      uniform shader content;
      uniform float topEdge;
      uniform float bottomEdge;
      uniform float fadeWidth;
      half4 main(float2 p) {
        float top = smoothstep(topEdge, topEdge + fadeWidth, p.y);
        float bottom = 1.0 - smoothstep(bottomEdge - fadeWidth, bottomEdge, p.y);
        float alpha = min(top, bottom);
        // Boost the fade by 50% through its midpoint, then ease to opaque
        // without a hard clipping line. Both branches meet at slope 1.5.
        float tail = 1.0 - alpha;
        float opacity = alpha <= 0.5 ? 1.5 * alpha : 1.0 - 2.0 * tail * tail * tail;
        return content.eval(p) * half(opacity);
      }
    """
  }
}
