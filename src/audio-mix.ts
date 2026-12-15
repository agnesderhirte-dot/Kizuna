/** Local receive-only mix. Never affects microphone transmission or remote screen/soundboard tracks. */
export const unit=(value:number):number=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):1;
/** Höchste Verstärkung je Regler: leise Stimmen (oder Stimmen über Musik) lassen sich bis 400 % anheben. */
export const MAX_VOICE_BOOST=4;
/** Obergrenze für Gesamtregler × Mitspieler-Regler; der Begrenzer verhindert Übersteuern. */
export const MAX_VOICE_TOTAL=6;
export const boost=(value:number):number=>Number.isFinite(value)?Math.max(0,Math.min(MAX_VOICE_BOOST,value)):1;
export function peerVoiceVolume(globalLevel:number,peerId:string,levels:Readonly<Record<string,number>>):number{
 return Math.min(MAX_VOICE_TOTAL,boost(globalLevel)*boost(levels[peerId]??1));
}
type Mix={voice:number;screen:number;sound:number};
export const DEFAULT_MIX:Mix={voice:1,screen:0.6,sound:0.8};
/** Lautstärken bleiben über Neustarts erhalten (nur lokal). */
export function loadMix(storage?:Pick<Storage,'getItem'>):Mix{
 try{const raw=JSON.parse(storage?.getItem('kizuna-mix')||'null');if(!raw||typeof raw!=='object')return {...DEFAULT_MIX};
  return {voice:Number.isFinite(raw.voice)?boost(raw.voice):DEFAULT_MIX.voice,screen:Number.isFinite(raw.screen)?unit(raw.screen):DEFAULT_MIX.screen,sound:Number.isFinite(raw.sound)?unit(raw.sound):DEFAULT_MIX.sound};}
 catch{return {...DEFAULT_MIX};}
}
export function saveMix(mix:Mix,storage?:Pick<Storage,'setItem'>){try{storage?.setItem('kizuna-mix',JSON.stringify(mix));}catch{}}
