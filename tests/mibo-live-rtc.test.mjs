import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rtcControl} from '../src/mibo/live-rtc.ts';
test('Android negotiates through JSON once; media track and control channel have separate lifetimes',async()=>{
  const sdp='v=0\r\nm=audio 9\r\nm=application 9\r\na=candidate:x';
  const handlers={},sent=[],requests=[],track={enabled:true};let release=0,peerClosed=0,resolved;
  const connected=new Promise(r=>resolved=r);
  const dc={readyState:'open',addEventListener:(k,f)=>handlers[k]=f,send:t=>sent.push(t),close(){}};
  const pc={iceGatheringState:'complete',localDescription:{sdp},createDataChannel:n=>{assert.equal(n,'oai-events');return dc;},addEventListener(){},addTrack(t){assert.equal(t,track);},createOffer:async()=>({sdp}),setLocalDescription:async()=>{},setRemoteDescription:async d=>{assert.equal(d.sdp,sdp);resolved();},close:()=>peerClosed++};
  const socket=rtcControl('example',{peer:()=>pc,mic:async()=>({getAudioTracks:()=>[track],release:()=>release++}),fetch:async(u,opts)=>{requests.push(JSON.parse(opts.body));return {ok:true,json:async()=>({session:{id:'real'},transport:{sdp}})};}},()=>{});
  socket.onopen=()=>socket.send(JSON.stringify({type:'session.start',session:{model:'gpt-live-1.1',audio:{output:{voice:'marin'}}}}));
  await connected;assert.deepEqual(requests,[{session:{model:'gpt-live-1.1',audio:{output:{voice:'marin'}}},transport:{type:'webrtc',sdp}}]);assert.equal(sent.length,0);
  const received=[];socket.onmessage=e=>received.push(JSON.parse(e.data));
  for(const id of ['wrong','real'])handlers.message({data:JSON.stringify({type:'session.started',session:{id}})});
  assert.equal(received.length,1);
  socket.mute(true);assert.equal(track.enabled,false);socket.mute(false);assert.equal(track.enabled,true);
  socket.send('{"type":"session.close"}');assert.deepEqual(sent,['{"type":"session.close"}']);
  socket.close();socket.close();assert.equal(release,1);assert.equal(peerClosed,1);
});
test('old Android WS preferences do not replace credentials or change the RTC-only connection',async()=>{
 const {createLocalVoiceStore}=await import('../src/mibo/voice-settings.ts');
 const prefix='easymint.mibo.device-voice.v1.',values=new Map([[prefix+'openai.transport','websocket']]);
 const store=createLocalVoiceStore({get:async k=>values.get(k)??null,set:async(k,v)=>values.set(k,v),remove:async k=>values.delete(k)});
 await store.saveCredential('openai','sk-fixture-openai');assert.equal((await store.connection()).apiKey,'sk-fixture-openai');
 assert.equal('rtc' in (await store.connection()),false);assert.equal('setRtc' in store,false);assert.equal(values.has(prefix+'openai.transport'),false);
});
test('Qwen RTC: signal offers and tool events on control WS; gated mic, one transcript source, no PCM',async()=>{
 const sdp='v=0\r\nm=audio 9\r\nm=application 9\r\nm=video 9\r\na=candidate:1';
 const callbacks={},events=[],frames=[];let resolveOffer;const offered=new Promise(r=>resolveOffer=r);
 const ws={readyState:1,send:text=>{const d=JSON.parse(text);frames.push(d);if(d.type==='session.update')resolveOffer();return true;},close(){}};
 const track={enabled:true},dc={readyState:'connecting',addEventListener(k,f){callbacks[k]=f;},close(){}};
 const pc={connectionState:'connecting',iceGatheringState:'complete',localDescription:{sdp},createDataChannel:()=>dc,
   addEventListener:(k,f)=>callbacks['pc'+k]=f,addTrack:t=>assert.equal(t.enabled,false),
   addTransceiver:(kind,init)=>assert.deepEqual([kind,init],['video',{direction:'recvonly'}]),createOffer:async()=>({sdp}),setLocalDescription:async()=>{},setRemoteDescription:async d=>assert.equal(d.type,'answer'),getStats:async()=>[],close(){}};
 const rtc=rtcControl('not-posted',{peer:()=>pc,mic:async()=>({getAudioTracks:()=>[track],release(){}}),fetch:()=>assert.fail('No HTTP SDP for Qwen')},()=>{},ws);
 rtc.onopen=()=>rtc.send(JSON.stringify({type:'session.update',event_id:'event',session:{model:'qwen-audio-4.0-realtime-preview',delegation:{type:'client'}}}));
 rtc.onmessage=e=>events.push(JSON.parse(e.data));ws.onopen();await offered;
 assert.deepEqual(frames[0].session.transport,{type:'rtc',sdp});
 assert.equal(track.enabled,false);assert.equal(callbacks.message,undefined);
 ws.onmessage({data:JSON.stringify({type:'session.updated',session:{...frames[0].session,transport:{type:'rtc',sdp}}})});await Promise.resolve();
 assert.equal(events.length,0);dc.readyState='open';callbacks.open();assert.equal(events.length,0);
 pc.connectionState='connected';callbacks.pcconnectionstatechange();assert.equal(track.enabled,true);assert.equal(events[0].type,'session.updated');
 ws.onmessage({data:'{"type":"session.output_transcript.delta","delta":"hello"}'});assert.equal(events.length,2);
 rtc.send('{"type":"session.commentary.append","content":"done"}');rtc.send('{"type":"session.close"}');
 assert.deepEqual(frames.map(x=>x.type),['session.update','session.commentary.append','session.close']);rtc.close();
});
