// Dauerhafte Räume („wie bei Discord“, aber P2P):
// - Gäste speichern eine angenommene Einladung verschlüsselt und treten später per Klick wieder bei.
// - Der Gastgeber benennt seinen Raum und kann die Einladung erneuern; das ersetzt ALLE bisherigen Einladungen.
// Einladungsgeheimnisse liegen nur verschlüsselt (Windows safeStorage) in der lokalen Datenbank und
// werden nie an die Oberfläche zurückgegeben, geloggt oder in Metadaten geschrieben.
const crypto=require('node:crypto');
const {z}=require('zod');
const security=require('./security.cjs');

const MAX_SAVED=24;
const roomName=z.string().trim().min(1).max(48);

function createRooms({get,set,encrypt,decrypt,now=()=>Date.now()}){
 const load=()=>{const v=get('saved-rooms',[]);return Array.isArray(v)?v:[];};
 const store=list=>set('saved-rooms',list);
 const publicView=r=>({id:r.id,name:r.name,host:r.host||'',online:r.server==='peerjs',addedAt:r.addedAt,lastJoined:r.lastJoined||0});
 const keyFor=spec=>crypto.createHash('sha256').update(spec.room+'\n'+spec.server).digest('hex').slice(0,24);

 function list(){return load().map(publicView).sort((a,b)=>(b.lastJoined||b.addedAt)-(a.lastJoined||a.addedAt));}
 /** Merkt sich eine Einladung, die gerade erfolgreich zum Beitritt geführt hat. */
 function remember(invite,{name,host}={}){
  const spec=security.invite(invite);const id=keyFor(spec);const items=load();const existing=items.find(r=>r.id===id);
  const label=roomName.safeParse(name).success?roomName.parse(name):(existing?.name||'KIZUNA-Raum');
  const hostName=security.name.safeParse(host).success?security.name.parse(host):(existing?.host||'');
  const entry={id,name:label,host:hostName,server:spec.server==='peerjs'?'peerjs':'lan',invite:encrypt(invite),addedAt:existing?.addedAt||now(),lastJoined:now()};
  const next=[entry,...items.filter(r=>r.id!==id)].slice(0,MAX_SAVED);store(next);return publicView(entry);
 }
 function invite(id){const r=load().find(x=>x.id===id);if(!r)throw Error('Gespeicherter Raum nicht gefunden');const value=decrypt(r.invite);security.invite(value);return value;}
 function rename(id,name){const n=roomName.parse(name);const items=load();const r=items.find(x=>x.id===id);if(!r)throw Error('Gespeicherter Raum nicht gefunden');r.name=n;store(items);return publicView(r);}
 function forget(id){const items=load();const next=items.filter(r=>r.id!==id);store(next);return next.length!==items.length;}

 // ---- Gastgeber ----
 function hostName(){const v=get('host-room-name','');return roomName.safeParse(v).success?v:'';}
 function setHostName(name){const n=roomName.parse(name);set('host-room-name',n);return n;}
 /** Neuer Raum + neues Geheimnis: alte Links funktionieren danach nicht mehr. */
 function renewHost({busy}){
  if(busy)throw Error('Verlasse zuerst den Raum. Danach kannst du eine neue Einladung erzeugen.');
  set('online-room',{room:crypto.randomBytes(16).toString('hex'),token:encrypt(crypto.randomBytes(32).toString('base64url'))});
  set('host-room',{room:crypto.randomBytes(16).toString('base64url'),token:encrypt(crypto.randomBytes(32).toString('base64url'))});
  return true;
 }
 function mailBody(activeInvite){
  const name=hostName()||'mein KIZUNA-Raum';
  return [`Komm in „${name}“ auf KIZUNA!`,'',activeInvite,'',
   'So trittst du bei:',
   '1. KIZUNA installieren und öffnen.',
   '2. Den Link anklicken – oder kopieren und unter „Freunden beitreten“ einfügen.',
   '3. Fertig: Der Raum bleibt danach unter „Meine Räume“ gespeichert. Du brauchst keinen neuen Link.',
   '','Hinweis: Der Raum ist erreichbar, solange ich KIZUNA geöffnet habe.'].join('\n');
 }
 return {list,remember,invite,rename,forget,hostName,setHostName,renewHost,mailBody};
}
module.exports={createRooms,MAX_SAVED};
