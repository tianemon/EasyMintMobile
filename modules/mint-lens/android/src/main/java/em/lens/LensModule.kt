package em.lens

import android.content.Context
import android.graphics.Shader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.RenderNode
import android.graphics.Color
import android.graphics.PorterDuff
import android.view.View
import android.view.ViewTreeObserver
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.os.Build
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView

class LensModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MintLens")
    View(LensView::class) {
      Prop("targetTag") { view: LensView, tag: Int? -> view.targetTag = tag }
      Prop("composerOptics") { view: LensView, enabled: Boolean -> view.composerOptics = enabled }
      Prop("selection") { view: LensView, enabled: Boolean -> view.selection = enabled }
      Prop("selectionTheme") { view: LensView, theme: String? -> view.selectionTheme = theme }
      Prop("radius") { view: LensView, radius: Float -> view.setRadiusDp(radius) }
    }
    View(ContentEdgeView::class) {
      Name("ContentEdge")
      Prop("topInset") { view: ContentEdgeView, inset: Float -> view.topInset = inset }
      Prop("bottomInset") { view: ContentEdgeView, inset: Float -> view.bottomInset = inset }
      OnViewDidUpdateProps { view -> view.updateMask() }
    }
  }
}

class LensView(context: Context, private val lensAppContext: AppContext) : ExpoView(context, lensAppContext) {
  var targetTag: Int? = null
    set(value) { field = value; invalidate() }
  private var configuredWidth = 0
  private var configuredHeight = 0
  private var configuredRadius = -1f
  private var cornerDp = 0f
  private val targetLocation = IntArray(2)
  private val ownLocation = IntArray(2)
  private var sourceNode: RenderNode? = null
  var composerOptics = false
    set(value) {
      if (field == value) return
      field = value
      configuredWidth = 0
      invalidate()
    }
  var selection = false
  // Theme changes refresh the target layer; both themes use the same optics.
  var selectionTheme: String? = null
    set(value) {
      if (field == value) return
      field = value
      selectionX = Float.NaN
      invalidate()
    }
  private var selectionTarget: View? = null
  private var selectionShader: RuntimeShader? = null
  private var selectionX = Float.NaN
  private var selectionY = Float.NaN
  private var selectionWidth = 0f
  private var selectionHeight = 0f
  private val lensToGlobal = Matrix()
  private val targetToGlobal = Matrix()
  private val globalToTarget = Matrix()
  private val bounds = RectF()
  private val selectionFrame = ViewTreeObserver.OnPreDrawListener {
    if (Build.VERSION.SDK_INT >= 33 && selection) updateSelection()
    true
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(selectionFrame)
  }

  private fun findTarget(): View? = targetTag?.let {
    rootView.findViewById<View>(it) ?: lensAppContext.currentActivity?.findViewById<View>(it)
  }

  @RequiresApi(33)
  private fun updateSelection() {
    val target = findTarget()
    if (target == null || target === this || width == 0 || height == 0 || !isHardwareAccelerated) return
    val density = resources.displayMetrics.density
    if (selectionTarget !== target || configuredWidth != width || configuredHeight != height || configuredRadius != cornerDp) {
      selectionTarget?.setRenderEffect(null)
      selectionTarget = target
      selectionShader = Optics.makeShader(width, height, cornerDp * density, density, context, true)
      configuredWidth = width
      configuredHeight = height
      configuredRadius = cornerDp
      selectionX = Float.NaN
      selectionY = Float.NaN
    }
    val shader = selectionShader ?: return
    // The thumb moves and stretches on the UI thread. Map its actual bounds
    // into the target's coordinates, so the refraction stays attached to the edge.
    lensToGlobal.reset()
    targetToGlobal.reset()
    transformMatrixToGlobal(lensToGlobal)
    target.transformMatrixToGlobal(targetToGlobal)
    if (!targetToGlobal.invert(globalToTarget)) return
    bounds.set(0f, 0f, width.toFloat(), height.toFloat())
    lensToGlobal.mapRect(bounds)
    globalToTarget.mapRect(bounds)
    val w = bounds.width()
    val h = bounds.height()
    if (w <= 0f || h <= 0f) return
    if (selectionX == bounds.left && selectionY == bounds.top && selectionWidth == w && selectionHeight == h) return
    selectionX = bounds.left
    selectionY = bounds.top
    selectionWidth = w
    selectionHeight = h
    val contraction = (1f - w / width).coerceIn(0f, 0.5f)
    val corner = cornerDp * density * (1f - contraction * 0.9f)
    Optics.applyShape(shader, w, h, corner)
    shader.setFloatUniform("origin", selectionX, selectionY)
    target.setRenderEffect(RenderEffect.createRuntimeShaderEffect(shader, "backdrop"))
  }

