const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const crypto=require('node:crypto');
const {findRelease,download,newer,checkUrl,wire,INSTALLER,MANIFEST}=require('../desktop/github-updater.cjs');
const {payload,verifyWithPublicKey}=require('../desktop/updates.cjs');

const keys=crypto.generateKeyPairSync('ed25519');
const verify=m=>verifyWithPublicKey(m,keys.publicKey);
function signed(version,bytes,key=keys.privateKey){const m={version,size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};m.signature=crypto.sign(null,Buffer.from(payload(m)),key).toString('base64');return m;}
function fakeGithub({version='0.5.0',bytes=Buffer.from('MZ'+'x'.repeat(5000)),manifest,servedBytes,assetHost='github.com',redirectHost='objects.githubusercontent.com'}={}){
 manifest=manifest||signed(version,bytes);servedBytes=servedBytes||bytes;
 const calls=[];
 const release={tag_name:'v'+version,body:'<b>Neu</b>: dauerhafte Räume',draft:false,prerelease:false,assets:[
  {name:INSTALLER,size:manifest.size,browser_download_url:`https://${assetHost}/o/r/releases/download/v${version}/${INSTALLER}`},
  {name:MANIFEST,size:300,browser_download_url:`https://${assetHost}/o/r/releases/download/v${version}/${MANIFEST}`}]};
 const respond=(url,body,type)=>({ok:true,status:200,url,headers:new Map([['content-length',String(body.length)],['content-type',type]]),text:async()=>body.toString(),body:new ReadableStream({start(c){for(let i=0;i<body.length;i+=1024)c.enqueue(new Uint8Array(body.subarray(i,i+1024)));c.close();}})});
 const fetchImpl=async url=>{calls.push(url);
  if(url.endsWith('/releases/latest'))return respond(url,Buffer.from(JSON.stringify(release)),'application/json');
  if(url.endsWith(MANIFEST))return respond(`https://${redirectHost}/m`,Buffer.from(JSON.stringify(manifest)),'application/octet-stream');
  if(url.endsWith(INSTALLER))return respond(`https://${redirectHost}/e`,servedBytes,'application/octet-stream');
  return {ok:false,status:404,url,headers:new Map(),text:async()=>''};};
 return {fetchImpl,calls,manifest,bytes};
}
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'kizuna-gh-'));

