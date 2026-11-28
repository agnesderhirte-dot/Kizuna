const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {load,manifest,validEntry}=require('../desktop/bundled-sounds.cjs');
const wav=require('../desktop/wav.cjs');

test('every bundled sound is a real PCM WAV with documented source and licence, below 2 MB',()=>{
 for(const e of manifest()){
  const bytes=fs.readFileSync(path.join(__dirname,'../desktop/sounds',e.file));
  const info=wav.analyze(bytes);
  assert.ok(bytes.length<2*1024*1024,e.file);
  assert.ok(info.peakDb<=-0.5,`${e.file} Spitze ${info.peakDb}`);assert.equal(info.clipped,0,e.file);
  assert.ok(info.duration<=15,e.file);
 }
 assert.equal(load().length,manifest().length);
 const docs=fs.readFileSync(path.join(__dirname,'../docs/SOUND_SOURCES.md'),'utf8');
 for(const e of manifest())assert.ok(docs.includes(e.file),`${e.file} fehlt in docs/SOUND_SOURCES.md`);
});
test('manifest rules: licence, https source and attribution are mandatory',()=>{
 const ok={id:'torjubel',file:'torjubel.wav',name:'Torjubel',source:'https://example.org/a',author:'X',license:'CC0-1.0'};
 assert.equal(validEntry(ok),true);
 assert.equal(validEntry({...ok,license:'unbekannt'}),false);
 assert.equal(validEntry({...ok,source:'http://x'}),false);
 assert.equal(validEntry({...ok,license:'CC-BY-4.0'}),false);
 assert.equal(validEntry({...ok,license:'CC-BY-4.0',attribution:'X, CC BY 4.0'}),true);
});
test('no synthesized beeps and no runtime downloads in the bundled sound path',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../desktop/bundled-sounds.cjs'),'utf8');
 const app=fs.readFileSync(path.join(__dirname,'../desktop/main.cjs'),'utf8');
 assert.ok(!/Math\.sin|synth\(/.test(source));
 assert.ok(!source.includes('fetch(')&&!source.includes('request('));
 assert.ok(app.includes("handle('installBuiltinSounds'"));
 assert.ok(app.includes("INSERT OR IGNORE INTO assets"));
});
