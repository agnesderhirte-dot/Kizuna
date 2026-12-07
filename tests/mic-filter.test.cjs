const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {loadTs}=require('./load-ts.cjs');
const security=require('../desktop/security.cjs');
const optionsPromise=loadTs('src/mic-filter-options.ts');

const legacy={name:'Tester',skin:'original',theme:'dark',accent:'#123456',mic:'',output:'',profile:'auto',resolution:'1080',fps:'30',bitrate:10,noise:true,echo:true,gain:false,systemAudio:false,background:'',turnUrl:'',turnUser:'',turnPassword:''};

test('settings from 0.4.3 get the AI filter switched on and the gate off',()=>{
 const s=security.settings.parse(legacy);
 assert.equal(s.aiNoise,true);assert.equal(s.gate,false);assert.equal(s.gateDb,-50);
});

test('settings reject gate thresholds outside the slider range',()=>{
 for(const gateDb of [-81,-19,-50.5,Number.NaN])assert.throws(()=>security.settings.parse({...legacy,gateDb}));
 assert.equal(security.settings.parse({...legacy,aiNoise:false,gate:true,gateDb:-35}).gateDb,-35);
});

test('filter options default safely and clamp the threshold',async()=>{
 const {micFilterOptions,clampGateDb,GATE_MIN_DB,GATE_MAX_DB}=await optionsPromise;
 assert.deepEqual(micFilterOptions({}),{aiNoise:true,gate:false,gateDb:-50});
 assert.deepEqual(micFilterOptions({aiNoise:false,gate:true,gateDb:-200}),{aiNoise:false,gate:true,gateDb:GATE_MIN_DB});
 assert.equal(clampGateDb(5),GATE_MAX_DB);
 assert.equal(clampGateDb('x'),-50);
});

test('browser filters stay configurable; only capture changes need a new microphone stream',async()=>{
 const {micConstraints,captureKey}=await optionsPromise;
 const base={mic:'dev-1',noise:false,echo:true,gain:false};
 assert.deepEqual(micConstraints(base),{deviceId:{exact:'dev-1'},noiseSuppression:false,echoCancellation:true,autoGainControl:false,channelCount:{ideal:1}});
 assert.equal(micConstraints({...base,mic:''}).deviceId,undefined);
 assert.equal(captureKey(base),captureKey({...base,aiNoise:false,gate:true,gateDb:-30}));
 assert.notEqual(captureKey(base),captureKey({...base,noise:true}));
 assert.notEqual(captureKey(base),captureKey({...base,mic:'dev-2'}));
});

test('signal path text names the active stages',async()=>{
 const {describeChain}=await optionsPromise;
 assert.equal(describeChain({aiNoise:true,gate:true,gateDb:-45}),'Mikrofon → KI-Rauschfilter → Noise Gate (-45 dB) → Freunde');
 assert.equal(describeChain({aiNoise:true,gate:false,gateDb:-45},false),'Mikrofon → Freunde');
});

function loadGate(rate=48000){
 let Processor;const messages=[];
 class AudioWorkletProcessor{constructor(){this.port={postMessage:m=>messages.push(m),onmessage:null};}}
 const ctx={AudioWorkletProcessor,sampleRate:rate,registerProcessor:(name,cls)=>{assert.equal(name,'kizuna-noise-gate');Processor=cls;},Math};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','public','mic-gate-worklet.js'),'utf8'),ctx);
 return {make:o=>new Processor({processorOptions:o}),messages};
}
const block=(amp,n=128)=>Float32Array.from({length:n},(_,i)=>amp*Math.sin(i/3));
function run(gate,amp,blocks,params){
 let out;
 for(let b=0;b<blocks;b++){out=[new Float32Array(128)];gate.process([[block(amp)]],[out],params);}
 return Math.max(...out[0].map(Math.abs));
}
const params=(threshold,enabled)=>({threshold:Float32Array.of(threshold),enabled:Float32Array.of(enabled?1:0)});

test('noise gate mutes quiet noise, passes speech and holds briefly',()=>{
 const {make}=loadGate();
 const gate=make({hysteresisDb:6,holdMs:250});
 const p=params(-40,true);
 assert.ok(run(gate,0.003,40,p)<1e-4,'keyboard-level noise (~-53 dB) is muted');
 assert.ok(run(gate,0.3,10,p)>0.25,'speech (~-13 dB) passes');
 assert.ok(run(gate,0.003,20,p)>0.001,'still open during the 250 ms hold');
 assert.ok(run(gate,0.003,200,p)<1e-4,'closes after the hold time');
});

test('disabled gate passes everything and threshold changes apply live',()=>{
 const {make,messages}=loadGate();
 const gate=make({});
 assert.ok(run(gate,0.003,40,params(-40,false))>0.0025);
 assert.ok(run(gate,0.003,200,params(-60,true))>0.0025,'lower threshold lets the same signal through');
 assert.ok(messages.length>0&&typeof messages.at(-1).db==='number','reports levels for the settings meter');
 gate.port.onmessage({data:'stop'});
 assert.equal(gate.process([[block(0.1)]],[[new Float32Array(128)]],params(-40,true)),false);
});

test('mic test and call share the filter chain; filter assets ship in the build',()=>{
 const check=fs.readFileSync(path.join(__dirname,'..','src','AudioCheck.tsx'),'utf8');
 const main=fs.readFileSync(path.join(__dirname,'..','src','main.tsx'),'utf8');
 assert.match(check,/MicPipeline\.create/);
 assert.match(main,/MicPipeline\.create/);
 assert.match(main,/<MicFilterControls /);
 const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
 assert.equal(pkg.dependencies['@sapphi-red/web-noise-suppressor'],'0.4.2');
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.match(html,/'wasm-unsafe-eval'/,'CSP must keep allowing the RNNoise WASM');
});
