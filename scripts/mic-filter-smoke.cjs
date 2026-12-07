/* Desktop check for the KIZUNA microphone filter (RNNoise + noise gate) in real Electron.
 * Fake microphone = steady broadband noise (stand-in for a 3D printer / fan). Verifies:
 *  1. Mic test: RNNoise loads under file:// + CSP, filtered level is clearly below the unfiltered one,
 *     and the A/B recording offers "Original" and "Gefiltert".
 *  2. Call: the sent WebRTC track stays the same while the filter and gate are toggled live,
 *     and the other participant keeps receiving audio packets.
 * Not covered: real speech intelligibility and the user's hardware (needs a listening test). */
const {_electron:electron}=require('@playwright/test');const assert=require('node:assert/strict');const path=require('node:path');const fs=require('node:fs');
const root=path.resolve(__dirname,'..');const artifacts=path.join(root,'test-results');fs.mkdirSync(artifacts,{recursive:true});
const runId=Date.now().toString();const apps=[];const errors=[];

function noiseWav(file,seconds=20,rate=48000,amp=0.12){
 const n=seconds*rate,buf=Buffer.alloc(44+n*2);let seed=12345;let b0=0,b1=0,b2=0;
 buf.write('RIFF',0);buf.writeUInt32LE(36+n*2,4);buf.write('WAVE',8);buf.write('fmt ',12);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++){seed=(seed*1103515245+12345)>>>0;const white=seed/2**31-1;b0=0.99765*b0+white*0.099;b1=0.963*b1+white*0.2965;b2=0.57*b2+white*1.0526;const pink=(b0+b1+b2+white*0.1848)*0.25;
  // plus a 120 Hz motor hum like a stepper/fan
  const v=Math.max(-1,Math.min(1,amp*(pink+0.3*Math.sin(2*Math.PI*120*i/rate))));buf.writeInt16LE(Math.round(v*32767),44+i*2);}
 fs.writeFileSync(file,buf);
}
async function launch(label,wav){
 const app=await electron.launch({executablePath:process.env.VOXRALLY_EXE,args:[...(process.env.VOXRALLY_EXE?[]:[root]),'--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',...(wav?['--use-file-for-fake-audio-capture='+wav]:[])],env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,VOXRALLY_TEST_DATA:path.join(root,'.test-data',runId,label)}});
 apps.push(app);const page=await app.firstWindow();page.setDefaultTimeout(20000);
 page.on('pageerror',e=>errors.push(label+': '+e.message));page.on('console',m=>{if(m.type()==='error')console.log(label,m.text());});
 await page.getByRole('heading',{name:'Zusammen spielt’s sich besser.'}).waitFor();
 await page.evaluate(()=>{window.__pcs=[];const Native=window.RTCPeerConnection;window.RTCPeerConnection=class extends Native{constructor(...a){super(...a);window.__pcs.push(this);}};});
 return {app,page};
}
async function settledLevel(page){
 // Median of the level readout over ~3 s (MicFilterControls updates every 200 ms).
 const values=[];for(let i=0;i<15;i++){await page.waitForTimeout(200);const t=await page.locator('.mic-filter [role=status]').textContent();const m=/Pegel nach KI-Filter: (?:(-?\d+) dB|Stille)/.exec(t||'');if(m)values.push(m[1]===undefined?-120:Number(m[1]));}
 assert.ok(values.length>=5,'level readout missing');values.sort((x,y)=>x-y);return values[Math.floor(values.length/2)];
}
(async()=>{try{
 const wav=path.join(artifacts,'fake-printer-noise.wav');noiseWav(wav);
 const a=await launch('a',wav),b=await launch('b');
 // 1. Mic test with A/B comparison
 await a.page.getByTitle('Einstellungen',{exact:true}).click();
 const ai=a.page.getByLabel('KI-Rauschfilter (RNNoise)');assert.equal(await ai.isChecked(),true,'filter on by default');
 await ai.uncheck();
 await a.page.getByRole('button',{name:'Mikrofon prüfen'}).click();
 await a.page.getByText(/Kette: Mikrofon → Freunde/).waitFor();
 await a.page.waitForTimeout(1500);
 const off=await settledLevel(a.page);
 await ai.check();
 await a.page.getByText(/Filter geändert: Mikrofon → KI-Rauschfilter → Freunde/).waitFor();
 await a.page.waitForTimeout(1500);
 const on=await settledLevel(a.page);
 console.log(`Noise level without filter ${off} dB, with RNNoise ${on} dB (reduction ${off-on} dB)`);
 assert.ok(off>-45,'fake noise should be clearly audible unfiltered');
 assert.ok(off-on>=15,`RNNoise should cut steady noise by at least 15 dB (got ${off-on})`);
 await a.page.getByRole('button',{name:'3 Sekunden aufnehmen'}).click();
 await a.page.getByRole('button',{name:'Original anhören'}).waitFor({timeout:10000});
 await a.page.getByRole('button',{name:'Gefiltert anhören'}).click();
 await a.page.getByText(/so klingst du für deine Freunde/).waitFor();
 await a.page.getByLabel('Noise Gate',{exact:true}).check();
 await a.page.getByText(/Gate zu/).first().waitFor();
 await a.page.getByLabel('Noise Gate',{exact:true}).uncheck();
 await a.page.getByRole('button',{name:'Test beenden'}).click();
 await a.page.screenshot({path:path.join(artifacts,'mic-filter-settings.png'),fullPage:true});
 // 2. Call: live toggling keeps the same sender track
 await a.page.getByTitle('Raum',{exact:true}).click();
 await a.page.getByLabel('Online-Raum (kostenloses Signaling)').uncheck();await a.page.getByLabel('Im LAN/VPN erreichbar').uncheck();
 await a.page.getByRole('button',{name:'Meinen Raum öffnen →'}).click();await a.page.getByRole('button',{name:'Einladung kopieren'}).click();
 const invite=await a.app.evaluate(({clipboard})=>clipboard.readText());
 await b.page.getByLabel('Einladung',{exact:true}).fill(invite);await b.page.getByRole('button',{name:'Raum beitreten',exact:true}).click();
 await a.page.waitForFunction(()=>[...document.querySelectorAll('.member small')].some(e=>e.textContent==='connected'),{},{timeout:30000});
 await a.page.getByRole('button',{name:'Mikrofon an',exact:true}).click();
 await b.page.waitForFunction(()=>document.querySelector('.hidden-audio audio')?.srcObject?.getAudioTracks().length>0,{},{timeout:20000});
 const sender=()=>a.page.evaluate(()=>window.__pcs.flatMap(pc=>pc.getSenders()).filter(s=>s.track?.kind==='audio').map(s=>s.track.id+':'+s.track.readyState));
 const received=()=>b.page.evaluate(async()=>{let bytes=0;for(const pc of window.__pcs)(await pc.getStats()).forEach(r=>{if(r.type==='inbound-rtp'&&r.kind==='audio')bytes+=r.bytesReceived||0;});return bytes;});
 const first=await sender();assert.equal(first.length,1);assert.match(first[0],/:live$/);
 await a.page.getByTitle('Einstellungen',{exact:true}).click();
 const r0=await received();
 await a.page.getByLabel('KI-Rauschfilter (RNNoise)').uncheck();await a.page.waitForTimeout(800);
 await a.page.getByLabel('Noise Gate',{exact:true}).check();await a.page.getByLabel('Gate-Schwelle').fill('-35');await a.page.waitForTimeout(800);
 await a.page.getByLabel('KI-Rauschfilter (RNNoise)').check();await a.page.getByLabel('Noise Gate',{exact:true}).uncheck();await a.page.waitForTimeout(1500);
 assert.deepEqual(await sender(),first,'sent track must stay identical while filters change');
 const r1=await received();assert.ok(r1>r0,'peer keeps receiving audio while filters change');
 await a.page.getByText(/Pegel nach KI-Filter/).waitFor();
 await a.page.getByTitle('Raum',{exact:true}).click();
 await a.page.getByRole('button',{name:'Mikrofon aus',exact:true}).click();
 assert.deepEqual(errors,[]);
 console.log('PASS: RNNoise loads in Electron, cuts steady noise, A/B mic test, gate readout, live filter changes keep the WebRTC track and audio flowing.');
}catch(e){console.error(e);process.exitCode=1;}finally{for(const app of apps)await app.close().catch(()=>{});}})();
