// Kostenloser Updateweg über GitHub Releases.
// Vertrauen kommt NICHT von GitHub, sondern vom KIZUNA-Entwicklerschlüssel (Ed25519):
// Manifest-Signatur, exakte Dateigröße und SHA256 werden vor jeder Installation geprüft.
// Kein Token in der App, keine automatische Ausführung, keine Installation während Raum/Stream,
// kein Versionsrückschritt. Ersetzt keine Windows-Authenticode-Signatur (SmartScreen kann warnen).
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const {verify:verifyManifest,hashFile}=require('./updates.cjs');

const INSTALLER='KIZUNA-Setup-x64.exe';
const MANIFEST=INSTALLER+'.update.json';
const MAX_INSTALLER=250*1024*1024;
const MAX_JSON=256*1024;
const ALLOWED_HOSTS=new Set(['api.github.com','github.com','objects.githubusercontent.com','release-assets.githubusercontent.com']);

function validGithub(c){return !!c&&/^[a-zA-Z0-9-]{1,39}$/.test(c.owner||'')&&/^[a-zA-Z0-9_.-]{1,100}$/.test(c.repo||'');}
function parseVersion(v){const m=/^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(String(v||''));return m?m.slice(1).map(Number):null;}
function newer(candidate,current){const a=parseVersion(candidate),b=parseVersion(current);if(!a||!b)return false;for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]>b[i];}return false;}
function checkUrl(raw){const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||!ALLOWED_HOSTS.has(u.hostname))throw Error('Unerwartete Downloadadresse');return u.href;}
function summarize(text){const plain=String(text||'').replace(/<[^>]*>/g,' ').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[\r\t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();return plain.length>650?plain.slice(0,647)+'…':plain;}

async function fetchChecked(fetchImpl,url,accept){
 const res=await fetchImpl(checkUrl(url),{redirect:'follow',headers:{'Accept':accept,'User-Agent':'KIZUNA-Updater'}});
 checkUrl(res.url||url);
 if(!res.ok)throw Object.assign(Error('HTTP '+res.status),{status:res.status});
 return res;
}
async function readJson(fetchImpl,url,accept='application/vnd.github+json'){
 const res=await fetchChecked(fetchImpl,url,accept);
 const len=Number(res.headers.get('content-length')||0);if(len>MAX_JSON)throw Error('Antwort zu groß');
 const text=await res.text();if(text.length>MAX_JSON)throw Error('Antwort zu groß');return JSON.parse(text);
}

/** Liest das neueste Release und liefert ein geprüftes Angebot oder null (aktuell). */
async function findRelease({owner,repo,currentVersion,fetchImpl=fetch,verify=verifyManifest}){
 let release;
 try{release=await readJson(fetchImpl,`https://api.github.com/repos/${owner}/${repo}/releases/latest`);}
 catch(e){if(e.status===404)return null;throw e;}
 if(release.draft||release.prerelease)return null;
 const assets=Array.isArray(release.assets)?release.assets:[];
 const exe=assets.find(a=>a?.name===INSTALLER),man=assets.find(a=>a?.name===MANIFEST);
 if(!exe||!man)throw Error('Release enthält keinen signierten KIZUNA-Installer');
 const manifest=verify(await readJson(fetchImpl,man.browser_download_url,'application/octet-stream'));
 if(!newer(manifest.version,currentVersion))return null;
 if(exe.size!==manifest.size)throw Error('Installergröße passt nicht zur Signatur');
 return {manifest,url:checkUrl(exe.browser_download_url),notes:summarize(release.body),tag:String(release.tag_name||'')};
}

/** Lädt den Installer gestreamt herunter und prüft Größe und SHA256 noch während des Downloads. */
async function download({offer,folder,fetchImpl=fetch,onProgress=()=>{}}){
 fs.mkdirSync(folder,{recursive:true});
 const part=path.join(folder,crypto.randomUUID()+'.part');
 const final=path.join(folder,`KIZUNA-Setup-${offer.manifest.version}-${offer.manifest.sha256.slice(0,12)}.exe`);
 const res=await fetchChecked(fetchImpl,offer.url,'application/octet-stream');
 const declared=Number(res.headers.get('content-length')||0);
 if(declared&&declared!==offer.manifest.size)throw Error('Downloadgröße passt nicht zur Signatur');
 const hash=crypto.createHash('sha256');const fd=fs.openSync(part,'wx');let received=0,lastPercent=-1;
 try{
  const reader=res.body.getReader();
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   received+=value.length;if(received>offer.manifest.size||received>MAX_INSTALLER)throw Error('Download größer als signiert');
   hash.update(value);fs.writeSync(fd,value);
   const percent=Math.floor(received*100/offer.manifest.size);if(percent!==lastPercent){lastPercent=percent;onProgress(percent);}
  }
 }catch(e){fs.closeSync(fd);fs.rmSync(part,{force:true});throw e;}
 fs.closeSync(fd);
 if(received!==offer.manifest.size||hash.digest('hex')!==offer.manifest.sha256){fs.rmSync(part,{force:true});throw Error('Prüfsumme stimmt nicht – Update verworfen');}
 fs.rmSync(final,{force:true});fs.renameSync(part,final);
 return final;
}

