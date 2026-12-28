package expo.modules.mibolink

/** Shared by the notification and foreground probes of one tunnel. */
internal class TunnelHealth {
  private var successes = 0L
  private var firstFailure: Long? = null
  @Synchronized fun snapshot() = successes
  @Synchronized fun success() {
    successes++
    firstFailure = null
  }

  @Synchronized fun replace(observed: Long, now: Long, elapsed: Long, stopped: Boolean): Boolean {
    // Another probe succeeded while this one was in flight.
    if (observed != successes) return false
    if (stopped) return true
    if (firstFailure == null) firstFailure = now - elapsed
    // Give a cold tunnel a full discovery window; recover an established one sooner.
    return now - firstFailure!! >= (if (successes == 0L) 11000L else 4000L)
  }
}