test('semantic version comparison blocks downgrades and equal versions',()=>{
 assert.equal(newer('0.5.0','0.4.0'),true);assert.equal(newer('0.10.0','0.9.9'),true);
 assert.equal(newer('0.4.0','0.4.0'),false);assert.equal(newer('0.3.9','0.4.0'),false);assert.equal(newer('bogus','0.4.0'),false);
});
test('only HTTPS GitHub hosts are accepted',()=>{
 assert.ok(checkUrl('https://github.com/a/b'));assert.ok(checkUrl('https://objects.githubusercontent.com/x'));
 assert.throws(()=>checkUrl('http://github.com/a'));assert.throws(()=>checkUrl('https://evil.example/x'));assert.throws(()=>checkUrl('https://user:pw@github.com/x'));
});
test('newer signed release is offered; same version reports current',async()=>{
 const gh=fakeGithub();const offer=await findRelease({owner:'o',repo:'r',currentVersion:'0.4.0',fetchImpl:gh.fetchImpl,verify});
 assert.equal(offer.manifest.version,'0.5.0');assert.match(offer.notes,/dauerhafte Räume/);assert.doesNotMatch(offer.notes,/<b>/);
 assert.equal(await findRelease({owner:'o',repo:'r',currentVersion:'0.5.0',fetchImpl:gh.fetchImpl,verify}),null);
});
test('manifest signed by a foreign key is rejected before any installer download',async()=>{
 const bytes=Buffer.from('MZevil');const foreign=crypto.generateKeyPairSync('ed25519').privateKey;
 const gh=fakeGithub({bytes,manifest:signed('0.9.0',bytes,foreign)});
 await assert.rejects(findRelease({owner:'o',repo:'r',currentVersion:'0.4.0',fetchImpl:gh.fetchImpl,verify}),/Entwicklerschlüssel/);
 assert.ok(!gh.calls.some(u=>u.endsWith(INSTALLER)));
});
test('redirect to an unexpected host is refused',async()=>{
 const gh=fakeGithub({redirectHost:'evil.example'});
 await assert.rejects(findRelease({owner:'o',repo:'r',currentVersion:'0.4.0',fetchImpl:gh.fetchImpl,verify}),/Downloadadresse/);
});
test('download verifies hash; tampered bytes are discarded and leave no file',async()=>{
 const good=fakeGithub();const folder=tmp();
 const offer=await findRelease({owner:'o',repo:'r',currentVersion:'0.4.0',fetchImpl:good.fetchImpl,verify});
 const progress=[];const file=await download({offer,folder,fetchImpl:good.fetchImpl,onProgress:p=>progress.push(p)});
 assert.deepEqual(fs.readFileSync(file),good.bytes);assert.equal(progress.at(-1),100);
 const tampered=Buffer.from(good.bytes);tampered[10]^=1;
 const bad=fakeGithub({bytes:good.bytes,manifest:good.manifest,servedBytes:tampered});const folder2=tmp();
 await assert.rejects(download({offer,folder:folder2,fetchImpl:bad.fetchImpl}),/Prüfsumme/);
 assert.deepEqual(fs.readdirSync(folder2),[]);
 const longer=fakeGithub({bytes:good.bytes,manifest:good.manifest,servedBytes:Buffer.concat([good.bytes,Buffer.from('extra')])});
 await assert.rejects(download({offer,folder:tmp(),fetchImpl:longer.fetchImpl}),/größe|größer/i);
});
test('button flow: consent, download, never installs while a room or stream is active',async()=>{
 const gh=fakeGithub();let busy=true,opened=0,quits=0;const answers=[0,0];
 const ctl=wire({config:{owner:'o',repo:'r'},currentVersion:'0.4.0',folder:tmp(),fetchImpl:gh.fetchImpl,verify,isBusy:()=>busy,win:()=>null,
  dialog:{showMessageBox:async()=>({response:answers.shift()??0})},shell:{openPath:async()=>{opened++;return '';}},quit:()=>quits++,log:{warn:()=>{}}});
 const first=await ctl.check();assert.equal(first.state,'ready');assert.match(first.message,/Beende zuerst/);assert.equal(opened,0);
 busy=false;const second=await ctl.check();assert.equal(opened,1);assert.match(second.message,/Installer gestartet/);
});
test('Later never downloads and concurrent clicks share one check',async()=>{
 const gh=fakeGithub();
 const ctl=wire({config:{owner:'o',repo:'r'},currentVersion:'0.4.0',folder:tmp(),fetchImpl:gh.fetchImpl,verify,isBusy:()=>false,win:()=>null,
  dialog:{showMessageBox:async()=>({response:1})},shell:{openPath:async()=>''},quit:()=>{},log:{warn:()=>{}}});
 const [a,b]=await Promise.all([ctl.check(),ctl.check()]);assert.equal(a,b);assert.equal(a.state,'available');
 assert.equal(gh.calls.filter(u=>u.endsWith('/releases/latest')).length,1);assert.ok(!gh.calls.some(u=>u.endsWith(INSTALLER)));
});
test('no release yet (404) reports current version instead of an error',async()=>{
 const ctl=wire({config:{owner:'o',repo:'r'},currentVersion:'0.4.0',folder:tmp(),fetchImpl:async u=>({ok:false,status:404,url:u,headers:new Map(),text:async()=>''}),verify,isBusy:()=>false,win:()=>null,dialog:{},shell:{},quit:()=>{},log:{warn:()=>{}}});
 assert.equal((await ctl.check()).state,'current');
});
test('silent probe reports an available update without dialogs',async()=>{
 const gh=fakeGithub();let dialogs=0;
 const ctl=wire({config:{owner:'o',repo:'r'},currentVersion:'0.4.0',folder:tmp(),fetchImpl:gh.fetchImpl,verify,isBusy:()=>false,win:()=>null,dialog:{showMessageBox:async()=>{dialogs++;return {response:1};}},shell:{},quit:()=>{},log:{warn:()=>{}}});
 assert.equal((await ctl.probe()).state,'available');assert.equal(dialogs,0);
});
