/* KIZUNA noise gate (AudioWorklet). Mono in, mono out, smooth gain ramps instead of hard cuts.
 * Parameters are live: threshold in dBFS (RMS per 128-sample block), enabled 0/1.
 * Reports the pre-gate level about ten times per second so the UI can help choose the threshold. */
class KizunaNoiseGate extends AudioWorkletProcessor{
 static get parameterDescriptors(){
  return [
   {name:'threshold',defaultValue:-50,minValue:-100,maxValue:0,automationRate:'k-rate'},
   {name:'enabled',defaultValue:0,minValue:0,maxValue:1,automationRate:'k-rate'}
  ];
 }
 constructor(options){
  super();
  const o=(options&&options.processorOptions)||{};
  this.hysteresis=typeof o.hysteresisDb==='number'?o.hysteresisDb:6;
  this.holdMs=typeof o.holdMs==='number'?o.holdMs:250;
  this.open=false;
  this.hold=0;
  this.gain=0;
  this.attack=1-Math.exp(-1/(0.004*sampleRate));
  this.release=1-Math.exp(-1/(0.06*sampleRate));
  this.meterMs=0;
  this.peakDb=-120;
  this.alive=true;
  this.port.onmessage=e=>{if(e.data==='stop')this.alive=false;};
 }
 process(inputs,outputs,params){
  const input=inputs[0],output=outputs[0];
  if(!output||!output[0])return this.alive;
  const out=output[0];
  const n=out.length;
  if(!input||!input[0]){out.fill(0);return this.alive;}
  const inp=input[0];
  let sum=0;
  for(let i=0;i<n;i++)sum+=inp[i]*inp[i];
  const rms=Math.sqrt(sum/n);
  const db=rms>1e-6?20*Math.log10(rms):-120;
  const blockMs=n/sampleRate*1000;
  const enabled=params.enabled[0]>=0.5;
  const openAt=params.threshold[0];
  if(db>=openAt){this.open=true;this.hold=this.holdMs;}
  else if(this.open&&db>=openAt-this.hysteresis)this.hold=this.holdMs;
  else if(this.open){this.hold-=blockMs;if(this.hold<=0)this.open=false;}
  const target=!enabled||this.open?1:0;
  let g=this.gain;
  const k=target>g?this.attack:this.release;
  for(let i=0;i<n;i++){g+=(target-g)*k;out[i]=inp[i]*g;}
  this.gain=g;
  for(let c=1;c<output.length;c++)output[c].set(out);
  if(db>this.peakDb)this.peakDb=db;
  this.meterMs+=blockMs;
  if(this.meterMs>=100){this.port.postMessage({db:Math.round(this.peakDb),open:!enabled||this.open});this.meterMs=0;this.peakDb=-120;}
  return this.alive;
 }
}
registerProcessor('kizuna-noise-gate',KizunaNoiseGate);
