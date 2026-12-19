package em.connectionocr

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread

private const val REQUEST = 4181
private const val LIMIT = 12 * 1024 * 1024

class ConnectionOcrModule : Module() {
  private val pending = AtomicReference<Promise?>()

  override fun definition() = ModuleDefinition {
    Name("ConnectionOcr")
    AsyncFunction("pickAndRead") { promise: Promise ->
      if (!pending.compareAndSet(null, promise)) {
        promise.reject("E_BUSY", "Busy", null)
        return@AsyncFunction
      }
      try {
        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE)
          type = "image/*"
          putExtra(Intent.EXTRA_LOCAL_ONLY, true)
        }
        appContext.throwingActivity.startActivityForResult(intent, REQUEST)
      } catch (_: Exception) {
        pending.compareAndSet(promise, null)
        promise.reject("E_PICK", "Unavailable", null)
      }
    }
    OnActivityResult { activity, (request, result, intent) ->
      if (request != REQUEST) return@OnActivityResult
      val promise = pending.get() ?: return@OnActivityResult
      val uri = intent?.data
      if (result != Activity.RESULT_OK || uri == null) {
        pending.compareAndSet(promise, null)
        promise.resolve(null)
        return@OnActivityResult
      }
      val resolver = activity.applicationContext.contentResolver
      thread(name = "connection-ocr") {
        try {
          val rows = read(resolver, uri)
          if (pending.compareAndSet(promise, null)) promise.resolve(rows)
        } catch (_: Exception) {
          if (pending.compareAndSet(promise, null)) promise.reject("E_OCR", "Unavailable", null)
        }
      }
    }
    OnDestroy { pending.set(null) }
  }

  // Read a one-time content grant directly. No file copy, persisted grant, URI or image in JS.
  private fun read(resolver: ContentResolver, uri: Uri): List<Map<String, Any>> {
    require(uri.scheme == ContentResolver.SCHEME_CONTENT)
    val bytes = requireNotNull(resolver.openInputStream(uri)).use { stream ->
      val out = ByteArrayOutputStream()
      val buf = ByteArray(16384)
      while (true) {
        val n = stream.read(buf)
        if (n < 0) break
        require(n > 0 && out.size() + n <= LIMIT)
        out.write(buf, 0, n)
      }
      out.toByteArray()
    }
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
    require(size.outWidth in 1..6000 && size.outHeight in 1..6000 && size.outWidth.toLong() * size.outHeight <= 10_000_000)
    val image = requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
    bytes.fill(0)
    val recognizer = TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())
    try {
      val result = Tasks.await(recognizer.process(InputImage.fromBitmap(image, 0)), 12, TimeUnit.SECONDS)
      return result.textBlocks.flatMap { it.lines }.take(501).mapNotNull { line ->
        val box = line.boundingBox ?: return@mapNotNull null
        mapOf("x" to box.left, "y" to box.top, "width" to box.width(), "height" to box.height(),
          "text" to line.text, "confidence" to line.confidence.toDouble() * 100)
      }
    } finally {
      recognizer.close()
      image.recycle()
    }
  }
}
