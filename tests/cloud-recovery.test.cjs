const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const {EventEmitter}=require('node:events');
test('cloud uses chunked transport; failed unopened handshake retries; host registration keeps live room',async()=>{
 let options;class Connection extends EventEmitter{open=false;peer='host-123';close(){if(this.open){this.open=false;this.emit('close');}}}
 global.__FakePeer=class extends EventEmitter{connect(_id,o){options=o;return new Connection();}destroy(){}};
 const text=fs.readFileSync(require('node:path').join(__dirname,'../src/cloud.ts'),'utf8').replace(/import Peer,\{type DataConnection\} from 'peerjs';/, 'type DataConnection=any; const Peer=globalThis.__FakePeer;');
 const code=require('./load-ts.cjs').transformTs(text,'cloud.ts');
 const {CloudRoom}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 const timers=[];const original=global.setTimeout;global.setTimeout=(fn,ms)=>{timers.push({fn,ms});return original(()=>{},60000);};
 let guest,host;try{
  guest=new CloudRoom({room:'room',token:'secret',self:'guest-123',host:'host-123',name:'G'},{turnUrl:''},()=>{});
  guest.peer.emit('open');assert.equal(options.serialization,'binary');assert.equal(guest.links.size,1);
  timers.find(t=>t.ms===20000).fn();assert.equal(guest.links.size,0);assert.equal(guest.attempt,1);assert.ok(guest.retry);
  let welcomes=0;host=new CloudRoom({room:'room',token:'secret',self:'host-123',host:'host-123',name:'H'},{turnUrl:''},e=>{if(e.type==='welcome')welcomes++;});
  host.peer.emit('open');host.peer.emit('open');assert.equal(welcomes,1);
 }finally{guest?.close();host?.close();global.setTimeout=original;delete global.__FakePeer;}
});
test('guest never gives up; host keeps a dropped guest for a grace period before "left"',async()=>{
 class Connection extends EventEmitter{open=true;constructor(peer){super();this.peer=peer;}close(){if(this.open){this.open=false;this.emit('close');}}}
 global.__FakePeer=class extends EventEmitter{disconnected=false;destroyed=false;connect(id){const c=new Connection(id);c.open=false;return c;}destroy(){this.destroyed=true;}reconnect(){}};
 const text=fs.readFileSync(require('node:path').join(__dirname,'../src/cloud.ts'),'utf8').replace(/import Peer,\{type DataConnection\} from 'peerjs';/, 'type DataConnection=any; const Peer=globalThis.__FakePeer;');
 const {CloudRoom}=await import('data:text/javascript;base64,'+Buffer.from(require('./load-ts.cjs').transformTs(text,'cloud.ts')).toString('base64'));
 const timers=[];const original=global.setTimeout;global.setTimeout=(fn,ms)=>{const t={fn,ms,h:original(()=>{},60000)};timers.push(t);return t.h;};
 let guest,host;try{
  const guestEvents=[];guest=new CloudRoom({room:'r',token:'s',self:'guest-123',host:'host-123',name:'G'},{turnUrl:''},e=>guestEvents.push(e));
  for(let i=0;i<12;i++){guest.retryHost();const t=timers.pop();guest.retry=undefined;void t;}
  assert.equal(guestEvents.filter(e=>e.type==='disconnected').length,1,'only one soft disconnect notice');
  assert.ok(guestEvents.every(e=>e.type!=='disconnected'||e.soft));
  assert.equal(guestEvents.filter(e=>e.type==='error').length,1,'one hint, but retries continue');
  guest.retryHost();assert.ok(guest.retry,'still retrying after 13 attempts');
  const hostEvents=[];host=new CloudRoom({room:'r',token:'s',self:'host-123',host:'host-123',name:'H'},{turnUrl:''},e=>hostEvents.push(e));
  const c=new Connection('guest-1');host.peer.emit('connection',c);const link=host.links.get('guest-1');link.ready=true;link.name='G';
  c.close();assert.equal(hostEvents.filter(e=>e.type==='left').length,0,'no immediate kick');assert.ok(host.leaving.has('guest-1'));
  // Neue Verbindung desselben Gastes wird angenommen statt abgelehnt
  const c2=new Connection('guest-1');host.peer.emit('connection',c2);assert.equal(host.links.get('guest-1').connection,c2);
  timers.find(t=>t.ms===CloudRoom.GRACE_MS).fn();assert.deepEqual(hostEvents.filter(e=>e.type==='left').map(e=>e.id),['guest-1']);
 }finally{guest?.close();host?.close();global.setTimeout=original;delete global.__FakePeer;}
});
