/** Pure configuration helpers for the microphone filter chain (no Web Audio here, so tests can load it). */
export type MicFilterOptions={aiNoise:boolean;gate:boolean;gateDb:number};
export type MicCaptureSettings={mic:string;noise:boolean;echo:boolean;gain:boolean};

export const GATE_MIN_DB=-80;
export const GATE_MAX_DB=-20;
export const GATE_DEFAULT_DB=-50;
/** Gate closes this many dB below the open threshold (hysteresis against chattering). */
export const GATE_HYSTERESIS_DB=6;
/** Gate stays open this long after the level falls below the close threshold (keeps word endings). */
export const GATE_HOLD_MS=250;

export function clampGateDb(value:unknown):number{
 const n=typeof value==='number'?value:Number(value);
 if(!Number.isFinite(n))return GATE_DEFAULT_DB;
 return Math.round(Math.min(GATE_MAX_DB,Math.max(GATE_MIN_DB,n)));
}

export function micFilterOptions(s:{aiNoise?:boolean;gate?:boolean;gateDb?:number}):MicFilterOptions{
 return {aiNoise:s.aiNoise!==false,gate:s.gate===true,gateDb:clampGateDb(s.gateDb??GATE_DEFAULT_DB)};
}

/** getUserMedia constraints. The browser filters stay configurable and run before RNNoise. */
export function micConstraints(s:MicCaptureSettings):MediaTrackConstraints{
 return {deviceId:s.mic?{exact:s.mic}:undefined,noiseSuppression:s.noise,echoCancellation:s.echo,autoGainControl:s.gain,channelCount:{ideal:1}};
}

/** Changes in this key need a new raw microphone stream; everything else is applied inside the running chain. */
export function captureKey(s:MicCaptureSettings):string{
 return JSON.stringify([s.mic,s.noise,s.echo,s.gain]);
}

export function describeChain(o:MicFilterOptions,rnnoiseActive=o.aiNoise):string{
 const steps=['Mikrofon'];
 if(rnnoiseActive)steps.push('KI-Rauschfilter');
 if(o.gate)steps.push(`Noise Gate (${o.gateDb} dB)`);
 steps.push('Freunde');
 return steps.join(' → ');
}
