import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RoomUpdates,APP_VERSION} from './updates';
import {StreamQuality} from './StreamQuality';
import {DeviceCheck} from './DeviceCheck';
import {AudioCheck} from './AudioCheck';
import {MicFilterControls} from './MicFilterControls';
import {MicPipeline} from './mic-filter';
import {captureKey,micConstraints,micFilterOptions} from './mic-filter-options';
import {ParticipantAudio} from './ParticipantAudio';
import {MAX_VOICE_BOOST,loadMix,peerVoiceVolume,saveMix} from './audio-mix';
import {KIND,LABEL_KEY,labelFor,reconcileDevices,type DeviceKey} from './device-choice';
import {buildDiagnosticReport} from './diagnostic-report';
import {GameCalendar} from './GameCalendar';
import {ProfilePanel} from './ProfilePanel';
import {QualityDiagnostics} from './QualityDiagnostics';
import {MediaActivityGate} from './MediaActivityGate';
import {SoundPlaybackPool} from './SoundPlaybackPool';
import {QualityAdvisor} from './QualityAdvisor';
import {startupFootballWisdom} from './FootballWisdom';
import {startCamera,type CameraSession} from './camera';
import {VideoStage} from './VideoStage';
import {VoiceActivityMonitor} from './VoiceActivity';
import {ReactionPicker} from './ReactionPicker';
import type {StreamReaction} from './reactions';
import {SkinPicker} from './SkinPicker';
import {Mesh} from './mesh';
import {CloudRoom} from './cloud';
import type {Asset,Chat,Settings,GameSession,UpdateStatus,SavedRoom} from './types';
import './style.css';
import './indigo.css';
/** Chosen once per program startup, not on every React render or page switch. */
const kickoffWisdom=(()=>{
 try{return startupFootballWisdom(window.localStorage);}
 catch{return startupFootballWisdom();}
})();
// Weiche Sättigung: bis -6 dBFS linear, darüber sanft gegen 0 dBFS (nie darüber).
const softClipCurve=(()=>{const n=2049,c=new Float32Array(n),k=0.5;for(let i=0;i<n;i++){const x=i/(n-1)*2-1,a=Math.abs(x);c[i]=Math.sign(x)*(a<=k?a:k+(1-k)*Math.tanh((a-k)/(1-k)));}return c;})();
function RemoteAudio({stream,muted,volume,output,onError}:{stream:MediaStream;muted:boolean;volume:number;output:string;onError:(message:string)=>void}){
 const ref=useRef<HTMLAudioElement>(null);
 useEffect(()=>{
  const audio=ref.current!;
  audio.srcObject=stream;
  void audio.play().catch(e=>onError('Audioausgabe konnte nicht gestartet werden: '+String(e)));
  return()=>{audio.pause();audio.srcObject=null;};
 },[stream,onError]);
 // Über 100 %: Das <audio>-Element kann nicht lauter als 1.0. Dann läuft die Stimme über Web Audio
 // (Verstärker + Begrenzer), das Element bleibt stumm angeschlossen, damit Chromium den WebRTC-Ton weiterliefert.
 const boosting=volume>1;const boostGain=useRef<GainNode|null>(null);
 useEffect(()=>{const audio=ref.current!;audio.volume=boosting?1:volume;if(boostGain.current)boostGain.current.gain.value=muted?0:volume;},[volume,boosting,muted]);
 useEffect(()=>{
  if(!boosting)return;
  const ctx=new AudioContext({latencyHint:'interactive'});
  const source=ctx.createMediaStreamSource(stream);const gain=ctx.createGain();gain.gain.value=muted?0:volume;
  const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-8;limiter.knee.value=2;limiter.ratio.value=20;limiter.attack.value=0.001;limiter.release.value=0.15;
  // Sicherheitsnetz: weiches Abrunden statt hartem Kratzen, falls eine Spitze am Begrenzer vorbeirutscht.
  const clip=ctx.createWaveShaper();clip.curve=softClipCurve;clip.oversample='2x';
  source.connect(gain).connect(limiter).connect(clip).connect(ctx.destination);boostGain.current=gain;
  const sink=ctx as AudioContext & {setSinkId?:(id:string)=>Promise<void>};
  if(output&&output!=='default'&&sink.setSinkId)void sink.setSinkId(output).catch(e=>onError('Gewähltes Ausgabegerät nicht verfügbar: '+String(e)));
  void ctx.resume().catch(()=>{});
  return()=>{boostGain.current=null;source.disconnect();void ctx.close().catch(()=>{});};
 },[boosting,stream,output,onError]);
 useEffect(()=>{
  const audio=ref.current!;
  if('setSinkId'in audio)void (audio as HTMLAudioElement & {setSinkId:(id:string)=>Promise<void>}).setSinkId(output||'default').catch(e=>onError('Gewähltes Ausgabegerät nicht verfügbar: '+String(e)));
 },[output,onError]);
 return <audio ref={ref} autoPlay muted={muted||boosting}/>;
}
function App(){
 const [indigoPanel,setIndigoPanel]=useState<'rooms'|'chat'|'people'|null>(null);
 const [showKickoffWisdom,setShowKickoffWisdom]=useState(true);
 const updates=useRef(new RoomUpdates());
 const micPipeline=useRef<MicPipeline|null>(null);const micCapture=useRef('');const latestSettings=useRef<Settings|undefined>(undefined);
 const stopMicPipeline=()=>{micPipeline.current?.stop();micPipeline.current=null;};
 const qualityRef=useRef(new QualityDiagnostics());const adviceRef=useRef(new QualityAdvisor());const speechMonitor=useRef<VoiceActivityMonitor|null>(null);const cameraGeneration=useRef(0);const cameraSession=useRef<CameraSession|null>(null);const [cameraBusy,setCameraBusy]=useState(false);const [shareLink,setShareLink]=useState('');const [showEmoji,setShowEmoji]=useState(false);const [focusMode,setFocusMode]=useState(false);
 const [savedRooms,setSavedRooms]=useState<SavedRoom[]>([]);const [hostRoom,setHostRoom]=useState('');const [renaming,setRenaming]=useState<{id:string;name:string}|null>(null);const [confirmRenew,setConfirmRenew]=useState(false);const joinRole=useRef<'host'|'guest'>('guest');
 async function refreshRooms(){try{setSavedRooms(await window.vox.listRooms());}catch{}}
 // Geräteliste beim Start füllen und bei jedem An-/Abstecken (Headset einschalten, Funk-Dongle, Bluetooth) neu lesen.
 useEffect(()=>{const md=navigator.mediaDevices;if(!md)return;let alive=true;const refresh=()=>{void md.enumerateDevices().then(d=>{if(alive)setDevices(d);}).catch(()=>{});};refresh();md.addEventListener('devicechange',refresh);return()=>{alive=false;md.removeEventListener('devicechange',refresh);};},[]);
 useEffect(()=>{void refreshRooms();void window.vox.hostRoomName().then(setHostRoom).catch(()=>{});},[]);
 const [updateStatus,setUpdateStatus]=useState<UpdateStatus>({state:'idle',message:'Nach einer neuen KIZUNA-Version suchen.'});const [updateChecking,setUpdateChecking]=useState(false);const updateCheckBusy=useRef(false);
 const updateReady=updateStatus.state==='available'||updateStatus.state==='ready';const updateBusy=updateChecking||updateStatus.state==='checking'||updateStatus.state==='downloading';
 async function checkForUpdates(){if(updateCheckBusy.current)return;updateCheckBusy.current=true;setUpdateChecking(true);try{const result=await window.vox.checkForUpdates();setUpdateStatus(result);if(['current','error','disabled'].includes(result.state))setNotice(result.message);}catch{setUpdateStatus({state:'error',message:'Updateprüfung fehlgeschlagen. Bitte erneut versuchen.'});}finally{updateCheckBusy.current=false;setUpdateChecking(false);}}
 useEffect(()=>{let active=true;void window.vox.updateStatus().then(s=>{if(active)setUpdateStatus(s);}).catch(()=>{});const off=window.vox.onEvent(e=>{if(e.type==='update-status')setUpdateStatus(e.status);});return()=>{active=false;off();};},[]);
 const [online,setOnline]=useState(true);const cloud=useRef<CloudRoom|null>(null);const eventHandler=useRef<(e:any)=>void>(()=>{});
 const [avatar,setAvatar]=useState({id:'',url:''});const [publishedProfile,setPublishedProfile]=useState({name:'Spieler',bio:'',game:'',photoId:''});const [reactions,setReactions]=useState<StreamReaction[]>([]);const reactionTimers=useRef(new Set<ReturnType<typeof setTimeout>>());const [settings,setSettings]=useState<Settings>();const [assets,setAssets]=useState<Asset[]>([]);const [fingerprint,setFingerprint]=useState('');const [view,setView]=useState('room');const [error,setError]=useState('');const [notice,setNotice]=useState('');const [status,setStatus]=useState('Nicht verbunden');const [room,setRoom]=useState('');const [invite,setInvite]=useState('');const [lan,setLan]=useState(true);const [address,setAddress]=useState('');const [messages,setMessages]=useState<Chat[]>([]);const [text,setText]=useState('');const [muted,setMuted]=useState(false);const [deaf,setDeaf]=useState(false);const [soundsAllowed,setSoundsAllowed]=useState(true);const [volume,setVolume]=useState(()=>loadMix(window.localStorage));const [screenMuted,setScreenMuted]=useState<Record<string,boolean>>({});const [voiceLevels,setVoiceLevels]=useState<Record<string,number>>({});const [hiddenReactions,setHiddenReactions]=useState<Record<string,boolean>>({});const [mutedSounds,setMutedSounds]=useState<Record<string,boolean>>({});const [devices,setDevices]=useState<MediaDeviceInfo[]>([]);const [sources,setSources]=useState<{id:string;name:string;thumbnail:string}[]>([]);const [stats,setStats]=useState<string[]>([]);const [background,setBackground]=useState('');const [busy,setBusy]=useState(false);const [pendingSoundRemoval,setPendingSoundRemoval]=useState('');const [tick,update]=useState(0);
 const goalRef=useRef<()=>void>(()=>{});const mesh=useRef<Mesh|null>(null);const prefs=useRef({deaf,soundsAllowed,volume,output:settings?.output||'',hiddenReactions,mutedSounds});prefs.current={deaf,soundsAllowed,volume,output:settings?.output||'',hiddenReactions,mutedSounds};const currentRoom=useRef('');const sessionEpoch=useRef(0);const [playing]=useState(()=>new SoundPlaybackPool());const [mediaGate]=useState(()=>new MediaActivityGate(value=>window.vox.mediaActive(value),error=>setError(error instanceof Error?error.message:String(error))));
 // Gerät unter neuer ID wiederfinden (per Name); Namen für ältere Speicherstände nachtragen.
 useEffect(()=>{if(!settings||!devices.length)return;const patch:Partial<Settings>={...reconcileDevices(settings,devices)};
  for(const key of ['mic','output','cameraDevice'] as DeviceKey[]){const id=(patch as any)[key]??settings[key];const label=labelFor(devices,key,id);if(label&&label!==settings[LABEL_KEY[key]])(patch as any)[LABEL_KEY[key]]=label;}
  if(!Object.keys(patch).length)return;const next={...settings,...patch};setSettings(next);void window.vox.save(next).then(()=>{if(mesh.current&&(patch.mic||patch.output||patch.cameraDevice))mesh.current.settings=next;}).catch(()=>{});
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[devices,settings?.mic,settings?.output,settings?.cameraDevice]);
 useEffect(()=>saveMix(volume,window.localStorage),[volume]);
 function showReaction(emoji:string,name:string){const id=crypto.randomUUID();setReactions(old=>[...old.slice(-5),{id,emoji,name}]);const timeout=setTimeout(()=>{reactionTimers.current.delete(timeout);setReactions(old=>old.filter(r=>r.id!==id));},3500);reactionTimers.current.add(timeout);}
 const clearReactions=()=>{for(const t of reactionTimers.current)clearTimeout(t);reactionTimers.current.clear();setReactions([]);};
 const fail=(e:unknown)=>setError(e instanceof Error?e.message:String(e));
 async function run(fn:()=>Promise<unknown>){setError('');try{await fn();}catch(e){fail(e);}}
 useEffect(()=>{let alive=true;window.vox.load().then(data=>{if(!alive)return;setSettings(data.settings);setAssets(data.assets);setFingerprint(data.fingerprint);setInvite(data.invite);setPublishedProfile({name:data.settings.name,bio:data.settings.profileBio||'',game:data.settings.favoriteGame||'',photoId:data.settings.profilePhoto||''});const m=new Mesh(data.settings);mesh.current=m;updates.current.changed=()=>update(n=>n+1);updates.current.error=setError;m.onUpdateChannel=(id,name,dc)=>updates.current.bind(id,name,dc);m.onSpeaking=()=>update(n=>n+1);m.onChange=()=>{update(n=>n+1);mediaGate.update([...m.local.values()].some(s=>s.getTracks().some(t=>t.readyState==='live')));};mediaGate.update(false);m.onError=setError;m.onReaction=(id,name,emoji)=>{if(!prefs.current.hiddenReactions[id])showReaction(emoji,name);};m.onChat=msg=>{setMessages(old=>old.some(x=>x.id===msg.id)?old:[...old,msg].slice(-200));void window.vox.message(msg).catch(fail);};m.onSound=(blob,peerId)=>{if(prefs.current.deaf||!prefs.current.soundsAllowed||(peerId&&prefs.current.mutedSounds[peerId]))return;const url=URL.createObjectURL(blob);const audio=new Audio(url);audio.volume=prefs.current.volume.sound;playing.add(audio,url);void (async()=>{if(prefs.current.output&&'setSinkId'in audio)await audio.setSinkId(prefs.current.output);if(playing.has(audio))await audio.play();})().catch(()=>{if(playing.has(audio)){playing.remove(audio);setError('Sound konnte nicht abgespielt werden. Ausgabegerät prüfen.');}});};}).catch(fail);
 const receive=(e:any)=>{const m=mesh.current;if(!m)return;if(e.type==='welcome'&&m.self&&m.self===e.self&&m.peers.size>0){
   // Wiederverbunden nach einem Wackler: bestehende Ton-/Bildverbindungen behalten, nur Fehlendes ergänzen.
   const ids=new Set(e.peers.map((p:any)=>p.id));for(const id of [...m.peers.keys()])if(!ids.has(id))m.remove(id);
   for(const p of e.peers){if(m.peers.has(p.id))m.nudge(p.id);else m.add(p.id,p.name,true);}setStatus('Im Raum · wieder verbunden');
  }else if(e.type==='welcome'){m.clear();m.self=e.self;for(const p of e.peers)m.add(p.id,p.name,true);setStatus('Im Raum · P2P wird aufgebaut');if(joinRole.current==='guest'){const h=(e.peers||[]).find((p:any)=>p.id!==e.self)?.name;void window.vox.rememberRoom(typeof h==='string'&&h?{name:'Raum von '+h,host:h}:{}).then(()=>refreshRooms()).catch(()=>{});}}else if(e.type==='joined')m.add(e.peer.id,e.peer.name,false);else if(e.type==='left'){m.remove(e.id);qualityRef.current.removePeer(e.id);adviceRef.current.forget(e.id);setVoiceLevels(old=>{const next={...old};delete next[e.id];return next;});setHiddenReactions(old=>{const next={...old};delete next[e.id];return next;});setMutedSounds(old=>{const next={...old};delete next[e.id];return next;});}else if(e.type==='signal')void m.receive(e.from,e.data);else if(e.type==='error')setError(e.message);else if(e.type==='disconnected'){if(e.soft)setStatus('Verbindung wackelt · wird automatisch wiederhergestellt …');else{m.clear();setStatus('Serververbindung getrennt');}}else if(e.type==='resumed')m.nudge(e.id);else if(e.type==='invite'){setInvite(e.value);setView('room');setNotice('Einladung empfangen. Unter Freunden beitreten öffnen; verlasse dafür ggf. den aktuellen Raum.');}else if(e.type==='session-reminder'){setNotice('Spielabend-Erinnerung: '+(e.title||'Dein Termin'));setView('calendar');}else if(e.type==='hotkey'){if(e.action==='goal')goalRef.current();else if(e.action==='mute')setMuted(v=>!v);else setDeaf(v=>!v);}};eventHandler.current=receive;const off=window.vox.onEvent(receive);
 return()=>{alive=false;sessionEpoch.current++;playing.stopAll();mediaGate.reset();updates.current.close();cameraGeneration.current++;cameraSession.current?.stop();speechMonitor.current?.stop();speechMonitor.current=null;for(const t of reactionTimers.current)clearTimeout(t);reactionTimers.current.clear();off();cloud.current?.close();mesh.current?.close();stopMicPipeline();};},[]);
 useEffect(()=>{
  let alive=true;
  const id=settings?.profilePhoto;
  if(!id){setAvatar({id:'',url:''});return()=>{alive=false;};}
  void window.vox.asset(id).then(value=>{
   if(!alive||value.mime!=='image/jpeg'||value.bytes.length>12500)return;
   const b64=btoa(String.fromCharCode(...new Uint8Array(value.bytes)));
   setAvatar({id,url:'data:image/jpeg;base64,'+b64});
  }).catch(()=>{if(alive)setAvatar({id:'',url:''});});
  return()=>{alive=false;};
 },[settings?.profilePhoto]);
 useEffect(()=>{
  if(!mesh.current)return;
  try{
   mesh.current.setProfile({
    name:publishedProfile.name||'Spieler',bio:publishedProfile.bio,game:publishedProfile.game,
    photo:publishedProfile.photoId&&avatar.id===publishedProfile.photoId?avatar.url:''
   });
  }catch(e){setError(e instanceof Error?e.message:String(e));}
 },[publishedProfile,avatar]);
 useEffect(()=>{for(const t of mesh.current?.local.get('voice')?.getAudioTracks()||[])t.enabled=!muted&&!deaf;speechMonitor.current?.setEnabled(!muted&&!deaf);if(deaf)playing.stopAll();},[muted,deaf,tick]);
 useEffect(()=>{
  let active=true;let url='';
  if(settings?.background)void window.vox.asset(settings.background).then(a=>{
   if(!active)return;
   url=URL.createObjectURL(new Blob([new Uint8Array(a.bytes)],{type:a.mime}));
   setBackground(url);
  }).catch(e=>{if(active)fail(e);});
  else setBackground('');
  return()=>{active=false;if(url)URL.revokeObjectURL(url);};
 },[settings?.background]);
 useEffect(()=>{
  if(!room){qualityRef.current.clear();adviceRef.current.clear();setStats([]);return;}
  let pending=false;
  const timer=setInterval(async()=>{
   if(pending)return;
   const m=mesh.current;if(!m)return;
   pending=true;
   try{
    const reports=await Promise.all([...m.peers.values()].map(async p=>{
     try{const measurement=qualityRef.current.measure(p.id,p.name,await p.pc.getStats());const advice=adviceRef.current.assess(p.id,measurement);return advice?[...measurement.lines,p.name+' · Empfehlung: '+advice]:measurement.lines;}
     catch{return [p.name+' · Diagnosedaten vorübergehend nicht verfügbar'];}
    }));
    if(mesh.current===m&&currentRoom.current===room)setStats(reports.flat());
   }finally{pending=false;}
  },2500);
  return()=>{clearInterval(timer);};
 },[room]);

 latestSettings.current=settings;
 // Filter switches and the gate slider apply live to the running call (same WebRTC track, no renegotiation).
 useEffect(()=>{if(settings)void micPipeline.current?.apply(micFilterOptions(settings));},[settings?.aiNoise,settings?.gate,settings?.gateDb]);
 // Another microphone or browser filter: capture again and swap the source inside the filter chain.
 useEffect(()=>{
  const p=micPipeline.current;if(!settings||!p)return;
  const key=captureKey(settings);if(key===micCapture.current)return;
  micCapture.current=key;let alive=true;const epoch=sessionEpoch.current;
  void navigator.mediaDevices.getUserMedia({audio:micConstraints(settings),video:false}).then(raw=>{
   if(!alive||micPipeline.current!==p||sessionEpoch.current!==epoch){raw.getTracks().forEach(t=>t.stop());return;}
   p.replaceSource(raw);
  }).catch(fail);
  return()=>{alive=false;};
 },[settings?.mic,settings?.noise,settings?.echo,settings?.gain]);
 async function voice(){
  const m=mesh.current!,epoch=sessionEpoch.current;
  if(m.local.has('voice')){speechMonitor.current?.stop();speechMonitor.current=null;m.setLocal('voice');stopMicPipeline();return;}
  const s=settings!;
  const stream=await navigator.mediaDevices.getUserMedia({audio:micConstraints(s),video:false});
  if(sessionEpoch.current!==epoch||mesh.current!==m||!currentRoom.current){stream.getTracks().forEach(t=>t.stop());return;}
  // Raw microphone → KIZUNA filter chain. Peers receive the chain's output track; if the chain fails, the raw track.
  const pipeline=await MicPipeline.create(stream,micFilterOptions(s),setNotice).catch(e=>{setNotice('Mikrofonfilter nicht verfügbar, Mikrofon läuft ungefiltert: '+(e instanceof Error?e.message:String(e)));return null;});
  if(sessionEpoch.current!==epoch||mesh.current!==m||!currentRoom.current){pipeline?.stop();stream.getTracks().forEach(t=>t.stop());return;}
  stopMicPipeline();
  if(pipeline){micPipeline.current=pipeline;micCapture.current=captureKey(s);if(latestSettings.current)void pipeline.apply(micFilterOptions(latestSettings.current));}
  const sent=pipeline?.output??stream;
  m.setLocal('voice',sent);
  for(const track of sent.getAudioTracks())track.enabled=!muted&&!deaf;
  const meter=new VoiceActivityMonitor(sent,active=>{if(sessionEpoch.current===epoch&&mesh.current===m&&m.local.get('voice')===sent)m.setSpeaking(active);});
  speechMonitor.current?.stop();speechMonitor.current=meter;meter.setEnabled(!muted&&!deaf);
  try{await meter.start();}
  catch{meter.stop();if(speechMonitor.current===meter)speechMonitor.current=null;if(sessionEpoch.current===epoch)setNotice('Mikrofon aktiv; Sprecheranzeige auf diesem Gerät nicht verfügbar.');}
  if(sessionEpoch.current!==epoch||mesh.current!==m||m.local.get('voice')!==sent){meter.stop();sent.getTracks().forEach(t=>t.stop());if(pipeline&&micPipeline.current===pipeline)stopMicPipeline();else pipeline?.stop();return;}
  const ended=()=>{if(speechMonitor.current===meter&&sessionEpoch.current===epoch){meter.stop();speechMonitor.current=null;m.setSpeaking(false);if(m.local.get('voice')===sent)m.setLocal('voice');}if(pipeline&&micPipeline.current===pipeline)stopMicPipeline();};
  if(pipeline)pipeline.onSourceEnded=ended;else sent.getAudioTracks()[0]?.addEventListener('ended',ended,{once:true});
  const devices=await navigator.mediaDevices.enumerateDevices().catch(()=>[]);
  if(sessionEpoch.current===epoch&&mesh.current===m)setDevices(devices);
 }
 async function screen(id:string){
  const m=mesh.current!,epoch=sessionEpoch.current,s=settings!;
  await window.vox.capture({id,audio:s.systemAudio});
  if(sessionEpoch.current!==epoch||mesh.current!==m||!currentRoom.current)return;
  setSources([]);
  const stream=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:s.resolution==='native'?7680:Math.round(Number(s.resolution)*16/9)},height:{ideal:s.resolution==='native'?4320:Number(s.resolution)},frameRate:{ideal:Number(s.fps),max:Number(s.fps)}},audio:s.systemAudio});
  if(sessionEpoch.current!==epoch||mesh.current!==m||!currentRoom.current){stream.getTracks().forEach(t=>t.stop());return;}
  const track=stream.getVideoTracks()[0];
  if(!track){stream.getTracks().forEach(t=>t.stop());throw Error('Bildschirmfreigabe enthält kein Videosignal.');}
  const height=s.resolution==='native'?undefined:Number(s.resolution);
  await track.applyConstraints({height:height?{ideal:height,max:height}:undefined,frameRate:{ideal:Number(s.fps),max:Number(s.fps)}}).catch(()=>{});
  if(sessionEpoch.current!==epoch||mesh.current!==m||!currentRoom.current){stream.getTracks().forEach(t=>t.stop());return;}
  track.contentHint=s.profile==='motion'?'motion':s.profile==='detail'?'detail':'';
  track.onended=()=>{if(sessionEpoch.current===epoch&&mesh.current===m&&m.local.get('screen')===stream)m.setLocal('screen');};
  m.setLocal('screen',stream);
 }
 async function camera(){if(cameraBusy)return;const m=mesh.current!;const generation=++cameraGeneration.current;setCameraBusy(true);try{if(m.local.has('camera')){m.setLocal('camera');cameraSession.current?.stop();cameraSession.current=null;}else{const session=await startCamera(settings!,setError);if(generation!==cameraGeneration.current){session.stop();return;}cameraSession.current=session;m.setLocal('camera',session.stream);}}finally{setCameraBusy(false);}}
 async function applyQuality(next:Settings=settings!){await window.vox.save(next);const m=mesh.current!;const previous=m.settings;m.settings=next;const track=m.local.get('screen')?.getVideoTracks()[0];if(track){const height=next.resolution==='native'?undefined:Number(next.resolution);await track.applyConstraints({height:height?{ideal:height,max:height}:undefined,frameRate:{ideal:Number(next.fps),max:Number(next.fps)}});track.contentHint=next.profile==='motion'?'motion':next.profile==='detail'?'detail':'';}await m.bitrate();if(m.local.has('camera')&&(['cameraDevice','cameraResolution','cameraBackground'] as const).some(key=>previous[key]!==next[key])){const generation=++cameraGeneration.current;setCameraBusy(true);try{const fresh=await startCamera(next,setError);if(generation!==cameraGeneration.current){fresh.stop();return;}m.setLocal('camera',fresh.stream);cameraSession.current?.stop();cameraSession.current=fresh;}finally{setCameraBusy(false);}}setNotice('Qualität angewendet. Tatsächliche Sendewerte stehen unter dem Stream.');}
 async function refreshInvite(){setShareLink(await window.vox.getInvite());}
 async function enter(host:boolean,savedId?:string){sessionEpoch.current++;joinRole.current=host?'host':'guest';setHiddenReactions({});setMutedSounds({});setVoiceLevels({});setScreenMuted({});updates.current.close();setShareLink('');cloud.current?.close();cloud.current=null;mesh.current!.clear();mesh.current!.transport=message=>window.vox.signal(message);const result=host?await window.vox.host({lan,address,online}):savedId?await window.vox.joinSaved(savedId):await window.vox.join(invite);if(result.cloud){cloud.current=new CloudRoom(result.cloud,settings!,e=>eventHandler.current(e));mesh.current!.transport=message=>cloud.current!.signal(message);}setRoom(result.room);setShowKickoffWisdom(false);currentRoom.current=result.room;setMessages(await window.vox.history(result.room));setStatus(`Verbinde mit ${result.address}`);}
 async function leave(){sessionEpoch.current++;currentRoom.current='';playing.stopAll();setHiddenReactions({});setMutedSounds({});setVoiceLevels({});setScreenMuted({});updates.current.close();clearReactions();speechMonitor.current?.stop();speechMonitor.current=null;cameraGeneration.current++;cameraSession.current?.stop();cameraSession.current=null;setShareLink('');cloud.current?.close();cloud.current=null;await window.vox.leave();mesh.current?.close();stopMicPipeline();setRoom('');currentRoom.current='';setMessages([]);setStatus('Nicht verbunden');update(n=>n+1);}
 async function send(){if(!text.trim()||!mesh.current?.self)return;const msg={id:crypto.randomUUID(),sender:mesh.current.self,name:settings!.name,text:text.trim(),time:Date.now()};await window.vox.message(msg);mesh.current.broadcast({type:'chat',id:msg.id,text:msg.text});setMessages(old=>[...old,msg].slice(-200));setText('');}
 async function shareGameSession(s:GameSession){
  const m=mesh.current;if(!room||!m?.self)throw Error('Zum Teilen im Chat zunächst einem Raum beitreten.');
  const message=s.title+' · '+s.game+' · '+new Date(s.startsAt).toLocaleString('de-DE',{dateStyle:'full',timeStyle:'short'})+(s.repeat==='weekly'?' · wöchentlich':'')+(s.notes?' · '+s.notes:'');
  const msg:Chat={id:crypto.randomUUID(),sender:m.self,name:settings!.name,text:message.slice(0,4000),time:Date.now()};
  await window.vox.message(msg);m.broadcast({type:'chat',id:msg.id,text:msg.text});setMessages(old=>[...old,msg].slice(-200));
 }
 async function importFile(kind:string,cameraOnly=false){const a=await window.vox.importAsset(kind);if(a){setAssets(old=>[...old.filter(x=>x.id!==a.id),a]);if(kind==='avatar'){const next={...settings!,profilePhoto:a.id};await window.vox.save(next);setSettings(next);setPublishedProfile({name:next.name,bio:next.profileBio,game:next.favoriteGame,photoId:next.profilePhoto});}if(kind==='background'){const s=cameraOnly?{...settings!,cameraBackground:a.id}:{...settings!,background:a.id};await window.vox.save(s);setSettings(s);}}}
 async function preview(a:Asset){const data=await window.vox.asset(a.id);const url=URL.createObjectURL(new Blob([new Uint8Array(data.bytes)],{type:data.mime}));const audio=new Audio(url);audio.volume=volume.sound;playing.add(audio,url);const sink=settings?.output;if(sink&&'setSinkId' in audio)await (audio as any).setSinkId(sink).catch(()=>{});await audio.play();}
 async function sound(a:Asset){if(busy)return;setBusy(true);try{const data=await window.vox.asset(a.id);await mesh.current!.sound(new Blob([new Uint8Array(data.bytes)],{type:data.mime}));}finally{setBusy(false);}}
 if(!settings)return <div className="loading">KIZUNA wird gestartet … {error}</div>;
 const change=<K extends keyof Settings>(key:K,value:Settings[K])=>setSettings(s=>({...s!,[key]:value}));const goalAsset=assets.find(a=>a.kind==='sound'&&a.id===settings?.goalSound);
 const playGoal=()=>{if(!mesh.current||!room)return;if(!goalAsset){setView('sounds');setNotice('Wähle im Soundboard bei einem Sound „⚽ Als Torhymne“. Danach reicht ein Klick auf „⚽ Tor!“ oder Strg + Shift + G.');return;}void run(()=>sound(goalAsset));};goalRef.current=playGoal;
 const pickGoal=(id:string)=>void run(async()=>{const goalSound=settings?.goalSound===id?'':id;await window.vox.save({...settings!,goalSound});setSettings(s=>({...s!,goalSound}));setNotice(goalSound?'Torhymne gespeichert. Im Raum: „⚽ Tor!“ oder Strg + Shift + G.':'Torhymne entfernt.');});
 // Gerätewahl wird sofort gespeichert (nicht erst mit „Einstellungen speichern“) und wirkt gleich, auch im Gespräch.
 const pickDevice=(key:DeviceKey,id:string)=>{if(!settings)return;const next={...settings,[key]:id,[LABEL_KEY[key]]:labelFor(devices,key,id)} as Settings;setSettings(next);void run(async()=>{if(mesh.current)await applyQuality(next);else await window.vox.save(next);});};
 const deviceOptions=(key:DeviceKey,fallback:string)=>{const id=settings?.[key]||'';const list=devices.filter(d=>d.kind===KIND[key]);return <><option value="">Windows-Standard</option>{list.map(d=><option key={d.deviceId} value={d.deviceId}>{d.label||fallback}</option>)}{id&&!list.some(d=>d.deviceId===id)&&<option value={id}>{(settings?.[LABEL_KEY[key]]||fallback)+' (nicht verbunden)'}</option>}</>;};
 const pickSkin=(skin:Settings['skin'])=>void run(async()=>{const next={...settings!,skin};await window.vox.save(next);setSettings(s=>({...s!,skin}));setNotice('Skin gespeichert.');});const m=mesh.current;const remote=m?.remotes()||[];const videos=remote.filter(r=>r.stream.getVideoTracks().some(t=>t.readyState==='live'));const local=[...(m?.local||[])].filter(([kind])=>kind!=='voice');
 const indigo=settings.skin==='indigostream';
 return <div data-room={!!room} data-view={view} data-panel={indigoPanel||''} className={`app ${settings.theme} skin-${settings.skin}${focusMode&&room&&view==='room'?' focus-ui':''}`} style={{'--accent':indigo?'#c3a6f5':settings.accent,backgroundImage:background&&!indigo?`linear-gradient(#101319aa,#101319dd),url(${background})`:undefined} as React.CSSProperties}>
  {indigo&&<div className="indigo-topbar"><b>KIZUNA</b><button aria-expanded={indigoPanel==='rooms'} onClick={()=>setIndigoPanel(p=>p==='rooms'?null:'rooms')}>Räume ▾</button><span className="indigo-status"><i className={room?'dot':'dot off'}/>{room?'Im Raum':'Nicht verbunden'}</span><span className="indigo-top-actions">{room&&<><button onClick={()=>void run(()=>window.vox.copyInvite().then(()=>setNotice('Einladung kopiert.')))}>Einladen</button><button className="danger" onClick={()=>void run(leave)}>Verlassen</button></>}<button aria-expanded={indigoPanel==='people'} onClick={()=>setIndigoPanel(p=>p==='people'?null:'people')}>Teilnehmer · {(m?.peers.size||0)+(room?1:0)}</button><button disabled={!room||view!=='room'} aria-expanded={indigoPanel==='chat'} onClick={()=>setIndigoPanel(p=>p==='chat'?null:'chat')}>Chat</button><button aria-label="Seitenbereich schließen" disabled={!indigoPanel} onClick={()=>setIndigoPanel(null)}>×</button></span></div>}
  <nav className="rail"><button className="brand" title="KIZUNA" onClick={()=>setView('room')}>K<span>Z</span></button><span className="rail-line"/><button className={view==='room'?'selected':''} onClick={()=>setView('room')} title="Raum">◈</button><button className={view==='sounds'?'selected':''} onClick={()=>setView('sounds')} title="Soundboard">♫</button><button className={view==='calendar'?'selected':''} onClick={()=>setView('calendar')} title="Spielkalender">▦</button><button className={view==='settings'?'selected':''} onClick={()=>setView('settings')} title="Einstellungen">⚙</button><button type="button" className={'rail-update'+(updateReady?' has-update':'')} disabled={updateBusy} onClick={()=>void checkForUpdates()} title={updateReady?updateStatus.message+' Jetzt aktualisieren.':'Nach Updates suchen'} aria-label={updateReady?'Update verfügbar – jetzt aktualisieren':'Nach Updates suchen'}>⟳{updateReady&&<i aria-hidden="true"/>}</button><small>ALPHA</small></nav>
  <aside className="channels"><h2>Dein Spielabend<span>PLAY. TALK. SHARE. REACT.</span></h2><p className="eyebrow">DEIN BEREICH</p><button className="channel active" onClick={()=>setView('room')}># &nbsp; lounge</button><button className="channel" onClick={()=>setView('sounds')}>♫ &nbsp; soundboard</button><p className="eyebrow">VERBINDUNG</p><div className="connection"><i className={room?'dot':'dot off'}/><b>{status}</b><p>Bis zu 4 Personen · keine Zeitbegrenzung</p></div>{room&&<><button className="wide" onClick={()=>void run(async()=>{await window.vox.copyInvite();await refreshInvite();setNotice('Einladung kopiert – nur mit deinen Freunden teilen.');})}>Einladung kopieren</button><button className="wide" onClick={()=>void run(refreshInvite)}>Direktlink anzeigen</button><button className="wide" onClick={()=>void run(()=>window.vox.emailInvite())}>Per E-Mail einladen</button><button className="wide" onClick={()=>void run(()=>updates.current.publish())}>Update für Freunde freigeben</button>{shareLink&&<label>Dein Einladungslink<textarea readOnly aria-label="Dein Einladungslink" value={shareLink} onFocus={e=>e.target.select()}/><small>Öffnet das installierte KIZUNA. Falls nicht anklickbar: kopieren und bei „Freunden beitreten“ einfügen.</small></label>}<button className="wide subtle" onClick={()=>void run(leave)}>Raum verlassen</button></>}<section className="app-updates" aria-label="KIZUNA aktualisieren"><b>KIZUNA {APP_VERSION}</b><button className="wide" disabled={updateChecking||updateStatus.state==='checking'||updateStatus.state==='downloading'} onClick={()=>void checkForUpdates()}>{updateChecking||updateStatus.state==='checking'?'Suche nach Updates …':updateStatus.state==='downloading'?'Update wird geladen …':updateStatus.state==='ready'?'Update installieren':updateStatus.state==='available'?'Update herunterladen':'Nach Updates suchen'}</button><p role="status">{updateStatus.message}</p></section><div className="side-bottom"><div className="avatar">{avatar.id===settings.profilePhoto&&avatar.url?<img src={avatar.url} alt="Dein Profilbild"/>:settings.name.slice(0,2).toUpperCase()}</div><b>{settings.name}<small>Lokales Profil</small></b></div></aside>
  <main><header><div><span className="eyebrow">KIZUNA / {view==='room'?'LOUNGE':view==='sounds'?'SOUNDBOARD':view==='calendar'?'SPIELKALENDER':'EINSTELLUNGEN'}</span><h1>{view==='room'?'Zusammen spielt’s sich besser.':view==='sounds'?'Der richtige Sound. Im richtigen Moment.':view==='calendar'?'Deine nächsten Spielabende.':'Dein Setup.'}</h1></div><span className="pill">P2P FIRST</span></header>
  {showKickoffWisdom&&!room&&!indigo&&<aside className="kickoff-wisdom" aria-label="Fußballweisheit zum Start">
   <div><span className="kickoff-wisdom-kicker">ANPFIFF · FUSSBALLWEISHEIT</span><p>„{kickoffWisdom.text}“</p></div>
   <button type="button" aria-label="Fußballweisheit schließen" title="Schließen" onClick={()=>setShowKickoffWisdom(false)}>×</button>
  </aside>}
  {error&&<div role="alert" className="alert">{error}<button onClick={()=>setError('')}>×</button></div>}{notice&&<div role="status" className="notice">{notice}<button onClick={()=>setNotice('')}>×</button></div>}
  {(updates.current.availableVersion||updates.current.progress)&&<div className="update-panel" role="status"><b>KIZUNA-Updates · installiert: {APP_VERSION}</b>{updates.current.availableVersion&&<p>Version {updates.current.availableVersion} im Raum verfügbar. Für denselben Funktionsumfang bitte aktualisieren.</p>}<p>{updates.current.progress||'Der Freund mit der neuen Version kann den signierten Installer über „Update für Freunde freigeben“ bereitstellen.'}</p>{[...updates.current.links].filter(([,l])=>l.offer).map(([id,l])=><button key={id} disabled={!!updates.current.receiving} onClick={()=>void run(()=>updates.current.accept(id))}>Update {l.offer!.version} von {l.name} herunterladen</button>)}{updates.current.ready&&<button className="primary" onClick={()=>void run(()=>window.vox.installUpdate(updates.current.ready))}>Geprüftes Update installieren</button>}</div>}
  {view==='room'&&<>{!room?<section className="welcome"><div className="welcome-icon">↔</div><h2>Ein Raum für deine Crew.</h2><p>Sprache, parallele Screens und eigene Sounds. Direkt zwischen euren PCs.</p><div className="saved-rooms" aria-label="Meine Räume"><h3>Meine Räume</h3>{savedRooms.length===0?<p className="muted">Noch keine gespeicherten Räume. Wenn du einer Einladung folgst, bleibt der Raum hier dauerhaft gespeichert – ohne neuen Link.</p>:<ul>{savedRooms.map(r=><li key={r.id}>{renaming?.id===r.id?<form onSubmit={ev=>{ev.preventDefault();void run(async()=>{await window.vox.renameRoom({id:r.id,name:renaming.name});setRenaming(null);await refreshRooms();});}}><input aria-label="Raumname" autoFocus maxLength={48} value={renaming.name} onChange={ev=>setRenaming({id:r.id,name:ev.target.value})}/><button type="submit">Speichern</button><button type="button" className="subtle" onClick={()=>setRenaming(null)}>Abbrechen</button></form>:<><div><b>{r.name}</b><small>{r.host?`Gastgeber: ${r.host} · `:''}{r.online?'Online':'LAN/VPN'}{r.lastJoined?` · zuletzt ${new Date(r.lastJoined).toLocaleDateString('de-DE')}`:''}</small></div><button className="primary" onClick={()=>void run(()=>enter(false,r.id))}>Betreten</button><button className="subtle" title="Umbenennen" aria-label={`${r.name} umbenennen`} onClick={()=>setRenaming({id:r.id,name:r.name})}>✎</button><button className="subtle" title="Aus der Liste entfernen" aria-label={`${r.name} entfernen`} onClick={()=>void run(async()=>{await window.vox.forgetRoom(r.id);await refreshRooms();})}>✕</button></>}</li>)}</ul>}<small className="muted">Ein Raum ist erreichbar, solange der Gastgeber KIZUNA geöffnet hat. Ist er offline, zeigt KIZUNA das an – dann einfach später erneut „Betreten“.</small></div><div className="join-grid"><article><h3>Mein Raum</h3><p>Dein dauerhafter Raum: gleicher Link nach jedem Neustart. Lass KIZUNA geöffnet, damit Freunde beitreten können.</p><input aria-label="Name deines Raums" maxLength={48} placeholder="Name deines Raums (z. B. Bundesliga-Abend)" value={hostRoom} onChange={e=>setHostRoom(e.target.value)} onBlur={()=>{if(hostRoom.trim())void run(async()=>{setHostRoom(await window.vox.setHostRoomName(hostRoom));});}}/><label className="check"><input type="checkbox" checked={online} onChange={e=>setOnline(e.target.checked)}/> Online-Raum (kostenloses Signaling)</label>{!online&&<><label className="check"><input type="checkbox" checked={lan} onChange={e=>setLan(e.target.checked)}/> Im LAN/VPN erreichbar</label><input aria-label="Host-IP" placeholder="Eigene LAN-/VPN-IP (automatisch)" value={address} onChange={e=>setAddress(e.target.value)}/></>}<button className="primary" onClick={()=>void run(()=>enter(true))}>Meinen Raum öffnen →</button>{!confirmRenew?<button className="subtle" onClick={()=>setConfirmRenew(true)}>Einladung erneuern …</button>:<div className="confirm" role="alertdialog" aria-label="Einladung erneuern"><p><b>Achtung:</b> Eine neue Einladung ersetzt <b>alle</b> bisherigen Links. Alle bisher eingeladenen Freunde verlieren den Zugang und brauchen den neuen Link.</p><button className="danger" onClick={()=>void run(async()=>{await window.vox.renewInvite();setConfirmRenew(false);setNotice('Neue Einladung erzeugt. Öffne deinen Raum und teile den neuen Link.');})}>Ja, alle alten Einladungen widerrufen</button><button className="subtle" onClick={()=>setConfirmRenew(false)}>Abbrechen</button></div>}</article><article><h3>Freunden beitreten</h3><p>Füge die Einladung deines Freundes ein. Kein Serverkonto und keine Router-Einrichtung für direkte P2P-Verbindungen.</p><textarea aria-label="Einladung" placeholder="voxrally://join/…" value={invite} onChange={e=>setInvite(e.target.value)}/><button onClick={()=>void run(()=>enter(false))}>Raum beitreten</button></article></div></section>:<><VideoStage embeddedCameras={indigo} reactions={reactions} screenMuted={screenMuted} onToggleScreenMute={id=>setScreenMuted(old=>({...old,[id]:!(old[id]??true)}))} screenVolume={volume.screen} deafened={deaf} output={settings.output} onAudioError={setError} controls={<><ParticipantAudio participants={[...(m?.peers.values()||[])].map(p=>({id:p.id,name:p.profile?.name||p.name,connected:p.pc.connectionState==='connected'}))} levels={voiceLevels} onChange={(id,level)=>setVoiceLevels(old=>({...old,[id]:level}))} hiddenReactions={hiddenReactions} onToggleReactions={id=>setHiddenReactions(old=>({...old,[id]:!old[id]}))} mutedSounds={mutedSounds} onToggleSounds={id=>setMutedSounds(old=>({...old,[id]:!old[id]}))}/><ReactionPicker send={emoji=>{if(!m?.sendReaction(emoji)){setNotice("Reaktion zu schnell gesendet oder ungültig.");return;}showReaction(emoji,settings.name);}}
 favorites={settings.favoriteReactions}
 onToggleFavorite={emoji=>void run(async()=>{
  const current=settings.favoriteReactions;
  const nextFav=current.includes(emoji)?current.filter(x=>x!==emoji):[...current,emoji];
  if(nextFav.length>12){setNotice('Maximal 12 Favoriten möglich.');return;}
  const next={...settings,favoriteReactions:nextFav};
  await window.vox.save(next);setSettings(next);
 })}/><button className="focus-toggle" type="button" aria-pressed={focusMode} onClick={()=>setFocusMode(v=>!v)}>{focusMode?'▣ Normalansicht':'▣ Fokusmodus'}</button><details className="stream-sounds"><summary>♫ Sounds</summary><div className="quality-popover"><button onClick={()=>void run(()=>importFile('sound'))}>+ Sound importieren</button><button onClick={()=>playing.stopAll()}>Wiedergabe stoppen</button>{assets.filter(a=>a.kind==='sound').map(a=><button key={a.id} disabled={busy} onClick={()=>void run(()=>sound(a))}>{a.name}</button>)}</div></details><StreamQuality settings={settings} onChange={setSettings} onApply={()=>void run(applyQuality)}/></>} tiles={[...local.map(([kind,stream])=>({id:'local:'+stream.id,owner:'local',name:'Du',avatar:avatar.id===settings.profilePhoto?avatar.url:'',kind,local:true,stream,speaking:!!m?.localSpeaking})),...videos.map(r=>({id:r.peer+':'+r.stream.id,owner:r.peer,name:m?.peers.get(r.peer)?.profile?.name||r.name,avatar:m?.peers.get(r.peer)?.profile?.photo||'',kind:r.kind,local:false,stream:r.stream,speaking:!!m?.peers.get(r.peer)?.speaking}))]}/><details className="quality"><summary>Verbindungsdiagnose</summary><button type="button" className="quality-copy" onClick={()=>void run(async()=>{
   const report=buildDiagnosticReport(APP_VERSION,settings,stats);
   await window.vox.copyDiagnostics(report);
   setNotice('Diagnose kopiert. Teilnehmernamen können enthalten sein – vor Weitergabe prüfen.');
  })}>Diagnosebericht kopieren</button>{stats.map((s,i)=><div key={i}>{s}</div>)}{m?.local.has('screen')&&<div>{m.peers.size} Empfänger · eingestelltes Uploadbudget bis ca. {(m.peers.size*settings.bitrate).toFixed(0)} Mbit/s</div>}</details><section className="chat"><h3># lounge <small>lokal gespeichert</small></h3><div className="messages">{messages.length===0&&<p className="muted">Hier beginnt euer Spielabend.</p>}{messages.map(msg=><article key={msg.id}><div className="avatar small">{msg.name.slice(0,2)}</div><div><b>{msg.name}</b><time>{new Date(msg.time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</time><p>{msg.text}</p></div></article>)}</div><form onSubmit={e=>{e.preventDefault();void run(send);}}><input aria-label="Nachricht" maxLength={4000} placeholder="Nachricht an die Lounge …" value={text} onChange={e=>setText(e.target.value)}/><button type="button" aria-label="Smileys" aria-expanded={showEmoji} onClick={()=>setShowEmoji(v=>!v)}>☺</button><button type="submit" className="primary" disabled={!m?.self}>Senden</button></form>{showEmoji&&<div className="emoji-picker" aria-label="Smiley-Auswahl">{['😀','😂','🥳','😍','😎','😢','😡','🤔','👍','👎','👏','❤️','🔥','⚽','🥅','🏆','🎮','🎉','🚀','💪','🟨','🟥','🤝','🙌'].map(emoji=><button key={emoji} onClick={()=>{setText(t=>(t+emoji).slice(0,4000));setShowEmoji(false);}}>{emoji}</button>)}</div>}</section><details className="room-sounds"><summary>♫ Torhymnen & Sounds</summary><button onClick={()=>void run(()=>importFile('sound'))}>+ Sound importieren</button><button onClick={()=>playing.stopAll()}>Sounds stoppen</button>{assets.filter(a=>a.kind==='sound').map(a=><button key={a.id} disabled={busy} onClick={()=>void run(()=>sound(a))}>{a.name}</button>)}</details></>}</>}
  {view==='calendar'&&<GameCalendar onShare={room?shareGameSession:undefined}/>}
  {view==='sounds'&&<section className="panel"><h2>Deine Soundbibliothek</h2><p>Eigene Dateien bis 10 MB. Sounds werden über die verschlüsselte Peer-Verbindung übertragen. Die erste Übertragung braucht Zeit.</p><button className="primary" onClick={()=>void run(()=>importFile('sound'))}>+ Sound importieren</button>
  <button type="button" onClick={()=>void run(async()=>{
   const sounds=await window.vox.installBuiltinSounds();
   setAssets(old=>[...old.filter(a=>!sounds.some(s=>s.id===a.id)),...sounds]);
   setNotice(sounds.length+' mitgelieferte Stadion-Sounds hinzugefügt. Herkunft und Lizenz: docs/SOUND_SOURCES.md.');
  })}>Mitgelieferte Stadion-Sounds hinzufügen</button><label className="check"><input type="checkbox" checked={soundsAllowed} onChange={e=>setSoundsAllowed(e.target.checked)}/> Sounds anderer Teilnehmer erlauben</label><div className="sound-grid">{assets.filter(a=>a.kind==='sound').map(a=><div className="sound-library-card" key={a.id}>
    <button type="button" disabled={busy} title="Im Raum für alle abspielen" onClick={()=>void run(()=>sound(a))}><span>♫</span>{a.name}</button>
    <button type="button" className={'subtle sound-goal'+(settings.goalSound===a.id?' on':'')} aria-pressed={settings.goalSound===a.id} title="Diesen Sound mit „⚽ Tor!“ abspielen" onClick={()=>pickGoal(a.id)}>{settings.goalSound===a.id?'⚽ Torhymne':'⚽ Als Torhymne'}</button>
    <button type="button" className="subtle sound-preview" title="Vorschau – nur du hörst das" aria-label={`Vorschau  (nur lokal)`} onClick={()=>void run(()=>preview(a))}>▶ Vorschau</button>
    {pendingSoundRemoval===a.id?<div className="sound-removal-confirm">
     <button type="button" disabled={busy} onClick={()=>void run(async()=>{
      if(await window.vox.deleteSound(a.id)){setAssets(old=>old.filter(x=>x.id!==a.id));setNotice('Sound aus deiner lokalen Bibliothek entfernt.');}
      setPendingSoundRemoval('');
     })}>Löschen bestätigen</button>
     <button type="button" onClick={()=>setPendingSoundRemoval('')}>Abbrechen</button>
    </div>:<button type="button" className="sound-remove-button" onClick={()=>setPendingSoundRemoval(a.id)}>Sound entfernen</button>}
   </div>)}</div>{busy&&<p>Sound wird an die Teilnehmer übertragen …</p>}<p className="muted">Keine Vereins- oder Gamesounds mitgeliefert. Verwende eigene Dateien.</p></section>}
  {view==='settings'&&<section className="panel settings"><div><h2>Profil & Design</h2><ProfilePanel settings={settings} photo={avatar.id===settings.profilePhoto?avatar.url:''} onChange={change} onUpload={()=>void run(()=>importFile('avatar'))} onSave={()=>void run(async()=>{await window.vox.save(settings);setPublishedProfile({name:settings.name,bio:settings.profileBio,game:settings.favoriteGame,photoId:settings.profilePhoto});setNotice('Profil gespeichert und an verbundene Teilnehmer übermittelt.');})}/><SkinPicker value={settings.skin} onChange={pickSkin}/><label>Anzeigename<input value={settings.name} maxLength={48} onChange={e=>change('name',e.target.value)}/></label><label>Theme<select value={settings.theme} onChange={e=>change('theme',e.target.value as Settings['theme'])}><option value="dark">Dark</option><option value="oled">OLED</option><option value="light">Light</option></select></label><label>Akzent<input type="color" value={settings.accent} onChange={e=>change('accent',e.target.value)}/></label><button onClick={()=>void run(()=>importFile('background'))}>Hintergrund importieren</button><label>Hintergrund<select value={settings.background} onChange={e=>change('background',e.target.value)}><option value="">Keiner</option>{assets.filter(a=>a.kind==='background').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><small>Lokaler Identitäts-Fingerprint (Peer-Verifikation noch offen)</small><code>{fingerprint}</code></div>
   <div><h2>Sprache & Audio</h2><AudioCheck settings={settings}/><DeviceCheck settings={settings}/><label>Webcam<select aria-label="Webcam" value={settings.cameraDevice} onChange={e=>pickDevice('cameraDevice',e.target.value)}>{deviceOptions('cameraDevice','Webcam')}</select></label><label>Webcam-Hintergrund<select aria-label="Webcam-Hintergrund" value={settings.cameraBackground} onChange={e=>change('cameraBackground',e.target.value)}><option value="">Original</option><option value="blur">Hintergrund weichzeichnen</option>{assets.filter(a=>a.kind==='background').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><button onClick={()=>void run(()=>importFile('background',true))}>Eigenes Hintergrundbild importieren</button><p>Freistellung läuft lokal. Speichern und Kamera neu einschalten. Effekte benötigen zusätzliche Rechenleistung.</p><button onClick={()=>void run(async()=>setDevices(await navigator.mediaDevices.enumerateDevices()))}>Geräte aktualisieren</button><label>Mikrofon<select value={settings.mic} onChange={e=>pickDevice('mic',e.target.value)}>{deviceOptions('mic','Mikrofon')}</select></label><label>Ausgabe<select value={settings.output} onChange={e=>pickDevice('output',e.target.value)}>{deviceOptions('output','Ausgabe')}</select></label>{([['noise','Rauschunterdrückung'],['echo','Echounterdrückung'],['gain','Automatische Verstärkung'],['systemAudio','Systemaudio beim Bildschirmteilen']] as const).map(([k,label])=><label className="check" key={k}><input type="checkbox" checked={settings[k]} onChange={e=>change(k,e.target.checked)}/>{label}</label>)}<MicFilterControls settings={settings} onChange={change}/>{(['voice','screen','sound'] as const).map(k=><label key={k}>{k==='voice'?'Sprache (über 100 % = verstärkt)':k==='screen'?'Spielaudio':'Soundboard'} {Math.round(volume[k]*100)} %<input type="range" min="0" max={k==='voice'?MAX_VOICE_BOOST:1} step="0.05" value={volume[k]} onChange={e=>setVolume(v=>({...v,[k]:Number(e.target.value)}))}/></label>)}</div>
   <div><h2>Streamqualität</h2><button onClick={()=>setSettings(s=>({...s!,profile:'detail',resolution:'native',fps:'30',bitrate:20}))}>Scharfe Details · Native / 30 FPS</button><label>Profil<select value={settings.profile} onChange={e=>change('profile',e.target.value as Settings['profile'])}><option value="detail">Football Manager / Details</option><option value="motion">Shooter / Bewegung</option><option value="auto">Standard</option></select></label><label>Auflösung<select value={settings.resolution} onChange={e=>change('resolution',e.target.value as Settings['resolution'])}>{['720','1080','1440','2160','native'].map(r=><option key={r} value={r}>{r==='native'?'Native':r+'p'}</option>)}</select></label><label>FPS<select value={settings.fps} onChange={e=>change('fps',e.target.value as Settings['fps'])}><option>30</option><option>60</option></select></label><label>Max. Mbit/s je Empfänger<input type="number" min="1" max="80" value={settings.bitrate} onChange={e=>change('bitrate',Number(e.target.value))}/></label><p className="muted">Angeforderte Qualität. Tatsächliche Sendewerte erscheinen im Raum. Änderungen beim nächsten Capture.</p></div>
   <div><h2>TURN-Fallback</h2><p>Optionaler eigener Relay-Server, falls direkte Verbindungen scheitern. Serverbandbreite kann Kosten verursachen.</p><label>TURN-URL<input placeholder="turns:server.example:5349" value={settings.turnUrl} onChange={e=>change('turnUrl',e.target.value)}/></label><label>Benutzer<input value={settings.turnUser} onChange={e=>change('turnUser',e.target.value)}/></label><label>Passwort<input type="password" autoComplete="off" value={settings.turnPassword} onChange={e=>change('turnPassword',e.target.value)}/></label><p className="muted">Gespeichert mit Windows-Verschlüsselung. Neue Verbindungen übernehmen Änderungen.</p></div><button className="primary save" onClick={()=>void run(async()=>{await applyQuality();setNotice('Einstellungen gespeichert. Mikrofon- und Filteränderungen wirken sofort, auch im laufenden Gespräch.');})}>Einstellungen speichern</button></section>}
  <div className="hidden-audio">{remote.filter(r=>r.kind!=='screen'&&r.stream.getAudioTracks().some(t=>t.readyState==='live')).map(r=><RemoteAudio key={r.peer+r.stream.id} stream={r.stream} muted={deaf} volume={peerVoiceVolume(volume.voice,r.peer,voiceLevels)} output={settings.output} onError={setError}/>)}</div></main><aside className="members"><p className="eyebrow">DEINE CREW · {(m?.peers.size||0)+(room?1:0)}</p>{room&&<div className={`member${m?.localSpeaking?' speaking':''}`}><div className="avatar">{avatar.id===settings.profilePhoto&&avatar.url?<img src={avatar.url} alt=""/>:settings.name.slice(0,2)}</div><div>{settings.name}<small>Du</small></div></div>}{[...(m?.peers.values()||[])].map(p=><div className={`member${p.speaking?' speaking':''}`} key={p.id}><div className="avatar">{p.profile?.photo?<img src={p.profile.photo} alt=""/>:(p.profile?.name||p.name).slice(0,2)}</div><div title={p.profile?.bio||''}>{p.profile?.name||p.name}<small>{p.profile?.game||p.pc.connectionState}</small></div></div>)}<div className="hint"><b>Dein Stream bleibt direkt.</b><p>Kein künstliches Qualitätslimit. Die erreichbare Qualität hängt von PC und Netzwerk ab.</p></div><small className="version">v{APP_VERSION} · Entwicklungsversion<br/>Zwei-PC-Abnahme ausstehend</small></aside>
  <footer>{updateReady&&<button type="button" className="update-banner" disabled={updateBusy} onClick={()=>void checkForUpdates()} title={updateStatus.message}>⬆ {updateStatus.state==='ready'?'Update bereit – jetzt installieren':'Update verfügbar – jetzt aktualisieren'}</button>}<div><strong>{room?'Bereit für deinen Spielabend':'KIZUNA'}</strong><small>{muted?'Mikrofon stumm':'Strg + Shift + M: Mute'} · Strg + Shift + D: Deafen · Strg + Shift + G: Tor</small></div><div className="controls"><label className="voice-quick" title="Alle Stimmen lauter/leiser – z. B. wenn nebenbei Musik läuft. Einzelne Mitspieler: 🎧 Mitspieler-Steuerung"><span>🗣 Stimmen {Math.round(volume.voice*100)} %</span><input type="range" aria-label="Lautstärke aller Stimmen" min="0" max={MAX_VOICE_BOOST} step="0.1" value={volume.voice} onChange={e=>setVolume(v=>({...v,voice:Number(e.target.value)}))} onDoubleClick={()=>setVolume(v=>({...v,voice:1}))}/></label><button disabled={!room} className={m?.local.has('voice')?'on':''} onClick={()=>void run(voice)}>{m?.local.has('voice')?'Mikrofon aus':'Mikrofon an'}</button><button disabled={!room} className={muted?'danger':''} onClick={()=>setMuted(v=>!v)}>{muted?'Stumm':'Mute'}</button><button disabled={!room} className={deaf?'danger':''} onClick={()=>setDeaf(v=>!v)}>Deafen</button><button type="button" disabled={!room||busy} className="goal-button" title={goalAsset?`Torhymne „${goalAsset.name}“ für alle abspielen (Strg + Shift + G)`:'Torhymne im Soundboard festlegen'} onClick={playGoal}>⚽ Tor!</button><button disabled={!room||cameraBusy} onClick={()=>void run(camera)}>{cameraBusy?'Kamera startet …':'Kamera'}</button><button disabled={!room} className="primary" onClick={()=>void run(async()=>{if(m?.local.has('screen'))m.setLocal('screen');else setSources(await window.vox.sources());})}>{m?.local.has('screen')?'Stream beenden':'Bildschirm teilen'}</button></div></footer>
  {sources.length>0&&<div className="modal" role="dialog" aria-modal="true" aria-label="Bildschirm auswählen"><section><h2>Was möchtest du teilen?</h2><p>{settings.systemAudio?'Systemaudio ist aktiviert. Andere Teilnehmer können deinen gesamten Systemsound hören.':'Ohne Systemaudio.'}</p><div className="source-grid">{sources.map(s=><button key={s.id} onClick={()=>void run(()=>screen(s.id))}><img src={s.thumbnail} alt=""/><span>{s.name}</span></button>)}</div><button onClick={()=>setSources([])}>Abbrechen</button></section></div>}
 </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);


