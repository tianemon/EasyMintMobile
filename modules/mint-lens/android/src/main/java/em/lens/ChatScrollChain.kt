package em.lens

import android.graphics.Rect
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.ScrollView
import com.facebook.react.uimanager.events.NativeGestureUtil
import kotlin.math.abs
import kotlin.math.roundToInt

/** A normal inner scroll and an inverted transcript consume opposite native deltas.
 * Hit test once, then give only unconsumed pixels to the next viewport. */
internal class ChatScrollChain(private val host: ViewGroup) {
  private val config = ViewConfiguration.get(host.context)
  private val bounds = Rect()
  private val chain = mutableListOf<ScrollView>()
  private var velocity: VelocityTracker? = null
  private var startX = 0f
  private var lastY = 0f
  private var dragging = false

  private fun collect(parent: ViewGroup, x: Int, y: Int) {
    for (i in parent.childCount - 1 downTo 0) {
      val child = parent.getChildAt(i) as? ViewGroup ?: continue
      if (!child.isShown || !child.getGlobalVisibleRect(bounds) || !bounds.contains(x,y)) continue
      collect(child, x, y)
      if (child is ScrollView && (child.canScrollVertically(1) || child.canScrollVertically(-1))) chain.add(child)
      if (chain.isNotEmpty()) break
    }
  }

  fun begin(list: ScrollView, event: MotionEvent) {
    clear()
    collect(list, event.rawX.toInt(), event.rawY.toInt())
    if (chain.isEmpty()) return
    chain.add(list)
    startX = event.rawX
    lastY = event.rawY
    velocity = VelocityTracker.obtain().also { it.addMovement(event) }
  }

  fun dispatch(event: MotionEvent, cancelChildren: () -> Unit): Boolean {
    val tracker = velocity ?: return false
    tracker.addMovement(event)
    if (event.actionMasked == MotionEvent.ACTION_MOVE && event.pointerCount == 1) {
      var dy = lastY - event.rawY
      if (!dragging) {
        val dx = abs(event.rawX - startX)
        val slop = config.scaledTouchSlop
        if (maxOf(dx,abs(dy)) <= slop) return false
        if (dx >= abs(dy)) { clear(); return false }
        dragging = true
        cancelChildren()
        host.parent?.requestDisallowInterceptTouchEvent(true)
        NativeGestureUtil.notifyNativeGestureStarted(host,event)
        dy -= if (dy > 0) slop else -slop
      }
      lastY = event.rawY
      var remaining = dy.roundToInt()
      for (view in chain) {
        if (remaining == 0) break
        if (!view.isAttachedToWindow) continue
        val sign = if (view === chain.last()) -1 else 1
        val old = view.scrollY
        view.scrollBy(0, remaining * sign)
        remaining -= (view.scrollY - old) * sign
      }
      return true
    }
    if (event.actionMasked == MotionEvent.ACTION_DOWN) return false
    val consumed = dragging
    if (dragging) {
      if (event.actionMasked == MotionEvent.ACTION_UP) {
        tracker.computeCurrentVelocity(1000, config.scaledMaximumFlingVelocity.toFloat())
        val speed = -tracker.yVelocity.roundToInt()
        if (abs(speed) >= config.scaledMinimumFlingVelocity) for (view in chain) {
          val v = if (view === chain.last()) -speed else speed
          if (view.isAttachedToWindow && view.canScrollVertically(v)) { view.fling(v); break }
        }
      }
      NativeGestureUtil.notifyNativeGestureEnded(host,event)
      host.parent?.requestDisallowInterceptTouchEvent(false)
    }
    clear()
    return consumed
  }

  fun clear() {
    velocity?.recycle()
    velocity = null
    chain.clear()
    dragging = false
  }
}
