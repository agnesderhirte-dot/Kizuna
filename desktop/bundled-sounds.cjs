// Mitgelieferte Fußball-Sounds: ausschließlich echte, aufbereitete PCM-WAV-Aufnahmen mit dokumentierten
// Weitergaberechten (desktop/sounds/manifest.json + docs/SOUND_SOURCES.md). Keine synthetischen Ersatztöne.
// Aufnahme hinzufügen: node scripts/prepare-sounds.cjs <rohdatei.wav> --id … --name … --source … --author … --license …
const fs=require('node:fs');const path=require('node:path');
const wav=require('./wav.cjs');
const folder=path.join(__dirname,'sounds');
const ALLOWED_LICENSES=['CC0-1.0','Public-Domain','Eigene-Aufnahme','CC-BY-4.0'];

function manifest(){
 let list=[];try{list=JSON.parse(fs.readFileSync(path.join(folder,'manifest.json'),'utf8'));}catch{return [];}
 return Array.isArray(list)?list.filter(validEntry):[];
}
function validEntry(e){
 return e&&/^[a-z0-9-]{2,40}$/.test(e.id)&&/^[a-z0-9-]{2,40}\.wav$/.test(e.file)&&typeof e.name==='string'&&e.name.length>0&&e.name.length<=60
  &&typeof e.source==='string'&&/^https:\/\//.test(e.source)&&typeof e.author==='string'&&e.author.length>0&&ALLOWED_LICENSES.includes(e.license)
  &&(e.license!=='CC-BY-4.0'||(typeof e.attribution==='string'&&e.attribution.length>0));
}
/** Liefert alle mitgelieferten Sounds; jede Datei wird vor der Verwendung erneut als PCM-WAV geprüft. */
function load(){
 return manifest().map(e=>{
  const bytes=fs.readFileSync(path.join(folder,e.file));
  if(bytes.length>2*1024*1024)throw Error(`${e.file}: größer als 2 MB`);
  wav.parse(bytes);
  return {id:e.id,name:e.name,mime:'audio/wav',bytes,license:e.license,attribution:e.attribution||''};
 });
}
module.exports={load,manifest,validEntry,ALLOWED_LICENSES,folder};
