// Desktop-Abnahme "dauerhafter Raum" mit zwei isolierten Profilen auf einem PC (lokales Signaling):
// 1. Gast tritt per Link bei -> Raum steht unter "Meine Räume".
// 2. Beide Apps komplett neu starten.
// 3. Gastgeber öffnet "Meinen Raum" (gleicher Link wie vorher), Gast tritt per Klick auf "Betreten" bei – ohne neuen Link.
// 4. Chat in beide Richtungen beweist die echte Verbindung.
// Nicht abgedeckt: zwei PCs / getrennte Netze, Online-Signaling (VOXRALLY_CLOUD_TEST=1 für PeerJS).
const {_electron:electron}=require('@playwright/test');const assert=require('node:assert/strict');const path=require('node:path');
const root=path.resolve(__dirname,'..');const runId='rooms-'+Date.now();const cloud=!!process.env.VOXRALLY_CLOUD_TEST;
const open=[];
async function launch(label){
 const app=await electron.launch({executablePath:process.env.VOXRALLY_EXE,args:[...(process.env.VOXRALLY_EXE?[]:[root]),'--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'],env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,VOXRALLY_TEST_DATA:path.join(root,'.test-data',runId,label)}});
 open.push(app);const page=await app.firstWindow();page.setDefaultTimeout(20000);
 page.on('pageerror',e=>console.log(label,'pageerror',e.message));
 await page.getByRole('heading',{name:'Zusammen spielt’s sich besser.'}).waitFor();
 return {app,page};
}
async function close(x){await x.app.close();open.splice(open.indexOf(x.app),1);}
async function hostRoom(a){
 await a.page.getByLabel('Name deines Raums').fill('Bundesliga-Abend');await a.page.getByLabel('Name deines Raums').blur();
 if(!cloud){await a.page.getByLabel('Online-Raum (kostenloses Signaling)').uncheck();await a.page.getByLabel('Im LAN/VPN erreichbar').uncheck();}
 await a.page.getByRole('button',{name:'Meinen Raum öffnen →'}).click();
 await a.page.getByRole('button',{name:'Einladung kopieren'}).click();
 return a.app.evaluate(({clipboard})=>clipboard.readText());
}
async function connected(x){await x.page.waitForFunction(()=>[...document.querySelectorAll('.member small')].some(e=>e.textContent==='connected'),{},{timeout:45000});}
async function chat(from,to,text){
 await connected(from);await connected(to);
 await from.page.getByLabel('Nachricht',{exact:true}).fill(text);await from.page.getByLabel('Nachricht',{exact:true}).press('Enter');
 await to.page.getByText(text).first().waitFor({timeout:45000});
}
(async()=>{try{
 let a=await launch('host'),b=await launch('guest');
 const invite=await hostRoom(a);assert.match(invite,/^voxrally:\/\/join\//);
 await b.page.getByLabel('Einladung',{exact:true}).fill(invite);await b.page.getByRole('button',{name:'Raum beitreten',exact:true}).click();
 await chat(b,a,'erster Beitritt per Link');
 const saved=await b.page.evaluate(()=>window.vox.listRooms());
 assert.equal(saved.length,1,'Raum wurde beim Gast nicht gespeichert');assert.ok(!JSON.stringify(saved).includes('token'),'Geheimnis an Oberfläche geleakt');
 console.log('OK 1: Gast hat Raum gespeichert:',saved[0].name);

 await close(b);await close(a);
 a=await launch('host');b=await launch('guest');
 const again=await hostRoom(a);assert.equal(again,invite,'Gastgeber-Link hat sich nach Neustart geändert');
 console.log('OK 2: Gastgeber-Link nach Neustart unverändert');
 await b.page.getByRole('button',{name:'Betreten'}).first().click();
 await chat(b,a,'wieder da ohne neuen Link');await chat(a,b,'willkommen zurück');
 console.log('OK 3: Wiederbeitritt nach Neustart über „Meine Räume“, Chat in beide Richtungen');

 await b.page.getByRole('button',{name:'Raum verlassen'}).click();await a.page.getByRole('button',{name:'Raum verlassen'}).click();
 await a.page.getByRole('button',{name:'Einladung erneuern …'}).click();
 await a.page.getByRole('button',{name:'Ja, alle alten Einladungen widerrufen'}).click();
 const renewed=await hostRoom(a);assert.notEqual(renewed,invite,'Erneuerte Einladung ist gleich geblieben');
 console.log('OK 4: Erneuerte Einladung ersetzt den alten Link');
 console.log('PASS rooms-smoke'+(cloud?' (PeerJS Cloud)':' (lokales Signaling)')+'. NICHT GEPRÜFT: zwei PCs, getrennte Netze.');
}catch(e){console.error('FAIL rooms-smoke:',e.message);process.exitCode=1;}finally{for(const app of [...open])await app.close().catch(()=>{});}})();
