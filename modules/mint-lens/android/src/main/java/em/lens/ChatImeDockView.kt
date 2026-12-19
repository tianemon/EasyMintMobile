package em.lens

import android.content.Context
import android.os.Build
import android.os.Trace
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsAnimation
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference

/** The keyboard and the two chat planes share the platform's UI-thread animation clock. */
class ChatImeDockView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val sync = if (Build.VERSION.SDK_INT >= 30) ImeSync(this) else null
  var tabInsetDp = 0f
    set(value) {
      field = value
      sync?.update()
    }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    sync?.attach()
  }

  override fun onDetachedFromWindow() {
    sync?.detach()
    super.onDetachedFromWindow()
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    // Yoga owns the child's layout, like the other Expo views in this module.
    sync?.update()
  }

  override fun onVisibilityChanged(changedView: View, visibility: Int) {
    super.onVisibilityChanged(changedView, visibility)
    if (visibility == VISIBLE) sync?.refresh()
  }

  override fun onApplyWindowInsets(insets: WindowInsets): WindowInsets {
    sync?.onInsets(insets)
    return super.onApplyWindowInsets(insets)
  }

  @RequiresApi(30)
  private class ImeSync(private val host: ChatImeDockView) :
    WindowInsetsAnimation.Callback(WindowInsetsAnimation.Callback.DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
    private val animations = mutableSetOf<WindowInsetsAnimation>()
    private val location = IntArray(2)
    private var imeBottom = 0
    private var restingBottom: Int? = null
    private var windowBottom: Int? = null
    private var safeBottom = 0
    private val planes = arrayOf("chat-ime-transcript", "chat-ime-dock")
    private val targets = arrayOfNulls<WeakReference<View>>(planes.size)

    fun attach() {
      host.setWindowInsetsAnimationCallback(this)
      updateWindowBounds()
      refresh()
      host.requestApplyInsets()
    }

    fun detach() {
      host.setWindowInsetsAnimationCallback(null)
      animations.clear()
      restingBottom = null
      windowBottom = null
      imeBottom = 0
      targets.indices.forEach {
        targets[it]?.get()?.translationY = 0f
        targets[it] = null
      }
    }

    fun refresh() {
      host.rootWindowInsets?.let(::onInsets)
    }

    fun onInsets(insets: WindowInsets) {
      // End-state insets arrive before the first animation frame. Keep the starting geometry.
      if (animations.isNotEmpty()) return
      updateWindowBounds()
      safeBottom = insets.getInsetsIgnoringVisibility(
        WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
      ).bottom
      imeBottom = insets.getInsets(WindowInsets.Type.ime()).bottom
      update()
    }

    private fun updateWindowBounds() {
      // WindowManager can cross Binder. Read bounds at lifecycle/insets boundaries, not at 120 Hz.
      windowBottom = host.appContext.currentActivity?.windowManager?.currentWindowMetrics?.bounds?.bottom
    }

    override fun onPrepare(animation: WindowInsetsAnimation) {
      if (animation.typeMask and WindowInsets.Type.ime() != 0) {
        update()
        animations.add(animation)
      }
    }

    override fun onProgress(insets: WindowInsets, runningAnimations: MutableList<WindowInsetsAnimation>): WindowInsets {
      if (runningAnimations.any { it.typeMask and WindowInsets.Type.ime() != 0 }) {
        imeBottom = insets.getInsets(WindowInsets.Type.ime()).bottom
        update(trace = true)
      }
      return insets
    }

    override fun onEnd(animation: WindowInsetsAnimation) {
      if (animations.remove(animation) && animations.isEmpty()) refresh()
    }

    fun update(trace: Boolean = false) {
      if (!host.isShown || host.height <= 0) return
      val bottom = windowBottom ?: return
      host.getLocationOnScreen(location)
      val viewportBottom = location[1] + host.height
      if (imeBottom == 0 && animations.isEmpty()) restingBottom = viewportBottom
      val tab = host.tabInsetDp * host.resources.displayMetrics.density
      val offset = chatImeOffset(
        viewportBottom, restingBottom ?: (bottom - safeBottom),
        bottom, imeBottom, tab, animations.isNotEmpty()
      )
      for (i in planes.indices) {
        val cached = targets[i]?.get()
        // RN's View testID is also its Android View tag. Scope the lookup to this chat.
        val plane = if (cached?.isAttachedToWindow == true) cached else host.findViewWithTag<View>(planes[i])
        if (plane == null) continue
        if (plane !== cached) targets[i] = WeakReference(plane)
        if (plane.translationY != offset) plane.translationY = offset
      }
      if (trace && Trace.isEnabled()) {
        Trace.setCounter("EasyMint.chatImeInset", imeBottom.toLong())
        Trace.setCounter("EasyMint.chatImeShift", offset.toLong())
      }
    }
  }
}

/** In one coordinate space, subtract any resize the OS has already applied. */
internal fun chatImeOffset(viewportBottom: Int, restingBottom: Int, windowBottom: Int, imeBottom: Int,
  tab: Float, animating: Boolean): Float {
  if (imeBottom <= 0 && !animating) return 0f
  val closedDockBottom = restingBottom - tab
  val liveDockBottom = if (imeBottom > 0) minOf(closedDockBottom, (windowBottom - imeBottom).toFloat()) else closedDockBottom
  return liveDockBottom - (viewportBottom - tab)
}