  init { setWillNotDraw(false) }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    if (selection || Build.VERSION.SDK_INT < 33 || !canvas.isHardwareAccelerated || width == 0 || height == 0) return
    val target = findTarget() ?: return
    if (target === this) return
    val node = sourceNode ?: RenderNode("MintLensBackdrop").also { sourceNode = it }
    target.getLocationOnScreen(targetLocation)
    getLocationOnScreen(ownLocation)
    // Keep pixels beyond the glass silhouette available to the curved rim.
    val padding = (26 * resources.displayMetrics.density).toInt()
    node.setPosition(-padding, -padding, width + padding, height + padding)
    val recording = node.beginRecording(width + padding * 2, height + padding * 2)
    try {
      recording.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR)
      recording.translate((targetLocation[0] - ownLocation[0] + padding).toFloat(), (targetLocation[1] - ownLocation[1] + padding).toFloat())
      target.draw(recording)
    } finally {
      node.endRecording()
    }
    if (configuredWidth != width || configuredHeight != height || configuredRadius != cornerDp) {
      Optics.applyToNode(node, width, height, cornerDp * resources.displayMetrics.density, resources.displayMetrics.density, context, composerOptics)
      configuredWidth = width
      configuredHeight = height
      configuredRadius = cornerDp
    }
    // The enlarged sampling buffer must never paint outside the actual surface.
    canvas.save()
    canvas.clipRect(0, 0, width, height)
    canvas.drawRenderNode(node)
    canvas.restore()
    postInvalidateDelayed(33)
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(selectionFrame)
    if (Build.VERSION.SDK_INT >= 33) selectionTarget?.setRenderEffect(null)
    selectionTarget = null
    selectionShader = null
    sourceNode?.discardDisplayList()
    sourceNode = null
    configuredWidth = 0
    super.onDetachedFromWindow()
  }
  fun setRadiusDp(value: Float) {
    cornerDp = value
    refreshLens()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    refreshLens()
  }

  private fun refreshLens() { invalidate() }

}

@RequiresApi(33)
private object Optics {
  // Only the backdrop layer is sampled. Text and touch targets are siblings above it.
  private var source: String? = null
  private var preset: org.json.JSONObject? = null
  fun makeShader(width: Int, height: Int, radius: Float, dp: Float, context: Context, selection: Boolean, sharedOptics: Boolean = selection): RuntimeShader {
    val materialSource = source ?: context.assets.open("em-liquid-material.agsl")
      .bufferedReader().use { it.readText() }.also { source = it }
    val parameters = preset ?: org.json.JSONObject(context.assets.open("em-liquid-app.json")
      .bufferedReader().use { it.readText() }).getJSONObject("parameters").also { preset = it }
    val shader = RuntimeShader(materialSource)
    shader.setFloatUniform("pixelScale", dp)
    shader.setFloatUniform("selection", if (selection) 1f else 0f)
    shader.setFloatUniform("sharedOptics", if (sharedOptics) 1f else 0f)
    shader.setFloatUniform("origin", 0f, 0f)
    shader.setFloatUniform("padding", (26 * dp).toInt().toFloat())
    applyShape(shader, width.toFloat(), height.toFloat(), radius)
    val uniformNames = listOf(
      "heightRatio",
      "normalStep",
      "sideWidth",
      "sideRim",
      "sideTravel",
      "travel",
      "rimStrength",
      "rimRange",
      "faceScale",
      "dispersion",
      "rimDispersion",
      "darkEdge",
      "brightEdge",
      "edgeCenter",
      "edgeWidth",
      "ior",
      "adaptation",
      "environmentMix",
    )
    for (name in uniformNames) {
      val base = parameters.getDouble(name).toFloat()
      val value = if (!sharedOptics) base else when (name) {
        "travel" -> base * 2.5f
        "rimStrength" -> base * 2.5f
        "dispersion" -> base * 5f
        "rimDispersion" -> base * 8f
        "darkEdge" -> maxOf(base, 0.72f)
        "brightEdge" -> maxOf(base, 0.82f)
        else -> base
      }
      shader.setFloatUniform("u_" + name, value)
    }
    return shader
  }

  fun applyShape(shader: RuntimeShader, width: Float, height: Float, radius: Float) {
    val parameters = requireNotNull(preset)
    shader.setFloatUniform("size", width, height)
    shader.setFloatUniform("radius", radius.coerceAtMost(minOf(width, height) / 2f))
    val bevelWidth = height * parameters.getDouble("bevelRatio").toFloat()
    shader.setFloatUniform("bevel", bevelWidth)
    shader.setFloatUniform("refractionWidth", bevelWidth * parameters.getDouble("width").toFloat())
  }

  fun applyToNode(node: RenderNode, width: Int, height: Int, radius: Float, dp: Float, context: Context, sharedOptics: Boolean) {
    val shader = makeShader(width, height, radius, dp, context, false, sharedOptics)
    val lens = RenderEffect.createRuntimeShaderEffect(shader, "backdrop")
    val blurRadius = if (radius < 1f) 8 * dp else requireNotNull(preset).getDouble("blur").toFloat() * dp
    val blur = RenderEffect.createBlurEffect(blurRadius, blurRadius, Shader.TileMode.CLAMP)
    node.setRenderEffect(RenderEffect.createChainEffect(lens, blur))
  }
}
