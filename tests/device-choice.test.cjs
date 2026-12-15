const test=require('node:test');const assert=require('node:assert/strict');const {loadTs}=require('./load-ts.cjs');
const mod=loadTs('src/device-choice.ts');
const devs=[{deviceId:'default',kind:'audioinput',label:'Default - Mikrofon (BlackShark V3 XBOX - Chat) (1532:0a58)'},{deviceId:'NEW',kind:'audioinput',label:'Mikrofon (BlackShark V3 XBOX - Chat) (1532:0a58)'},{deviceId:'cam1',kind:'videoinput',label:'Anker PowerConf C200 (291a:3369)'},{deviceId:'out1',kind:'audiooutput',label:'Lautsprecher (BlackShark V3 XBOX - Game) (1532:0a58)'}];
test('device re-found by name when its id changed; missing devices are not silently swapped',async()=>{
 const {reconcileDevices,labelFor,plainLabel}=await mod;
 assert.equal(plainLabel('Default - Mikrofon (BlackShark V3 XBOX - Chat) (1532:0a58)'),'Mikrofon (BlackShark V3 XBOX - Chat)');
 assert.deepEqual(reconcileDevices({mic:'OLD',micLabel:'Mikrofon (BlackShark V3 XBOX - Chat)',output:'out1',cameraDevice:''},devs),{mic:'NEW'});
 assert.deepEqual(reconcileDevices({mic:'GONE',micLabel:'Mikrofon (JBL Quantum TWS)',output:'',cameraDevice:'cam1'},devs),{},'absent device stays selected');
 assert.deepEqual(reconcileDevices({mic:'communications',output:'',cameraDevice:''},devs),{});
 assert.equal(labelFor(devs,'cameraDevice','cam1'),'Anker PowerConf C200');assert.equal(labelFor(devs,'mic',''),'');
});
test('device selects save immediately instead of waiting for "Einstellungen speichern"',()=>{
 const app=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/main.tsx'),'utf8');
 for(const k of ['mic','output','cameraDevice'])assert.ok(app.includes(`onChange={e=>pickDevice('${k}',e.target.value)}`),k);
 assert.ok(app.includes('if(mesh.current)await applyQuality(next);else await window.vox.save(next);'));
 assert.ok(app.includes("' (nicht verbunden)'"));
});
