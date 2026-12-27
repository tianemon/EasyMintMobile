package em.lens

import androidx.annotation.RequiresApi

@RequiresApi(33)
internal object LensLab : GlassMaterial() {
  const val enabled = false
  val probe: Map<String, Int> get() = emptyMap()
  var probeListener: ((Map<String, Int>) -> Unit)? = null
}
