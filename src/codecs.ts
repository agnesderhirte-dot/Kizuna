// Codec-Auswahl für "maximale Qualität bei wenig Bandbreite".
// AV1 und VP9 brauchen bei gleicher Bitrate deutlich weniger Daten als VP8 – besonders bei Bildschirminhalten
// (Schrift, Tabellen, Manager-Spiele). Software-AV1 bei 1440p60 kann die CPU aber überlasten, daher:
//   1. Codec mit Hardware-Kodierung (MediaCapabilities: powerEfficient) bevorzugen: AV1 > VP9 > H.265 > H.264
//   2. Ohne Hardware: hohe Bildrate + hohe Auflösung -> H.264 (sparsam für die CPU), sonst VP9 (effizient)
// Die Gegenseite entscheidet bei der Aushandlung mit: Unterstützt sie einen Codec nicht, wird der nächste genutzt.
// H.265 nur für den Bildschirm: Chromium hat dafür keinen Software-Encoder. Lehnt die Grafikkarte ein Format ab
// (z. B. sehr kleine Kamerabilder), bliebe das Bild schwarz. Gemessen (02.12.2026, AMD RX 9060 XT, Electron 45):
// nur H.265 ist dort hardwarebeschleunigt; ohne H.265 lief 1440p60 in Software und fiel auf 540p–1080p zurück.

export type CodecLike={mimeType:string;clockRate:number;channels?:number;sdpFmtpLine?:string};
export type EncodeTarget={width:number;height:number;fps:number;bitrate:number};
type EncodingInfo=(config:any)=>Promise<{supported:boolean;powerEfficient:boolean}>;

const VIDEO_PREFERENCE=['video/AV1','video/VP9','video/H264'];
export const H265='video/H265';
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
export async function chooseVideoOrder(target:EncodeTarget,available:string[],encodingInfo?:EncodingInfo,options:{allowH265?:boolean}={}):Promise<string[]>{
 const has=(m:string)=>available.some(a=>a.toLowerCase()===m.toLowerCase());
 const candidates=VIDEO_PREFERENCE.filter(has);
 if(encodingInfo){
  const hardwareCandidates=options.allowH265&&has(H265)?[...candidates.filter(c=>c!=='video/H264'),H265,...candidates.filter(c=>c==='video/H264')]:candidates;
  for(const mime of hardwareCandidates){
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
