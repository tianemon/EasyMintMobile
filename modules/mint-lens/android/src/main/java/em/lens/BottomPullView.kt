package em.lens

import android.animation.ValueAnimator
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.accessibility.AccessibilityManager
import android.view.animation.PathInterpolator
import android.widget.ScrollView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import kotlin.math.exp

/** 只计到达边界后手指继续上拉的距离，不能把之前滚过的内容算进拉伸量。 */
internal class BottomPullGesture(private val slop: Float, private val limit: Float) {
  private var startX = 0f
  private var startY = 0f
  private var edgeY = 0f
  private var vertical = false
  private var active = false

  fun begin(x: Float, y: Float) {
    startX = x
    startY = y
    edgeY = y
    vertical = false
    active = true
  }

  fun move(x: Float, y: Float, atBottom: Boolean): Float {
    if (!active) return 0f
    if (!vertical) {
      val dx = abs(x - startX)
      val dy = abs(y - startY)
      if (maxOf(dx, dy) <= slop) return 0f
      if (dx >= dy) {
        active = false
        return 0f
      }
      vertical = true
    }
    if (!atBottom || y > edgeY) {
      edgeY = y
      return 0f
    }
    val pull = (edgeY - y - slop).coerceAtLeast(0f)
    // 接触时约 1:4 的阻尼，长距离拖动逐渐饱和。
    return limit * (1f - exp(-pull / (4f * limit)))
  }
}

/** 常规列表仅观察底部拉伸。倒置会话中，从可滚动内容起手时协调内外位移。 */
class BottomPullView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var inverted = false
  var pullEnabled = true
  private val gesture = BottomPullGesture(
    ViewConfiguration.get(context).scaledTouchSlop.toFloat(), 18f * resources.displayMetrics.density
  )
  private val accessibility = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
  private var list: ScrollView? = null
  private var pulling = false
  private val chatScroll = ChatScrollChain(this)

  // 下拉刷新的 FlatList 外面还有 SwipeRefreshLayout，找到第一层纵向列表就停。
  private fun outerList(parent: ViewGroup): ScrollView? {
    for (i in 0 until parent.childCount) {
      val child = parent.getChildAt(i)
      if (child is ScrollView) return child
      if (child is ViewGroup) outerList(child)?.let { return it }
    }
    return null
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (inverted && event.actionMasked == MotionEvent.ACTION_DOWN && !accessibility.isTouchExplorationEnabled) {
      outerList(this)?.let { chatScroll.begin(it, event) }
    }
    if (inverted && chatScroll.dispatch(event) {
        val cancel = MotionEvent.obtain(event)
        cancel.action = MotionEvent.ACTION_CANCEL
        super.dispatchTouchEvent(cancel)
        cancel.recycle()
        releasePull()
      }) return true
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        val motion = if (Build.VERSION.SDK_INT >= 26) ValueAnimator.areAnimatorsEnabled()
          else Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
        list = if (pullEnabled && motion && !accessibility.isTouchExplorationEnabled) outerList(this) else null
        gesture.begin(event.rawX, event.rawY)
      }
      MotionEvent.ACTION_MOVE -> list?.let { scroll ->
        if (!pullEnabled || !scroll.isAttachedToWindow || event.pointerCount != 1) {
          releasePull()
        } else {
          // RN 在 Android 用 scale(-1) 翻转聊天列表，视觉底部对应原生起点。
          val end = if (inverted) -1 else 1
          val atBottom = !scroll.canScrollVertically(end) && scroll.canScrollVertically(-end)
          val distance = gesture.move(event.rawX, event.rawY, atBottom)
          if (distance > 0f) {
            if (!pulling) animate().cancel()
            pulling = true
            translationY = -distance
          } else if (pulling) {
            settle()
          }
        }
      }
      MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_UP -> releasePull()
    }
    return super.dispatchTouchEvent(event)
  }

  private fun releasePull() {
    list = null
    if (pulling) settle()
  }

  private fun settle() {
    pulling = false
    animate().translationY(0f).setDuration(230).setInterpolator(returnCurve).start()
  }

  override fun onDetachedFromWindow() {
    chatScroll.clear()
    list = null
    pulling = false
    animate().cancel()
    translationY = 0f
    super.onDetachedFromWindow()
  }

  private companion object {
    val returnCurve = PathInterpolator(0.20f, 0.80f, 0.26f, 1f)
  }
}
