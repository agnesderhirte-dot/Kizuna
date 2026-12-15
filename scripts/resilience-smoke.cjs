// Stabilitäts-Abnahme über das Online-Signaling (PeerJS-Cloud, braucht Internet):
// 1. Gast tritt bei, Chat läuft.
// 2. Beim Gast wird die Raum-/Vermittlungsleitung hart gekappt (RTCPeerConnection der PeerJS-Leitung geschlossen).
// 3. Erwartet: Gast fliegt NICHT raus – Chat über die direkte Verbindung läuft sofort weiter, der Gastgeber
//    listet den Gast durchgehend, der Gast meldet „wieder verbunden“, und neue Aushandlung (Mikrofon an) klappt.
// Nicht abgedeckt: echte Netzwechsel/WLAN-Abbrüche auf zwei PCs, Ausfall der direkten Medienverbindung selbst.
const {_electron:electron}=require('@playwright/test');const assert=require('node:assert/strict');const path=require('node:path');
const root=path.resolve(__dirname,'..');const runId='resilience-'+Date.now();const open=[];
async function launch(label){
 const app=await electron.launch({executablePath:process.env.VOXRALLY_EXE,args:[...(process.env.VOXRALLY_EXE?[]:[root]),'--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'],env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,VOXRALLY_TEST_DATA:path.join(root,'.test-data',runId,label)}});
 open.push(app);const page=await app.firstWindow();page.setDefaultTimeout(30000);page.on('pageerror',e=>console.log(label,'pageerror',e.message));
 await page.getByRole('heading',{name:'Zusammen spielt’s sich besser.'}).waitFor();return {app,page};
}
const connected=x=>x.page.waitForFunction(()=>[...document.querySelectorAll('.member small')].some(e=>e.textContent==='connected'),{},{timeout:60000});
async function chat(from,to,text){await from.page.getByLabel('Nachricht',{exact:true}).fill(text);await from.page.getByLabel('Nachricht',{exact:true}).press('Enter');await to.page.getByText(text).first().waitFor({timeout:30000});}
(async()=>{try{
 const a=await launch('host'),b=await launch('guest');
 await b.page.evaluate(()=>{window.__pcs=[];const P=window.RTCPeerConnection;window.RTCPeerConnection=function(...args){const pc=new P(...args);pc.__labels=[];const cdc=pc.createDataChannel.bind(pc);pc.createDataChannel=(l,o)=>{pc.__labels.push(l);return cdc(l,o);};window.__pcs.push(pc);return pc;};window.RTCPeerConnection.prototype=P.prototype;});
 await a.page.getByRole('button',{name:'Meinen Raum öffnen →'}).click();await a.page.getByRole('button',{name:'Einladung kopieren'}).click();
 const invite=await a.app.evaluate(({clipboard})=>clipboard.readText());
 await b.page.getByLabel('Einladung',{exact:true}).fill(invite);await b.page.getByRole('button',{name:'Raum beitreten',exact:true}).click();
 await connected(a);await connected(b);await chat(b,a,'vor dem Abbruch');console.log('OK 1: verbunden über Online-Signaling');
 const killed=await b.page.evaluate(()=>{const pc=window.__pcs.find(p=>p.__labels.some(l=>l!=='voxrally-v1'&&l!=='voxrally-updates-v1'));if(!pc)return 'none: '+JSON.stringify(window.__pcs.map(p=>p.__labels));pc.close();return pc.__labels.join(',');});
 assert.ok(!killed.startsWith('none'),'PeerJS-Leitung nicht gefunden '+killed);console.log('   Vermittlungsleitung gekappt:',killed);
 await chat(b,a,'direkt nach dem Abbruch');await chat(a,b,'Gastgeber hört dich noch');console.log('OK 2: direkte Verbindung lief ohne Unterbrechung weiter');
 const t0=Date.now();let minMembers=9;
 while(Date.now()-t0<45000){minMembers=Math.min(minMembers,await a.page.locator('.member').count());if(await b.page.getByText('wieder verbunden').count())break;await a.page.waitForTimeout(500);}
 assert.ok(await b.page.getByText('wieder verbunden').count(),'Gast meldet keine Wiederverbindung');assert.equal(minMembers,2,'Gastgeber hat den Gast zwischenzeitlich entfernt');
 console.log(`OK 3: Vermittlung nach ${((Date.now()-t0)/1000).toFixed(1)} s wieder da, Gast war beim Gastgeber durchgehend gelistet`);
 await b.page.getByRole('button',{name:'Mikrofon an',exact:true}).click();
 await a.page.waitForFunction(()=>[...document.querySelectorAll('.hidden-audio audio')].some(v=>v.srcObject?.getAudioTracks().some(t=>t.readyState==='live')),{},{timeout:30000});
 console.log('OK 4: Neue Aushandlung nach der Wiederverbindung klappt (Mikrofon des Gastes kommt an)');
 await a.page.waitForTimeout(35000);assert.equal(await a.page.locator('.member').count(),2,'Gast nach Kulanzzeit entfernt');await chat(b,a,'nach der Kulanzzeit');
 console.log('OK 5: auch nach Ablauf der 30-s-Kulanzzeit bleibt der Gast im Raum');
 console.log('PASS resilience-smoke');
}catch(e){console.error('FAIL',e);process.exitCode=1;}finally{for(const app of open)await app.close().catch(()=>{});}})();
