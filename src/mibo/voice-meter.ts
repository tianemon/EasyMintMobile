/** Input levels are linear RMS, independent of the system output volume. */
export function displayLevel(rms:number){
  return Number.isFinite(rms)?Math.min(1,.89*Math.log1p(18*Math.max(0,rms-.003))/Math.log(7)):0;
}

export const voiceMeterBars = 21;
export const voiceMeterMaxHeight = 38;
const intervalMs = 54;

/** Samples enter on the right at the desktop meter cadence, not at transport packet cadence. */
export function createVoiceMeter() {
  const history = new Float32Array(voiceMeterBars);
  let last = -Infinity, envelope = 0, pending = 0, held = 0, holdUntil = -Infinity;
  return {
    push(level: number) { pending = Math.max(pending, level); },
    // Stats arrive about every 100 ms. Cover their measured window without
    // turning the gap between samples into an artificial silent frame.
    sample(level:number, now:number) { held = level; holdUntil = now + 110; },
    reset() { held = 0; holdUntil = -Infinity; history.fill(0); last = -Infinity; envelope = 0; pending = 0; },
    frame(now: number, still: boolean) {
      if (now - last >= history.length * intervalMs) {
        history.fill(0); envelope = 0; last = now - intervalMs;
      }
      const steps = Math.floor((now - last) / intervalMs);
      if (steps > 0) {
        last += steps * intervalMs;
        const count = Math.min(steps, history.length);
        for (let index = 0; index < count; index++) {
          const value = Math.max(index === count - 1 ? pending : 0, now <= holdUntil ? held : 0);
          envelope += (value - envelope) * (value > envelope ? .76 : .56);
          if (envelope < .008) envelope = 0;
          history.copyWithin(0, 1);
          history[history.length - 1] = envelope;
        }
        pending = 0;
      }
      const fraction = Math.min(1, Math.max(0, (now - last) / intervalMs));
      const speaking = (still ? envelope : Math.max(...history)) > .025;
      const heights = Array.from(history, (level, i) => {
        const next = history[Math.min(i + 1, history.length - 1)]!;
        return still ? 2 : Math.round((2 + (level + (next - level) * fraction) * (voiceMeterMaxHeight - 2)) * 2) / 2;
      });
      return { heights, speaking };
    },
  };
}


type Stats={type?:string;kind?:string;mediaType?:string;ssrc?:number;id?:string;audioLevel?:number;totalAudioEnergy?:number;totalSamplesDuration?:number;packetsReceived?:number;timestamp?:number};
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
/** Receiver stats only. No microphone, OS volume, byte counts or random movement. */
export function createRtcPlaybackLevel(){
  let previous=new Map<string,Stats>();
  return (stats:{forEach:(fn:(r:Stats)=>void)=>void})=>{
    const next=new Map<string,Stats>();let peak=0;
    stats.forEach(r=>{
      if(r.type!=='inbound-rtp'||(r.kind??r.mediaType)!=='audio')return;
      const key=String(r.ssrc??r.id??'audio'),old=previous.get(key);next.set(key,r);
      const duration=r.totalSamplesDuration,energy=r.totalAudioEnergy;
      const dt=finite(duration)&&finite(old?.totalSamplesDuration)?duration-old.totalSamplesDuration:0;
      const de=finite(energy)&&finite(old?.totalAudioEnergy)?energy-old.totalAudioEnergy:undefined;
      if(old&&dt<=0&&finite(r.packetsReceived)&&r.packetsReceived===old.packetsReceived)return;
      if(old&&finite(r.timestamp)&&old.timestamp===r.timestamp)return;
      const rms=finite(r.audioLevel)?r.audioLevel:dt>0&&finite(de)&&de>=0?Math.sqrt(de/dt):0;
      peak=Math.max(peak,displayLevel(rms));
    });
    previous=next;return peak;
  };
}
