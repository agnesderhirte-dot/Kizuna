/** Local receive-only mix. Never affects microphone transmission or remote screen/soundboard tracks. */
export const unit=(value:number):number=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):1;
/** Höchste Verstärkung je Mitspieler: leise Mikrofone lassen sich bis 300 % anheben (Begrenzer verhindert Übersteuern). */
export const MAX_VOICE_BOOST=3;
export const boost=(value:number):number=>Number.isFinite(value)?Math.max(0,Math.min(MAX_VOICE_BOOST,value)):1;
export function peerVoiceVolume(globalLevel:number,peerId:string,levels:Readonly<Record<string,number>>):number{
 return unit(globalLevel)*boost(levels[peerId]??1);
}
