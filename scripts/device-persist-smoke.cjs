// Gerätewahl bleibt gespeichert: Mikrofon, Ausgabe, Webcam wählen, App OHNE „Einstellungen speichern“ schließen,
// neu starten -> Auswahl ist noch da. Nutzt Chromiums Testgeräte. Nicht geprüft: echte Headsets/USB-Wechsel.
const {_electron:electron}=require('@playwright/test');const assert=require('node:assert/strict');const path=require('node:path');
const root=path.resolve(__dirname,'..');const data=path.join(root,'.test-data','devices-'+Date.now());
async function launch(){const app=await electron.launch({args:[root,'--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'],env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,VOXRALLY_TEST_DATA:data}});const page=await app.firstWindow();page.setDefaultTimeout(20000);await page.getByRole('heading',{name:'Zusammen spielt’s sich besser.'}).waitFor();await page.getByTitle('Einstellungen',{exact:true}).click();return {app,page};}
const sel={mic:'label:has-text("Mikrofon") > select',output:'label:has-text("Ausgabe") > select',cam:'select[aria-label="Webcam"]'};
(async()=>{let x;try{
 x=await launch();const chosen={};
 for(const [k,s] of Object.entries(sel)){const loc=x.page.locator(s).first();await loc.locator('option').nth(1).waitFor({state:'attached'});
  const opts=await loc.evaluate(e=>[...e.options].map(o=>({v:o.value,t:o.textContent})));const pick=opts.filter(o=>o.v&&o.v!=='default'&&o.v!=='communications').at(-1);assert.ok(pick,k+': kein Gerät');
  await loc.selectOption(pick.v);chosen[k]=pick;}
 await x.page.waitForTimeout(800);await x.app.close();
 x=await launch();
 for(const [k,s] of Object.entries(sel)){const loc=x.page.locator(s).first();await loc.locator('option').nth(1).waitFor({state:'attached'});const v=await loc.inputValue();assert.equal(v,chosen[k].v,k+' nicht gespeichert');console.log('OK',k,'→',chosen[k].t);}
 const saved=await x.page.evaluate(()=>window.vox.load().then(d=>({micLabel:d.settings.micLabel,outputLabel:d.settings.outputLabel,cameraLabel:d.settings.cameraLabel})));
 assert.ok(saved.micLabel&&saved.outputLabel&&saved.cameraLabel,'Gerätenamen fehlen: '+JSON.stringify(saved));console.log('OK Namen gespeichert',JSON.stringify(saved));
 console.log('PASS device-persist-smoke');
}catch(e){console.error('FAIL',e);process.exitCode=1;}finally{await x?.app.close().catch(()=>{});}})();
