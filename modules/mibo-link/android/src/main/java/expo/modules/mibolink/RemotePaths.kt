package expo.modules.mibolink

import android.os.SystemClock
import okhttp3.Request
import org.json.JSONObject
import java.io.IOException
import java.net.Proxy
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

internal data class Endpoint(val url:String,val fingerprint:String)

/** Only /status is raced. The caller sends an operation to one selected origin exactly once. */
internal object RemotePaths {
  private val io=Executors.newCachedThreadPool()
  private val tunnels=mutableMapOf<String,RemoteTunnel>()
  private val profiles=mutableMapOf<String,RemoteProfile>()
  private val foreground=mutableSetOf<String>()
  private var notifications:String?=null

  @Synchronized fun register(raw:String,background:Boolean):RemoteProfile {
    val p=RemoteProfile(raw)
    if(background) notifications=p.device else foreground.add(p.device)
    update(p)
    return p
  }
  @Synchronized fun update(p:RemoteProfile) {
    if(profiles[p.device]?.revision != p.revision) {
      profiles[p.device]=p
      discard(p.device)
    }
  }
  @Synchronized fun listen(device:String) { notifications=device }
  @Synchronized fun profile(device:String?)=profiles[device]
  @Synchronized fun release(device:String,forget:Boolean=false,background:Boolean=false) {
    if(background || forget) { if(notifications==device)notifications=null }
    if(!background || forget) foreground.remove(device)
    if(device !in foreground && notifications!=device){
      discard(device)
      profiles.remove(device)
    }
  }
  @Synchronized private fun discard(device:String,expected:RemoteTunnel?=null) {
    if(expected!=null && tunnels[device]!==expected)return
    tunnels.remove(device)?.let { stale -> io.execute { stale.stop() } }
  }
  @Synchronized private fun tunnel(p:RemoteProfile):RemoteTunnel {
    check(profiles[p.device]?.revision==p.revision)
    return tunnels.getOrPut(p.device){RemoteTunnel(p)}
  }
  fun path(device:String):String {
    val t=synchronized(this){tunnels[device]} ?: return "remote"
    return runCatching { t.path() }.getOrDefault("remote")
  }

  private fun probe(ep:Endpoint,token:String,host:String,remote:Boolean):Boolean {
    val builder=pinnedMiBoClient(ep.fingerprint).newBuilder()
      .retryOnConnectionFailure(false).followRedirects(false).followSslRedirects(false)
      .callTimeout(if(remote) 2800L else 3500L,TimeUnit.MILLISECONDS)
    if(remote)builder.proxy(Proxy.NO_PROXY)
    val request=Request.Builder().url(ep.url+"/status").header("Authorization","Bearer $token").build()
    return builder.build().newCall(request).execute().use { response->
      // A paired guard may outlive its worker. Its recovery endpoint validates the instance.
      if(response.code==503)return@use true
      if(response.code==401)throw Revoked()
      if(!response.isSuccessful)return@use false
      JSONObject(response.body?.string() ?: "").optJSONObject("result")?.optString("instanceId")==host
    }
  }
  private class Revoked:IOException()
  fun resolve(lan:Endpoint, token:String, p:RemoteProfile, preferRemote:Boolean=false):CompletableFuture<Endpoint>{
    val result=CompletableFuture<Endpoint>()
    val pending=AtomicInteger(2)
    fun attempt(work:()->Unit){
      io.execute {
        try{ work() }
        catch(_:Revoked){ result.complete(lan) }
        catch(_:Exception){ /* independent alternative */ }
        catch(_:LinkageError){ /* local pairing still works without this ABI */ }
        finally{
          if(pending.decrementAndGet()==0)result.completeExceptionally(IOException("暂时无法连接 MiBo 主机"))
        }
      }
    }
    attempt {
      if(preferRemote)Thread.sleep(550)
      if(!result.isDone && probe(lan,token,p.host,false))result.complete(lan)
    }
    attempt {
      if(!preferRemote)Thread.sleep(250)
      val deadline=SystemClock.elapsedRealtime()+11000
      var rebuilt=false
      val began=SystemClock.elapsedRealtime()
      while(!result.isDone && SystemClock.elapsedRealtime()<deadline){
        val t=tunnel(p)
        val observed=t.health.snapshot()
        try{
          val endpoint=t.start()
          if(probe(endpoint,token,p.host,true)){
            t.health.success()
            if(!result.isDone)result.complete(endpoint)
            break
          }
        }catch(e:Revoked){throw e}
        catch(_:Exception){
          // A running JNI instance can still have a dead forwarding path.
        }
        if(!result.isDone && !rebuilt){
          val now=SystemClock.elapsedRealtime()
          val stopped=runCatching{t.failed()}.getOrDefault(false)
          synchronized(this){
            if(!result.isDone && tunnels[p.device]===t &&
              t.health.replace(observed,now,now-began,stopped)){
              android.util.Log.w("MiBoTransport","replace tunnel stopped=$stopped")
              discard(p.device,t)
              rebuilt=true
            }
          }
        }
        if(!result.isDone)Thread.sleep(240)
      }
    }
    return result
  }
  fun background(job:()->Unit){io.execute(job)}
}
