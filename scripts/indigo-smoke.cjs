const {_electron:electron}=require('@playwright/test');
const assert=require('node:assert/strict');const path=require('node:path');const fs=require('node:fs');
const root=path.resolve(__dirname,'..');const out=path.join(root,'test-results');fs.mkdirSync(out,{recursive:true});
const apps=[];const errors=[];const run=Date.now();
async function launch(name){
 const data=path.join(root,'.test-data','indigo-'+run,name);
 const app=await electron.launch({executablePath:process.env.VOXRALLY_EXE||path.join(root,'node_modules/electron/dist/electron.exe'),args:[...(process.env.VOXRALLY_EXE?[]:[root]),'--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'],env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,VOXRALLY_TEST_DATA:data},timeout:30000});apps.push(app);
 const page=await app.firstWindow();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
 await page.getByRole('heading',{name:'Zusammen spielt’s sich besser.'}).waitFor();
 await page.getByTitle('Einstellungen',{exact:true}).click();
 await page.getByRole('button',{name:/Indigo Stream/}).click();
 assert.equal(await page.evaluate(async()=>(await window.vox.load()).settings.skin),'indigostream');
 await page.reload();await page.locator('.skin-indigostream').waitFor();
 await page.evaluate(()=>{
  // Synthetic layout/transport test, independent of physical camera and audio devices.
  HTMLMediaElement.prototype.setSinkId=async()=>{};
  navigator.mediaDevices.getDisplayMedia=async()=>{
   const c=document.createElement('canvas');c.width=1920;c.height=1080;const ctx=c.getContext('2d');let n=0;
   const timer=setInterval(()=>{ctx.fillStyle='#153028';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#d3e6dc';ctx.font='36px sans-serif';ctx.fillText('KIZUNA · Bildschirm-Test '+n++,80,90);for(let i=0;i<14;i++){ctx.fillStyle=i%2?'#26443a':'#1b372e';ctx.fillRect(80,140+i*58,1750,50);ctx.fillStyle='white';ctx.fillText('Spieler '+(i+1)+'   ·   Position   ·   Kondition',100,178+i*58);}},33);
   const stream=c.captureStream(30);stream.getVideoTracks()[0].addEventListener('ended',()=>clearInterval(timer));return stream;
  };
  const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=constraints=>constraints.video?navigator.mediaDevices.getDisplayMedia():native(constraints);
 });
 return {app,page};
}
(async()=>{try{
 console.log('Launching isolated Indigo clients');const a=await launch('a'),b=await launch('b');
 await a.page.screenshot({path:path.join(out,'indigo-rooms.png')});
 await a.page.getByLabel('Online-Raum (kostenloses Signaling)').uncheck();await a.page.getByLabel('Im LAN/VPN erreichbar').uncheck();await a.page.getByRole('button',{name:'Meinen Raum öffnen →'}).click();
 await a.page.evaluate(()=>window.vox.copyInvite());
 // Read clipboard in main process; invitation remains inside isolated test only.
 const link=await a.app.evaluate(({clipboard})=>clipboard.readText());
 await b.page.getByLabel('Einladung',{exact:true}).fill(link);await b.page.getByRole('button',{name:'Raum beitreten',exact:true}).click();
 await a.page.waitForFunction(()=>[...document.querySelectorAll('.member small')].some(e=>e.textContent==='connected'));
 console.log('Peers connected');
 for(const {page}of[a,b]){
  await page.getByRole('button',{name:'Bildschirm teilen',exact:true}).click();await page.locator('.source-grid button').first().click();
  await page.getByRole('button',{name:'Kamera',exact:true}).click();
 }
 await a.page.waitForFunction(()=>document.querySelectorAll('.stream-cell').length===2&&document.querySelectorAll('.embedded-camera').length===2&&[...document.querySelectorAll('.streams video')].every(v=>v.videoWidth>0));
 assert.equal(await a.page.locator('.stream-cell').evaluateAll(cells=>cells.every(c=>c.querySelectorAll('.embedded-camera').length===1)),true);
 assert.equal(await a.page.locator('.channels').isVisible(),false);assert.equal(await a.page.locator('.members').isVisible(),false);
 const cam=a.page.locator('.embedded-camera').first(),handle=cam.locator('.camera-handle');
 const before=await cam.boundingBox();await handle.focus();await handle.press('ArrowLeft');const moved=await cam.boundingBox();assert.ok(moved.x<before.x);
 const size=await cam.boundingBox();await cam.locator('.camera-resize').focus();await cam.locator('.camera-resize').press('ArrowRight');assert.ok((await cam.boundingBox()).width>size.width);
 const pointerBefore=await cam.boundingBox();await handle.hover();await a.page.mouse.down();await a.page.mouse.move(pointerBefore.x+40,pointerBefore.y-50,{steps:5});await a.page.mouse.up();assert.ok((await cam.boundingBox()).y<pointerBefore.y);
 await a.page.screenshot({path:path.join(out,'indigo-streams.png')});
 await a.page.getByRole('button',{name:'Chat',exact:true}).click();await a.page.getByLabel('Nachricht',{exact:true}).fill('Indigo läuft');await a.page.getByRole('button',{name:'Senden',exact:true}).click();
 await b.page.getByRole('button',{name:'Chat',exact:true}).click();await b.page.getByText('Indigo läuft',{exact:true}).waitFor();
 await a.page.getByRole('button',{name:'Seitenbereich schließen'}).click();
 await a.page.getByRole('button',{name:'Du groß',exact:true}).click();assert.equal(await a.page.locator('.embedded-camera').count(),2);
 await a.page.screenshot({path:path.join(out,'indigo-focus.png')});
 await a.page.getByRole('button',{name:'Vollbild',exact:true}).click();await a.page.waitForFunction(()=>!!document.fullscreenElement);assert.equal(await a.page.locator('.embedded-camera').count(),2);
 await a.page.getByRole('button',{name:'Vollbild verlassen',exact:true}).click();await a.page.getByRole('button',{name:'Nebeneinander',exact:true}).click();
 await a.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1024,720));
 assert.equal(await a.page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await a.page.screenshot({path:path.join(out,'indigo-compact.png')});
 await b.page.getByRole('button',{name:'Stream beenden',exact:true}).click();await a.page.waitForFunction(()=>document.querySelectorAll('.stream-cell').length===1&&document.querySelectorAll('.embedded-camera').length===2);
 await a.page.getByTitle('Einstellungen',{exact:true}).click();await a.page.getByRole('button',{name:/KIZUNA Original/}).click();await a.page.locator('.skin-original').waitFor();
 await a.page.getByRole('button',{name:/Indigo Stream/}).click();await a.page.getByTitle('Raum',{exact:true}).click();
 assert.deepEqual(errors,[]);console.log('PASS: persistence, two peers, camera ownership, move/resize, chat, focus/fullscreen, no-screen fallback, old skin');
 }catch(e){for(let i=0;i<apps.length;i++){const p=await apps[i].firstWindow();await p.screenshot({path:path.join(out,'indigo-failure-'+i+'.png')});console.log(await p.locator('.alert').allTextContents());console.log(await p.locator('.streams figure').evaluateAll(es=>es.map(e=>({kind:e.dataset.kind,owner:e.dataset.owner,video:e.querySelector('video')?.videoWidth}))));}throw e;}finally{for(const app of apps.reverse())await app.close().catch(()=>{});}
})().catch(e=>{console.error(e);process.exitCode=1;});
