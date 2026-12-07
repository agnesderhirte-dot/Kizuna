import {RnnoiseWorkletNode,loadRnnoise} from '@sapphi-red/web-noise-suppressor';
import rnnoiseWorkletUrl from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import rnnoiseWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdUrl from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
/** Served from public/ as its own file: a data: URL would be blocked by the CSP (script-src 'self'). */
const gateWorkletUrl='./mic-gate-worklet.js';
import {GATE_HOLD_MS,GATE_HYSTERESIS_DB,micFilterOptions,type MicFilterOptions} from './mic-filter-options';

let rnnoiseBinary:Promise<ArrayBuffer>|undefined;
/** The WASM binary is fetched once per app start and shared by all pipelines (call + mic test). */
function rnnoiseWasm():Promise<ArrayBuffer>{
 rnnoiseBinary??=loadRnnoise({url:new URL(rnnoiseWasmUrl,document.baseURI).href,simdUrl:new URL(rnnoiseSimdUrl,document.baseURI).href}).catch(error=>{rnnoiseBinary=undefined;throw error;});
 return rnnoiseBinary;
}

export type MicLevel={db:number;open:boolean};
type LevelListener=(level:MicLevel)=>void;
const levelListeners=new Set<LevelListener>();
/** Level feed for the settings UI; subscribing re-renders only the subscriber, not the whole app. */
export function subscribeMicLevel(listener:LevelListener){levelListeners.add(listener);return()=>{levelListeners.delete(listener);};}

/**
 * Microphone → (RNNoise, 48 kHz, 480-sample frames) → noise gate → MediaStreamDestination.
 * `output` keeps the same audio track for the pipeline's whole life: filter changes and even a new
 * raw microphone stream are rewired inside the graph, so peers keep receiving the same WebRTC track.
 */
export class MicPipeline{
 readonly output:MediaStream;
 onLevel?:(level:MicLevel)=>void;
 onSourceEnded?:()=>void;
 onWarning?:(message:string)=>void;
 private raw:MediaStream;
 private source:MediaStreamAudioSourceNode;
 private rnnoise?:RnnoiseWorkletNode;
 private rnnoiseModule?:Promise<void>;
 private rnnoiseFailed=false;
 private rnnoiseWired=false;
 private options:MicFilterOptions;
 private closed=false;
 private applying=Promise.resolve();
 private constructor(readonly context:AudioContext,raw:MediaStream,private gate:AudioWorkletNode,private destination:MediaStreamAudioDestinationNode,options:MicFilterOptions){
  this.raw=raw;this.options=options;
  this.output=destination.stream;
  this.source=this.attach(raw);
  gate.port.onmessage=e=>{const d=e.data;if(d&&typeof d.db==='number'){const level={db:d.db,open:!!d.open};this.onLevel?.(level);for(const l of levelListeners)l(level);}};
  gate.connect(destination);
 }
 static async create(raw:MediaStream,options:MicFilterOptions,onWarning?:(message:string)=>void):Promise<MicPipeline>{
  const context=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
  try{
   await context.audioWorklet.addModule(new URL(gateWorkletUrl,document.baseURI).href);
   const gate=new AudioWorkletNode(context,'kizuna-noise-gate',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{hysteresisDb:GATE_HYSTERESIS_DB,holdMs:GATE_HOLD_MS}});
   const destination=context.createMediaStreamDestination();
   destination.channelCount=1;
   const pipeline=new MicPipeline(context,raw,gate,destination,micFilterOptions(options));
   pipeline.onWarning=onWarning;
   await pipeline.apply(options);
   await context.resume().catch(()=>{});
   return pipeline;
  }catch(error){void context.close().catch(()=>{});throw error;}
 }
 /** True while RNNoise is actually in the signal path (false if switched off or failed to load). */
 get rnnoiseActive(){return this.rnnoiseWired;}
 get current():MicFilterOptions{return this.options;}
 get rawTrack():MediaStreamTrack|undefined{return this.raw.getAudioTracks()[0];}
 /** Applies filter options live. Calls are serialized; the latest options always win. */
 apply(options:MicFilterOptions):Promise<void>{
  this.options=micFilterOptions(options);
  const t=this.context.currentTime;
  this.gate.parameters.get('threshold')!.setValueAtTime(this.options.gateDb,t);
  this.gate.parameters.get('enabled')!.setValueAtTime(this.options.gate?1:0,t);
  this.applying=this.applying.then(async()=>{
   const want=this.options.aiNoise&&await this.ensureRnnoise();
   if(!this.closed)this.wire(want&&this.options.aiNoise);
  });
  return this.applying;
 }
 /** Swaps in a new raw microphone stream (other device or browser filters) without changing `output`. */
 replaceSource(raw:MediaStream){
  if(this.closed){raw.getTracks().forEach(t=>t.stop());return;}
  const old=this.raw;
  this.source.disconnect();
  this.raw=raw;
  this.source=this.attach(raw);
  this.wire(this.rnnoiseWired);
  old.getTracks().forEach(t=>t.stop());
 }
 stop(){
  if(this.closed)return;
  this.closed=true;
  this.raw.getTracks().forEach(t=>t.stop());
  this.output.getTracks().forEach(t=>t.stop());
  try{this.source.disconnect();this.rnnoise?.disconnect();this.gate.disconnect();}catch{}
  this.rnnoise?.destroy();this.rnnoise=undefined;
  this.gate.port.postMessage('stop');this.gate.port.onmessage=null;
  void this.context.close().catch(()=>{});
 }
 private attach(raw:MediaStream){
  const source=this.context.createMediaStreamSource(raw);
  raw.getAudioTracks()[0]?.addEventListener('ended',()=>{if(!this.closed&&this.raw===raw)this.onSourceEnded?.();},{once:true});
  return source;
 }
 private async ensureRnnoise():Promise<boolean>{
  if(this.rnnoise)return true;
  if(this.rnnoiseFailed||this.closed)return false;
  try{
   this.rnnoiseModule??=this.context.audioWorklet.addModule(new URL(rnnoiseWorkletUrl,document.baseURI).href);
   const [wasmBinary]=await Promise.all([rnnoiseWasm(),this.rnnoiseModule]);
   if(this.closed)return false;
   this.rnnoise=new RnnoiseWorkletNode(this.context,{maxChannels:1,wasmBinary});
   return true;
  }catch(error){
   this.rnnoiseFailed=true;
   this.onWarning?.('KI-Rauschfilter konnte nicht geladen werden, Mikrofon läuft ohne ihn: '+(error instanceof Error?error.message:String(error)));
   return false;
  }
 }
 private wire(useRnnoise:boolean){
  this.source.disconnect();
  this.rnnoise?.disconnect();
  if(useRnnoise&&this.rnnoise){this.source.connect(this.rnnoise);this.rnnoise.connect(this.gate);this.rnnoiseWired=true;}
  else{
   this.source.connect(this.gate);this.rnnoiseWired=false;
   // Free the WASM instance while the filter is off; it is cheap to recreate.
   if(this.rnnoise){this.rnnoise.destroy();this.rnnoise=undefined;}
  }
 }
}
