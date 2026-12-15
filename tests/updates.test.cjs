const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {verify,verifyWithPublicKey,payload,registerUpdates}=require('../desktop/updates.cjs');

test('updates reject untrusted manifests and invalid limits',()=>{
 assert.throws(()=>verify({version:'0.3.1',size:300000000,sha256:'a'.repeat(64),signature:'fake'}));
 assert.throws(()=>verify({version:'0.3.1',size:100,sha256:'a'.repeat(64),signature:'fake'}));
});

test('signed P2P updates enforce Ed25519, offsets, exact hash and never execute tampered installers',async()=>{
 // Generate temporary keys for the unit test; the app keeps its real, pinned key.
 const pair=crypto.generateKeyPairSync('ed25519');
 const trusted=m=>verifyWithPublicKey(m,pair.publicKey);
 const bytes=Buffer.from('MZ signed test fixture, never executed');
 const unsigned={version:'0.3.3',size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
 const manifest={...unsigned,signature:crypto.sign(null,Buffer.from(payload(unsigned)),pair.privateKey).toString('base64')};
 assert.equal(trusted(manifest).version,'0.3.3');
 assert.throws(()=>verify(manifest),'ephemeral signer cannot replace production developer key');
 assert.throws(()=>trusted({...manifest,version:'99.0.0'}));
 assert.throws(()=>trusted({...manifest,sha256:'c'.repeat(64)}));
 assert.throws(()=>trusted({...manifest,size:manifest.size+1}));
 const folder=path.join(__dirname,'../.test-data/update-unit-'+crypto.randomUUID());
 fs.mkdirSync(folder,{recursive:true});
 const handlers={};let opened=false;
 try{
  registerUpdates({
   handle:(name,fn)=>handlers[name]=fn,
   app:{getPath:()=>folder,on:()=>{}},
   dialog:{},win:()=>null,
   shell:{openPath:async()=>{opened=true;return '';}},
   Notification:{isSupported:()=>false},
   isBusy:()=>false,
   verifyManifest:trusted
  });
  assert.deepEqual(handlers.verifyUpdateOffer(manifest),manifest);
  handlers.beginUpdate(manifest);
  assert.throws(()=>handlers.writeUpdate({hash:manifest.sha256,offset:1,bytes}));
  assert.throws(()=>handlers.finishUpdate(manifest.sha256));
  handlers.writeUpdate({hash:manifest.sha256,offset:0,bytes:new Uint8Array(bytes)});
  assert.equal(handlers.finishUpdate(manifest.sha256),manifest.sha256);
  assert.equal(opened,false);
  const updatePath=path.join(folder,'updates',fs.readdirSync(path.join(folder,'updates'))[0]);
  fs.writeFileSync(updatePath,'tampered');
  await assert.rejects(()=>handlers.installUpdate(manifest.sha256),/Kein geprüftes Update/);
  assert.equal(opened,false);
 }finally{fs.rmSync(folder,{recursive:true,force:true});}
});
test('update button is always visible in the rail and a banner appears when an update is ready',()=>{
 const fs=require('node:fs'),path=require('node:path');const app=fs.readFileSync(path.join(__dirname,'../src/main.tsx'),'utf8');const css=fs.readFileSync(path.join(__dirname,'../src/style.css'),'utf8');
 assert.ok(app.includes("className={'rail-update'+(updateReady?' has-update':'')}"));
 assert.ok(app.includes('<footer>{updateReady&&<button type="button" className="update-banner"'));
 assert.ok(css.includes('.rail .rail-update'));
 assert.ok(fs.readFileSync(path.join(__dirname,'../desktop/github-updater.cjs'),'utf8').includes('setInterval(()=>{void controller.probe();},3*60*60*1000)'));
});
