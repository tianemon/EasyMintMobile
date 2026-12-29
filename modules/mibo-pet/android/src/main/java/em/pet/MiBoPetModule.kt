package em.pet

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.webkit.*
import org.json.JSONObject
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

class MiBoPetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MiBoPet")
    View(MiBoPetView::class) {
      Events("onPlaying", "onUnavailable")
      Prop("cue") { view: MiBoPetView, cue: String -> view.cue = cue }
      Prop("character") { view: MiBoPetView, id: String -> view.character = id }
      OnViewDidUpdateProps { view -> view.syncCue() }
      OnViewDestroys { view -> view.close() }
    }
  }
}

// Serve only these exact APK entries. No user URLs, filesystem, cookies, native JS
// interface, conversation text or unvalidated model output ever cross this boundary.
private const val ROOT = "https://appassets.androidplatform.net/em-pet/"
private val characters = setOf("maid", "energy", "overtime", "builder", "teacher", "catgirl")
private val assetsByUrl = mapOf(
  ROOT + "index.html" to ("text/html" to "index.html"),
  ROOT + "stage.js" to ("application/javascript" to "stage.js"),
) + characters.associate { ROOT + "$it.glb" to ("model/gltf-binary" to "$it.glb") }

@SuppressLint("SetJavaScriptEnabled")
class MiBoPetView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onPlaying by EventDispatcher<Unit>()
  private val onUnavailable by EventDispatcher<Unit>()
  private var browser: WebView? = null
  private var ready = false
  private var loading = false
  private var failed = false
  var character = "maid"
  var cue = ""
  private var requested = ""

  // React keys the native surface by character. Wait for both props before loading.
  fun syncCue() {
    if (cue.isEmpty() || requested == cue) return
    requested = cue
    if (!loading) {
      if (character !in characters) return fail()
      loading = true
      browser?.loadUrl(ROOT + "index.html#" + character)
    } else play()
  }

  init {
    try {
      val engine = WebView(context)
      browser = engine
      engine.apply {
        setBackgroundColor(Color.TRANSPARENT)
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        isFocusable = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        settings.apply {
          javaScriptEnabled = true
          allowFileAccess = false
          allowContentAccess = false
          cacheMode = WebSettings.LOAD_NO_CACHE
          mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
          override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val file = assetsByUrl[request.url.toString().substringBefore('#')]
            if (file != null && request.method == "GET") {
              val data = runCatching { context.assets.open("em-pet/" + file.second) }.getOrNull()
              if (data != null) return WebResourceResponse(file.first, null, data)
            }
            return WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), null)
          }
          override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            fail()
            close()
            return true
          }
        }
        webChromeClient = object : WebChromeClient() {
          override fun onReceivedTitle(view: WebView, title: String?) {
            when (title) {
              "ready" -> if (!ready) { ready = true; play() }
              "error" -> fail()
            }
          }
        }
      }
      addView(engine, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    } catch (_: RuntimeException) {
      post { fail() }
    }
  }

  private fun play() {
    if (!ready || failed || cue.isEmpty()) return
    val action = cue
    if (action !in setOf("working", "idle", "wave", "still", "catch", "wipe") &&
      (!action.startsWith("score:") || action.length > 16384)) return fail()
    browser?.evaluateJavascript("window.play(${JSONObject.quote(action)})") { result ->
      if (browser != null && cue == action && !failed) {
        if (result == "true") onPlaying(Unit) else fail()
      }
    }
  }

  private fun fail() {
    if (failed) return
    failed = true
    onUnavailable(Unit)
  }

  fun close() {
    val engine = browser ?: return
    browser = null
    removeView(engine)
    engine.destroy()
  }
}
