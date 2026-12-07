import {useEffect,useRef,useState} from 'react';
import type {Settings} from './types';
import {MicPipeline} from './mic-filter';
import {captureKey,describeChain,micConstraints,micFilterOptions} from './mic-filter-options';

type Clips={raw?:string;filtered?:string};
/** Private, ephemeral microphone check. Never uploads, transmits or persists samples.
 * Runs the same filter chain as a call, so the filter can be heard before and after. */
export function AudioCheck({settings}:{settings:Settings}){
 const resources=useRef<{raw?:MediaStream;pipeline?:MicPipeline;context?:AudioContext;timer?:ReturnType<typeof setInterval>;recorders?:MediaRecorder[];stopRecording?:ReturnType<typeof setTimeout>;urls?:string[];key?:string}>({});
 const playback=useRef<HTMLAudioElement>(null);
 const monitor=useRef<HTMLAudioElement>(null);
 const [active,setActive]=useState(false);
 const [recording,setRecording]=useState(false);
 const [listening,setListening]=useState(false);
 const [clips,setClips]=useState<Clips>({});
 const [level,setLevel]=useState(0);
 const [message,setMessage]=useState('Kein Mikrofon geöffnet.');
 const generation=useRef(0);
 const options=micFilterOptions(settings);
 const latest=useRef(options);latest.current=options;
 const dispose=()=>{
  generation.current++;
  const r=resources.current;
  clearInterval(r.timer);
  clearTimeout(r.stopRecording);
  for(const rec of r.recorders||[])if(rec.state==='recording')rec.stop();
  r.pipeline?.stop();
  r.raw?.getTracks().forEach(t=>t.stop());
  void r.context?.close().catch(()=>{});
  for(const url of r.urls||[])URL.revokeObjectURL(url);
  if(playback.current){playback.current.pause();playback.current.src='';}
  if(monitor.current){monitor.current.pause();monitor.current.srcObject=null;}
  resources.current={};
 };
 useEffect(()=>()=>dispose(),[]);
 // Filter switches and the gate slider apply live to the running test.
 useEffect(()=>{const p=resources.current.pipeline;if(p)void p.apply(options).then(()=>{if(resources.current.pipeline===p)setMessage('Filter geändert: '+describeChain(p.current,p.rnnoiseActive)+'. Neu aufnehmen, um den Unterschied zu hören.');});},[options.aiNoise,options.gate,options.gateDb]);
 // Another microphone or browser filter needs a fresh capture: restart the test.
 const key=captureKey(settings);
 useEffect(()=>{if(active&&resources.current.key&&resources.current.key!==key)void start();},[key]);
 function stop(){dispose();setActive(false);setRecording(false);setListening(false);setClips({});setLevel(0);setMessage('Mikrofon geschlossen. Keine Audioaufnahme gespeichert.');}
 function filtered(){const r=resources.current;return r.pipeline?.output??r.raw;}
 async function start(){
  stop();
  const id=generation.current;
  let raw:MediaStream|undefined;
  try{
   raw=await navigator.mediaDevices.getUserMedia({video:false,audio:micConstraints(settings)});
   if(generation.current!==id){raw.getTracks().forEach(t=>t.stop());return;}
   resources.current={raw,key};
   let warning='';
   const pipeline=await MicPipeline.create(raw,options,w=>{warning=w;}).catch(error=>{warning='Filter nicht verfügbar, Test läuft ungefiltert: '+String(error);return undefined;});
   if(generation.current!==id){pipeline?.stop();return;}
   resources.current.pipeline=pipeline;
   // Switches changed while the chain was starting would otherwise be lost.
   if(pipeline)await pipeline.apply(latest.current);
   if(generation.current!==id)return;
   const measured=pipeline?.output??raw;
   const context=new AudioContext();
   const analyser=context.createAnalyser();analyser.fftSize=1024;context.createMediaStreamSource(measured).connect(analyser);
   const data=new Float32Array(analyser.fftSize);
   resources.current.context=context;
   await context.resume();
   if(generation.current!==id)return;
   resources.current.timer=setInterval(()=>{
    analyser.getFloatTimeDomainData(data);
    let sum=0;for(let i=0;i<data.length;i++)sum+=data[i]*data[i];
    setLevel(Math.min(100,Math.round(Math.sqrt(sum/data.length)*260)));
   },150);
   const track=raw.getAudioTracks()[0];
   const s=track.getSettings();
   if(pipeline)pipeline.onSourceEnded=()=>{if(generation.current===id)stop();};
   else track.addEventListener('ended',()=>{if(generation.current===id)stop();},{once:true});
   setActive(true);
   setMessage(warning||`Nur lokale Mikrofonprüfung. Eingang: ${track.label||'Standardmikrofon'} · ${s.sampleRate||'?'} Hz. Kette: ${pipeline?describeChain(pipeline.current,pipeline.rnnoiseActive):'ungefiltert'}. Der Pegel zeigt das gefilterte Signal – tippe oder lass den Drucker laufen und vergleiche.`);
  }catch(error){
   if(raw)raw.getTracks().forEach(t=>t.stop());
   if(generation.current===id){stop();setMessage('Mikrofon konnte nicht geöffnet werden: '+String(error));}
  }
 }
 function capture(){
  const r=resources.current;
  const out=filtered();
  if(!r.raw||!out||r.recorders?.some(x=>x.state==='recording'))return;
  if(typeof MediaRecorder==='undefined'){setMessage('Aufnahmefunktion wird von dieser Electron-Version nicht unterstützt.');return;}
  for(const url of r.urls||[])URL.revokeObjectURL(url);
  r.urls=[];
  setClips({});
  try{
   const format=MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':undefined;
   // Original (before the KIZUNA filter) and filtered signal are recorded at the same time for a fair comparison.
   const sources:[keyof Clips,MediaStream][]=r.pipeline?[['raw',r.raw],['filtered',out]]:[['filtered',out]];
   const result:Clips={};let pending=sources.length;
   const recorders=sources.map(([name,stream])=>{
    const parts:BlobPart[]=[];
    const recorder=new MediaRecorder(stream,format?{mimeType:format}:undefined);
    recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
    recorder.onerror=()=>{setRecording(false);setMessage('Lokale Aufnahme fehlgeschlagen.');};
    recorder.onstop=()=>{
     if(resources.current.recorders!==recorders)return;
     const blob=new Blob(parts,{type:recorder.mimeType||'audio/webm'});
     if(blob.size){const url=URL.createObjectURL(blob);resources.current.urls?.push(url);result[name]=url;}
     if(--pending>0)return;
     clearTimeout(resources.current.stopRecording);
     setRecording(false);
     if(!result.filtered){setMessage('Mikrofon liefert keine aufzeichenbaren Daten.');return;}
     setClips(result);
     setMessage(result.raw?'Drei Sekunden aufgenommen. Vergleiche „Original“ mit „Gefiltert“ – so hört dich dein Freund. Die Aufnahme bleibt nur im Arbeitsspeicher.':'Drei Sekunden aufgenommen. Zur Diagnose anhören; die Aufnahme bleibt nur im Arbeitsspeicher.');
    };
    return recorder;
   });
   r.recorders=recorders;
   for(const rec of recorders)rec.start();
   setRecording(true);setMessage('Aufzeichnung läuft ausschließlich lokal (maximal drei Sekunden).');
   r.stopRecording=setTimeout(()=>{for(const rec of recorders)if(rec.state==='recording')rec.stop();},3000);
  }catch(error){setRecording(false);setMessage('Aufnahme nicht möglich: '+String(error));}
 }
 async function listen(which:keyof Clips){
  const audio=playback.current;
  const url=clips[which];
  if(!audio||!url)return;
  try{
   audio.src=url;
   if('setSinkId'in audio)await audio.setSinkId(settings.output||'default');
   audio.currentTime=0;await audio.play();
   setMessage(which==='raw'?'Original (ohne KIZUNA-Filter) wird wiedergegeben.':'Gefilterte Aufnahme wird wiedergegeben – so klingst du für deine Freunde.');
  }catch(error){setMessage('Ausgabeproblem: '+String(error));}
 }
 async function toggleMonitor(){
  const audio=monitor.current;
  const out=filtered();
  if(!audio)return;
  if(listening){audio.pause();audio.srcObject=null;setListening(false);return;}
  if(!out)return;
  try{
   audio.srcObject=out;
   if('setSinkId'in audio)await audio.setSinkId(settings.output||'default');
   await audio.play();setListening(true);
   setMessage('Du hörst dich live mit Filter. Nur mit Kopfhörer nutzen, sonst entsteht eine Rückkopplung.');
  }catch(error){setMessage('Mithören nicht möglich: '+String(error));}
 }
 return <div className="audio-check">
  <h3>Mikrofontest – ohne Webcam</h3>
  <p>Prüfe den Mikrofonpegel und höre eine kurze, ausschließlich lokale Testaufnahme ab – im Original und gefiltert. Keine Übertragung an andere Nutzer.</p>
  <meter aria-label="Lokaler Mikrofonpegel" min="0" max="100" value={level}/>
  <div className="audio-check-buttons">
   <button type="button" onClick={()=>void start()} disabled={active}>Mikrofon prüfen</button>
   <button type="button" onClick={capture} disabled={!active||recording}>3 Sekunden aufnehmen</button>
   {clips.raw&&<button type="button" onClick={()=>void listen('raw')} disabled={recording}>Original anhören</button>}
   <button type="button" onClick={()=>void listen('filtered')} disabled={!clips.filtered||recording}>{clips.raw?'Gefiltert anhören':'Aufnahme anhören'}</button>
   <button type="button" onClick={()=>void toggleMonitor()} disabled={!active} aria-pressed={listening}>{listening?'Mithören beenden':'Live mithören (Kopfhörer)'}</button>
   <button type="button" onClick={stop} disabled={!active&&!clips.filtered}>Test beenden</button>
  </div>
  <audio ref={playback} preload="none"/>
  <audio ref={monitor}/>
  <p role="status">{message}</p>
 </div>;
}