function wire({config,currentVersion,folder,dialog,win,isBusy,shell,quit,fetchImpl=fetch,verify=verifyManifest,log=console,onStatus=()=>{}}){
 let status={state:'idle',message:'Nach einer neuen KIZUNA-Version suchen.'};
 let busyTask=null,offer=null,ready=null;
 const publish=(state,message)=>{status={state,message};onStatus(status);return status;};
 const show=o=>dialog.showMessageBox(win(),{title:'KIZUNA Update',...o});
 async function install(){
  if(isBusy())return publish('ready',`KIZUNA ${ready.manifest.version} ist bereit. Beende zuerst Raum und Streams, dann „Update installieren“.`);
  const {response}=await show({type:'info',message:`KIZUNA ${ready.manifest.version} ist geprüft und bereit.`,detail:'KIZUNA wird beendet und der Installer gestartet. Deine Räume, Sounds und Einstellungen bleiben erhalten. Windows kann beim ersten Start eines neuen Installers nachfragen.',buttons:['Jetzt installieren','Später'],defaultId:0,cancelId:1});
  if(response!==0)return publish('ready',`KIZUNA ${ready.manifest.version} ist bereit. Mit „Update installieren“ später fortfahren.`);
  if(isBusy())return publish('ready','Raum oder Stream wurde gestartet. Installation verschoben.');
  if(await hashFile(ready.file)!==ready.manifest.sha256){fs.rmSync(ready.file,{force:true});ready=null;return publish('error','Die geladene Datei wurde verändert und gelöscht. Bitte erneut suchen.');}
  const error=await shell.openPath(ready.file);
  if(error)return publish('error','Installer konnte nicht gestartet werden: '+error);
  publish('ready','Installer gestartet. KIZUNA wird beendet …');setTimeout(quit,500);return status;
 }
 async function run(){
  if(ready)return install();
  publish('checking','Suche nach Updates …');
  try{offer=await findRelease({owner:config.owner,repo:config.repo,currentVersion,fetchImpl,verify});}
  catch(e){log.warn('GitHub update check failed',e.message);return publish('error','Updatesuche fehlgeschlagen. Internetverbindung prüfen und erneut versuchen.');}
  if(!offer)return publish('current',`Du verwendest die aktuelle KIZUNA-Version (${currentVersion}).`);
  publish('available',`KIZUNA ${offer.manifest.version} ist verfügbar.`);
  const mb=(offer.manifest.size/1048576).toFixed(0);
  const {response}=await show({type:'info',message:`KIZUNA ${offer.manifest.version} ist verfügbar.`,detail:[offer.notes,`Download: ${mb} MB von GitHub. Die Datei wird mit dem KIZUNA-Entwicklerschlüssel geprüft. Installiert wird erst nach deiner Bestätigung und nie während Raum oder Stream.`].filter(Boolean).join('\n\n'),buttons:['Herunterladen','Später'],defaultId:0,cancelId:1});
  if(response!==0)return publish('available',`KIZUNA ${offer.manifest.version} ist verfügbar. Klicke erneut, um sie zu laden.`);
  try{
   publish('downloading','Update wird heruntergeladen … 0 %');
   const file=await download({offer,folder,fetchImpl,onProgress:p=>publish('downloading',`Update wird heruntergeladen … ${p} %`)});
   ready={file,manifest:offer.manifest};
  }catch(e){log.warn('GitHub update download failed',e.message);return publish('error','Download fehlgeschlagen oder Prüfung nicht bestanden. Bitte erneut versuchen.');}
  publish('ready',`KIZUNA ${ready.manifest.version} wurde geprüft.`);
  return install();
 }
 function check(){if(busyTask)return busyTask;busyTask=run().finally(()=>{busyTask=null;});return busyTask;}
 /** Stille Prüfung (z. B. beim Start): nur Status, kein Dialog, kein Download. */
 async function probe(){
  if(busyTask||ready)return status;
  try{const found=await findRelease({owner:config.owner,repo:config.repo,currentVersion,fetchImpl,verify});if(found&&!busyTask)publish('available',`KIZUNA ${found.manifest.version} ist verfügbar. Klicke auf „Nach Updates suchen“.`);}
  catch(e){log.warn('GitHub update probe failed',e.message);}
  return status;
 }
 return {check,probe,getStatus:()=>status,stop:()=>{}};
}

function loadConfig(){try{return require('./release-channel.json');}catch{return {};}}
function start({app,dialog,win,isBusy,shell,onStatus}){
 const config=loadConfig().github;
 if(!validGithub(config))return null;
 if(!app.isPackaged||process.env.VOXRALLY_TEST_DATA){const status={state:'disabled',message:'In dieser Entwicklerversion sind Online-Updates abgeschaltet.'};return {check:async()=>status,getStatus:()=>status,stop:()=>{}};}
 const controller=wire({config,currentVersion:app.getVersion(),folder:path.join(app.getPath('userData'),'updates'),dialog,win,isBusy,shell,quit:()=>app.quit(),onStatus});
 setTimeout(()=>{void controller.probe();},8000).unref?.();
 // Lange laufende App: alle 3 Stunden still nachsehen, damit der Update-Knopf ein neues Release anzeigt.
 setInterval(()=>{void controller.probe();},3*60*60*1000).unref?.();
 return controller;
}
module.exports={start,wire,findRelease,download,newer,parseVersion,checkUrl,validGithub,INSTALLER,MANIFEST};
