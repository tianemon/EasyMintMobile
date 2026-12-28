package expo.modules.mibolink

import com.easytier.jni.EasyTierJNI
import java.net.InetAddress
import java.net.ServerSocket
import java.util.UUID
import org.json.JSONObject

internal class RemoteProfile(raw: String) {
  private val json = JSONObject(raw)
  val device = UUID.fromString(json.getString("deviceId")).toString()
  val host = UUID.fromString(json.getString("instanceId")).toString()
  val revision = UUID.fromString(json.getString("revision")).toString()
  val pin = json.getString("fingerprint")
  private val secret = json.getString("secret")
  private val network = json.getString("network")
  private val port = json.getInt("port")
  private val peers = json.getJSONArray("peers").let { values -> List(values.length()) { values.getString(it) } }
  init {
    require(json.getInt("version") == 1 && port in 1024..65535)
    require(listOf(secret,network,pin).all { it.matches(Regex("[0-9a-f]{64}")) })
    require(peers.isNotEmpty() && peers.all { it.matches(Regex("tcp://[a-z0-9.-]+:11010")) })
  }
  fun toml(name: String, localPort: Int) = buildString {
    appendLine("instance_name = \"$name\"")
    appendLine("instance_id = \"${UUID.randomUUID()}\"")
    appendLine("hostname = \"mobile\"")
    appendLine("ipv4 = \"10.197.89.2\"")
    appendLine("listeners = []")
    appendLine("tcp_whitelist = [\"0\"]")
    appendLine("udp_whitelist = [\"0\"]")
    appendLine("[network_identity]")
    appendLine("network_name = \"$network\"")
    appendLine("network_secret = \"$secret\"")
    peers.forEach { appendLine("[[peer]]\nuri = \"$it\"") }
    appendLine("[[port_forward]]")
    appendLine("bind_addr = \"127.0.0.1:$localPort\"")
    appendLine("dst_addr = \"10.197.89.1:$port\"")
    appendLine("proto = \"tcp\"")
    appendLine("[flags]")
    appendLine("no_tun = true")
    appendLine("disable_upnp = true")
    appendLine("bind_device = false")
    appendLine("relay_network_whitelist = \"\"")
    appendLine("disable_relay_data = true")
    appendLine("relay_all_peer_rpc = false")
    appendLine("enable_encryption = true")
    appendLine("disable_quic_input = true")
    appendLine("disable_kcp_input = true")
  }
}

internal class RemoteTunnel(val profile: RemoteProfile) {
  val health = TunnelHealth()
  private val name = "mobile-" + UUID.randomUUID()
  private var port = 0
  @Volatile private var closed = false
  @Synchronized fun start(): Endpoint {
    check(!closed)
    if (port == 0) {
      val local = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
      check(EasyTierJNI.runNetworkInstance(profile.toml(name,local)) == 0)
      port = local
    }
    return Endpoint("https://127.0.0.1:$port",profile.pin)
  }

  private fun info(): JSONObject? {
    if (closed || port == 0) return null
    val raw = EasyTierJNI.collectNetworkInfos(64) ?: return null
    return JSONObject(raw).optJSONObject("map")?.optJSONObject(name)
  }
  fun failed(): Boolean {
    val snapshot = info() ?: return closed || port == 0
    return !snapshot.optBoolean("running",true) || (!snapshot.isNull("error_msg") && snapshot.optString("error_msg").isNotBlank())
  }
  fun path(): String {
    val routes = info()?.optJSONArray("routes") ?: return "remote"
    for (i in 0 until routes.length()) {
      val route = routes.getJSONObject(i)
      if (route.optString("hostname") != "MiBo") continue
      return when (route.optInt("cost")) {
        1 -> "direct"
        in 2..Int.MAX_VALUE -> "relay"
        else -> "remote"
      }
    }
    return "remote"
  }
  @Synchronized fun stop() {
    closed = true
    if (port != 0) {
      runCatching { EasyTierJNI.deleteNetworkInstance(name) }
      port = 0
    }
  }
}
