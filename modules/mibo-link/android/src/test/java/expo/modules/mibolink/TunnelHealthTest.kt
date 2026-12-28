package expo.modules.mibolink

import org.junit.Assert.*
import org.junit.Test

class TunnelHealthTest {
  @Test fun slowStartupAndStaleTunnelHaveDifferentRecoveryWindows() {
    val t=TunnelHealth()
    assertFalse(t.replace(0,5000,5000,false))
    assertTrue(t.replace(0,11000,11000,false))
    t.success()
    assertFalse(t.replace(1,12000,500,false))
    assertTrue(t.replace(1,15500,4000,false))
  }

  @Test fun anotherProbeCanRescueTheSharedTunnel() {
    val t=TunnelHealth()
    val before=t.snapshot()
    t.success()
    assertFalse(t.replace(before,15000,15000,true))
    assertFalse(t.replace(t.snapshot(),16000,700,false))
    assertTrue(t.replace(t.snapshot(),16100,800,true))
  }
}
