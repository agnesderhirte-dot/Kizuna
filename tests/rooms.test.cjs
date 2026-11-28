const test=require('node:test');const assert=require('node:assert/strict');
const {createRooms,MAX_SAVED}=require('../desktop/rooms.cjs');

function fixture(){
 const kv=new Map();let clock=1000;
 const rooms=createRooms({get:(k,f)=>kv.has(k)?JSON.parse(kv.get(k)):f,set:(k,v)=>kv.set(k,JSON.stringify(v)),
  encrypt:s=>'enc:'+Buffer.from(s).toString('base64'),decrypt:s=>Buffer.from(s.slice(4),'base64').toString(),now:()=>clock++});
 return {kv,rooms};
}
const cloudInvite=(room='a'.repeat(32),token='t'.repeat(43))=>`voxrally://join/${room}?token=${token}&server=peerjs`;

test('accepted invitation persists encrypted and survives restart without exposing the secret',()=>{
 const {kv,rooms}=fixture();
 const saved=rooms.remember(cloudInvite(),{name:'Raum von Agnes',host:'Agnes'});
 assert.equal(saved.name,'Raum von Agnes');assert.equal(saved.online,true);
 assert.doesNotMatch(kv.get('saved-rooms'),/tttttttt/);
 assert.doesNotMatch(JSON.stringify(rooms.list()),/token|tttttttt/);
 const restarted=createRooms({get:(k,f)=>kv.has(k)?JSON.parse(kv.get(k)):f,set:(k,v)=>kv.set(k,JSON.stringify(v)),encrypt:s=>s,decrypt:s=>Buffer.from(s.slice(4),'base64').toString()});
 assert.equal(restarted.list().length,1);assert.equal(restarted.invite(saved.id),cloudInvite());
});
test('rejoining the same room updates it instead of duplicating; rename and forget work',()=>{
 const {rooms}=fixture();
 const a=rooms.remember(cloudInvite(),{name:'Lounge'});rooms.remember(cloudInvite());
 assert.equal(rooms.list().length,1);assert.equal(rooms.list()[0].name,'Lounge');
 rooms.rename(a.id,'Bundesliga-Abend');assert.equal(rooms.list()[0].name,'Bundesliga-Abend');
 assert.equal(rooms.forget(a.id),true);assert.equal(rooms.list().length,0);assert.throws(()=>rooms.invite(a.id));
});
test('invalid invitations are never stored and the list stays bounded',()=>{
 const {rooms}=fixture();
 assert.throws(()=>rooms.remember('https://evil.example/join'));
 assert.throws(()=>rooms.remember(cloudInvite()+'&extra=1'));
 for(let i=0;i<MAX_SAVED+5;i++)rooms.remember(cloudInvite(String(i).padStart(32,'r')));
 assert.equal(rooms.list().length,MAX_SAVED);
});
test('renewing the host invitation replaces room and secret, but not while in a room',()=>{
 const {kv,rooms}=fixture();
 kv.set('online-room',JSON.stringify({room:'old',token:'x'}));
 assert.throws(()=>rooms.renewHost({busy:true}),/Verlasse zuerst/);
 assert.equal(JSON.parse(kv.get('online-room')).room,'old');
 rooms.renewHost({busy:false});
 const online=JSON.parse(kv.get('online-room')),lan=JSON.parse(kv.get('host-room'));
 assert.notEqual(online.room,'old');assert.match(online.room,/^[0-9a-f]{32}$/);assert.match(online.token,/^enc:/);assert.match(lan.token,/^enc:/);
});
test('mail draft names the room, contains the link and a short join guide',()=>{
 const {rooms}=fixture();rooms.setHostName('Agnes’ Stadion');
 const body=rooms.mailBody(cloudInvite());
 assert.match(body,/Agnes’ Stadion/);assert.match(body,/voxrally:\/\/join\//);assert.match(body,/Meine Räume/);assert.match(body,/geöffnet/);
 assert.throws(()=>rooms.setHostName(''));assert.throws(()=>rooms.setHostName('x'.repeat(60)));
});
