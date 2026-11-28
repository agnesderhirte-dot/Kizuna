// Codec-Auswahl für "maximale Qualität bei wenig Bandbreite".
// AV1 und VP9 brauchen bei gleicher Bitrate deutlich weniger Daten als VP8 – besonders bei Bildschirminhalten
// (Schrift, Tabellen, Manager-Spiele). Software-AV1 bei 1440p60 kann die CPU aber überlasten, daher:
//   1. Codec mit Hardware-Kodierung (MediaCapabilities: powerEfficient) bevorzugen: AV1 > VP9 > H.264
//   2. Ohne Hardware: hohe Bildrate + hohe Auflösung -> H.264 (sparsam für die CPU), sonst VP9 (effizient)
// Die Gegenseite entscheidet bei der Aushandlung mit: Unterstützt sie einen Codec nicht, wird der nächste genutzt.

export type CodecLike={mimeType:string;clockRate:number;channels?:number;sdpFmtpLine?:string};
export type EncodeTarget={width:number;height:number;fps:number;bitrate:number};
type EncodingInfo=(config:any)=>Promise<{supported:boolean;powerEfficient:boolean}>;

const VIDEO_PREFERENCE=['video/AV1','video/VP9','video/H264'];
const HELPERS=new Set(['video/rtx','video/red','video/ulpfec','video/flexfec-03']);

/** Sortiert Capabilities: gewünschte Codecs zuerst (in dieser Reihenfolge), Rest dahinter, Hilfscodecs zuletzt. */
export function orderCodecs<T extends CodecLike>(codecs:T[],preferred:string[]):T[]{
 const key=(c:T)=>c.mimeType.toLowerCase();
 const wanted=preferred.map(p=>p.toLowerCase());
 const main=codecs.filter(c=>!HELPERS.has(key(c)));
 const helpers=codecs.filter(c=>HELPERS.has(key(c)));
 const rank=(c:T)=>{const i=wanted.indexOf(key(c));return i<0?wanted.length:i;};
 return [...main.map((c,i)=>({c,i})).sort((a,b)=>rank(a.c)-rank(b.c)||a.i-b.i).map(x=>x.c),...helpers];
}

/** Liefert die bevorzugte Codec-Reihenfolge für ein Ziel (Bildschirm oder Kamera). */
export async function chooseVideoOrder(target:EncodeTarget,available:string[],encodingInfo?:EncodingInfo):Promise<string[]>{
 const has=(m:string)=>available.some(a=>a.toLowerCase()===m.toLowerCase());
 const candidates=VIDEO_PREFERENCE.filter(has);
 if(encodingInfo){
  for(const mime of candidates){
   try{
    const info=await encodingInfo({type:'webrtc',video:{contentType:mime,width:target.width,height:target.height,framerate:target.fps,bitrate:target.bitrate}});
    if(info.supported&&info.powerEfficient)return [mime,...candidates.filter(c=>c!==mime),'video/VP8'];
   }catch{/* Abfrage nicht unterstützt: Fallback unten */}
  }
 }
 const heavy=target.fps>=60&&target.height>=1440;
 const order=heavy?['video/H264','video/VP9','video/AV1']:['video/VP9','video/H264','video/AV1'];
 return [...order.filter(has),'video/VP8'];
}

/** Bitrate- und Prioritätswerte für Tonspuren: Sprache klar und bevorzugt, Spielton/Systemton in Musikqualität. */
export function audioEncoding(kind:string):{maxBitrate:number;priority:RTCPriorityType;networkPriority:RTCPriorityType}{
 return kind==='voice'?{maxBitrate:64000,priority:'high',networkPriority:'high'}:{maxBitrate:128000,priority:'medium',networkPriority:'medium'};
}
