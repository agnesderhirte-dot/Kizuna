// Nimmt eine echte WAV-Aufnahme auf, bereitet sie auf (Stille kürzen, Pegel -1 dBFS, Fades) und trägt sie
// mit Herkunft und Lizenz in desktop/sounds/manifest.json ein.
// Beispiel:
//   node scripts/prepare-sounds.cjs roh/torjubel.wav --id torjubel --name "Torjubel" \
//     --source https://… --author "…" --license CC0-1.0
const fs=require('node:fs');const path=require('node:path');
const wav=require('../desktop/wav.cjs');
const {folder,validEntry,ALLOWED_LICENSES}=require('../desktop/bundled-sounds.cjs');

const args=process.argv.slice(2);const input=args.find(a=>!a.startsWith('--')&&!args[args.indexOf(a)-1]?.startsWith('--'));
const opt=k=>{const i=args.indexOf('--'+k);return i>=0?args[i+1]:undefined;};
if(!input)throw Error('Aufruf: node scripts/prepare-sounds.cjs <datei.wav> --id … --name … --source https://… --author … --license '+ALLOWED_LICENSES.join('|')+' [--attribution …]');
const entry={id:opt('id'),file:opt('id')+'.wav',name:opt('name'),source:opt('source'),author:opt('author'),license:opt('license'),attribution:opt('attribution')};
if(!validEntry(entry))throw Error('Angaben unvollständig. Pflicht: --id (a-z0-9-), --name, --source (https://…), --author, --license ('+ALLOWED_LICENSES.join(', ')+'); bei CC-BY-4.0 zusätzlich --attribution.');
const raw=fs.readFileSync(input);
const before=wav.analyze(raw);
const out=wav.prepare(raw);
const after=wav.analyze(out);
if(out.length>2*1024*1024)throw Error('Aufbereitete Datei größer als 2 MB. Bitte kürzer schneiden (Ziel: unter 8 Sekunden).');
fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,entry.file),out);
const file=path.join(folder,'manifest.json');let list=[];try{list=JSON.parse(fs.readFileSync(file,'utf8'));}catch{}
list=[...list.filter(e=>e.id!==entry.id),entry];fs.writeFileSync(file,JSON.stringify(list,null,2)+'\n');
const f=x=>x.toFixed(1);
console.log(`${entry.file}: ${before.channels} Kanal/Kanäle, ${before.sampleRate} Hz, ${before.bits} Bit`);
console.log(`  vorher: ${f(before.duration)} s, Spitze ${f(before.peakDb)} dBFS, RMS ${f(before.rmsDb)} dBFS, übersteuerte Samples ${before.clipped}`);
console.log(`  nachher: ${f(after.duration)} s, Spitze ${f(after.peakDb)} dBFS, RMS ${f(after.rmsDb)} dBFS, ${(out.length/1024).toFixed(0)} KB`);
if(before.clipped>0)console.warn('  WARNUNG: Die Rohaufnahme ist übersteuert. Bitte anhören und ggf. eine andere Aufnahme wählen.');
console.log('Bitte die Datei anhören und Herkunft/Lizenz in docs/SOUND_SOURCES.md nachtragen.');
