package expo.modules.mibolink

import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.TimeUnit
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Test

class MiBoPoolTest {
  @Test fun burstReusesSocketButClientClosesBeforeHostIdleDeadline() {
    val client = pinnedMiBoClient("0".repeat(64))
    assertFalse(client.retryOnConnectionFailure)
    ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { server ->
      server.soTimeout = 3000
      val request = Request.Builder().url("http://127.0.0.1:${server.localPort}/status").build()
      val sender = java.util.concurrent.Executors.newSingleThreadExecutor()
      try {
        val sent = sender.submit {
          repeat(2) {
            client.newBuilder().callTimeout(3, TimeUnit.SECONDS).build().newCall(request).execute().use {
              assertEquals("ok", it.body?.string())
            }
          }
        }
        server.accept().use { socket ->
          val reader = socket.getInputStream().bufferedReader()
          socket.soTimeout = 3000
          repeat(2) {
            assertEquals("GET /status HTTP/1.1", reader.readLine())
            while (!reader.readLine().isNullOrEmpty()) Unit
            socket.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok".toByteArray())
          }
          sent.get(3, TimeUnit.SECONDS)
          socket.soTimeout = 5000
          assertEquals(-1, reader.read())
        }
      } finally {
        sender.shutdownNow()
        client.connectionPool.evictAll()
      }
    }
  }
}
